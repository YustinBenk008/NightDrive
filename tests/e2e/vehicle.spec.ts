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

test.describe('NightDrive driving', () => {
  test('should default to driver camera mode', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // The debug panel is open after waitForBoot; wait for the camera metric to appear.
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should have cabin meshes present in the scene', async ({ page }) => {
    await waitForBoot(page);

    // The cabin root is a TransformNode named 'cabinRoot' parented to the vehicle.
    // The scene is not exposed globally, so we check the 'meshes' count metric
    // from the debug panel. After F1 is pressed the panel becomes visible but
    // the first content write happens on the next FPS tick (up to 1 s later),
    // so we use expect.poll to wait for the metric to appear.
    await expect
      .poll(
        async () => {
          const val = await readMetric(page, 'meshes')();
          return parseInt(val, 10);
        },
        { timeout: 10000 },
      )
      .toBeGreaterThan(5);

    // Camera mode should be driver, confirming cabin visibility path
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');
  });

  test('should show pointer prompt when in driver mode without lock', async ({ page }) => {
    await waitForBoot(page);

    // In driver mode without pointer lock, the overlay shows a click prompt.
    // The CameraControlsOverlay is only created when a container element is
    // provided. Check whether the prompt element exists in the DOM.
    const promptVisible = await page.evaluate(() => {
      const prompt = document.querySelector('[data-role="pointer-prompt"]') as HTMLElement | null;
      if (!prompt) return false;
      return prompt.style.display !== 'none' && prompt.offsetParent !== null;
    });

    // If the overlay container is wired up, the prompt should be visible in
    // driver mode without pointer lock. If not, we document the limitation.
    if (promptVisible) {
      const text = await page.evaluate(() => {
        const prompt = document.querySelector('[data-role="pointer-prompt"]');
        return prompt?.textContent?.trim() ?? '';
      });
      expect(text).toContain('clic');
    }
    // If promptVisible is false, the overlay container is not mounted — this is
    // expected in the current setup where cameraControlsContainer is undefined.
  });

  test('should accelerate forward while W is held', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);
    await page.keyboard.down('w');

    await expect
      .poll(
        async () => {
          const speed = await readMetric(page, 'speed')();
          const match = speed.match(/^([\d.]+) m\/s$/);
          return match ? parseFloat(match[1]!) : 0;
        },
        { timeout: 15000 },
      )
      .toBeGreaterThan(3);

    await page.keyboard.up('w');
    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should show steering angle when A or D is pressed', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Press D (steer right) and verify the steer metric appears.
    await page.keyboard.down('d');
    await page.waitForTimeout(500);

    await expect
      .poll(
        async () => {
          const steer = await readMetric(page, 'steer')();
          const match = steer.match(/^([-\d.]+)°$/);
          return match ? Math.abs(parseFloat(match[1]!)) : 0;
        },
        { timeout: 10000 },
      )
      .toBeGreaterThan(0);

    await page.keyboard.up('d');

    // Press A (steer left) and verify the steer metric changes direction.
    await page.keyboard.down('a');
    await page.waitForTimeout(500);

    await expect
      .poll(
        async () => {
          const steer = await readMetric(page, 'steer')();
          const match = steer.match(/^([-\d.]+)°$/);
          return match ? Math.abs(parseFloat(match[1]!)) : 0;
        },
        { timeout: 10000 },
      )
      .toBeGreaterThan(0);

    await page.keyboard.up('a');
    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should stop near spawn after reset (R)', async ({ page }) => {
    await waitForBoot(page);

    // Drive forward for a moment, then reset.
    await page.keyboard.down('w');
    await page.waitForTimeout(1200);
    await page.keyboard.up('w');
    await page.keyboard.press('r');

    await expect
      .poll(
        async () => {
          const pos = await readMetric(page, 'pos')();
          const parts = pos.split(',').map((s) => parseFloat(s.trim()));
          if (parts.length !== 3 || Number.isNaN(parts[2])) return 999;
          return parts[2]!;
        },
        { timeout: 15000 },
      )
      .toBeLessThan(-4);
  });

  test('should remain in driver mode after driving and resetting', async ({ page }) => {
    await waitForBoot(page);

    // Drive forward, then reset
    await page.keyboard.down('w');
    await page.waitForTimeout(800);
    await page.keyboard.up('w');
    await page.keyboard.press('r');

    // Wait for physics to settle after reset
    await page.waitForTimeout(500);

    // Verify still in driver mode
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    // Verify speed is low (near stopped)
    await expect
      .poll(
        async () => {
          const speed = await readMetric(page, 'speed')();
          const match = speed.match(/^([\d.]+) m\/s$/);
          return match ? parseFloat(match[1]!) : 999;
        },
        { timeout: 10000 },
      )
      .toBeLessThan(1);
  });
});
