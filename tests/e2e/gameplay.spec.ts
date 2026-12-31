import { test, expect, type Page } from '@playwright/test';

async function waitForBoot(page: Page): Promise<void> {
  await page.goto('/');
  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });
  await page.waitForFunction(
    () => {
      const ls = document.getElementById('loading-screen');
      return ls && (ls.style.display === 'none' || getComputedStyle(ls).display === 'none');
    },
    { timeout: 15000 },
  );
  await page.keyboard.press('F1');
}

function readMetric(page: Page, name: string): () => Promise<string> {
  return () =>
    page.evaluate((metricName: string) => {
      const panelEl = document.getElementById('debug-panel');
      if (!panelEl) return '';
      for (const row of panelEl.querySelectorAll('tr')) {
        const cells = row.querySelectorAll('td');
        if (cells.length === 2 && cells[0]?.textContent?.trim() === metricName) {
          return cells[1]?.textContent?.trim() ?? '';
        }
      }
      return '';
    }, name);
}

test.describe('NightDrive gameplay loop (Phase 7)', () => {
  test('renders gameplay HUD in ready state, activates on drive, and resets cleanly on R', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    const hud = page.locator('#gameplay-hud');
    await expect(hud).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#game-over')).toBeHidden();

    // Starts in ready phase so idle boot never drains the timer.
    await expect.poll(async () => readMetric(page, 'gpPhase')(), { timeout: 10000 }).toBe('ready');

    // Accelerate forward to transition into active phase and accumulate score/distance.
    await page.keyboard.down('w');
    await expect.poll(async () => readMetric(page, 'gpPhase')(), { timeout: 15000 }).toBe('active');
    await expect
      .poll(
        async () => {
          const scoreStr = await readMetric(page, 'gpScore')();
          return Number.parseInt(scoreStr, 10) || 0;
        },
        { timeout: 15000 },
      )
      .toBeGreaterThan(5);
    await page.keyboard.up('w');

    // Resetting returns the run to ready with 0.00 km driven.
    await page.keyboard.press('r');
    await expect.poll(async () => readMetric(page, 'gpPhase')(), { timeout: 15000 }).toBe('ready');
    await expect(page.locator('#gameplay-hud [data-role="distance"]')).toHaveText('0.00 km', {
      timeout: 10000,
    });

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });
});
