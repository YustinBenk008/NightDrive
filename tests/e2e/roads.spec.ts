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

test.describe('NightDrive procedural roads (Phase 6)', () => {
  test('preloads streamed road tiles around spawn and reports telemetry', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    await expect
      .poll(async () => readMetric(page, 'roadTiles')(), { timeout: 10000 })
      .toMatch(/^[1-9]\d*r\/[1-9]\d*p$/);

    await expect
      .poll(async () => readMetric(page, 'roadSegs')(), { timeout: 10000 })
      .toMatch(/^[1-9]\d*\/\d+$/);

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('vehicle spawns grounded on the generated origin road and drives smoothly', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    await expect.poll(async () => readMetric(page, 'grounded')(), { timeout: 10000 }).toBe('yes');

    await page.keyboard.down('w');
    await expect
      .poll(
        async () => {
          const pos = await readMetric(page, 'pos')();
          const parts = pos.split(',').map((s) => parseFloat(s.trim()));
          return parts.length === 3 && !Number.isNaN(parts[2]) ? parts[2]! : -999;
        },
        { timeout: 15000 },
      )
      .toBeGreaterThan(5);
    await page.keyboard.up('w');

    // Reset returns vehicle back onto the origin runway.
    await page.keyboard.press('r');
    await expect
      .poll(
        async () => {
          const pos = await readMetric(page, 'pos')();
          const parts = pos.split(',').map((s) => parseFloat(s.trim()));
          return parts.length === 3 && !Number.isNaN(parts[2]) ? parts[2]! : 999;
        },
        { timeout: 15000 },
      )
      .toBeLessThan(-4);

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });
});
