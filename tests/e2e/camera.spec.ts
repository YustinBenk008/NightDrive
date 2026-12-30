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

test.describe('NightDrive camera modes', () => {
  test('should toggle driver → chase → driver with C key', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Should start in driver mode
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    // Press C to switch to chase
    await page.keyboard.press('c');

    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('chase');

    // Press C again to switch back to driver
    await page.keyboard.press('c');

    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should toggle reduced motion with B key', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Default: reducedMotion should be 'false'
    await expect
      .poll(async () => readMetric(page, 'cam_reducedMotion')(), { timeout: 10000 })
      .toBe('false');

    // Press B to enable reduced motion
    await page.keyboard.press('b');

    await expect
      .poll(async () => readMetric(page, 'cam_reducedMotion')(), { timeout: 10000 })
      .toBe('true');

    // Press B again to disable
    await page.keyboard.press('b');

    await expect
      .poll(async () => readMetric(page, 'cam_reducedMotion')(), { timeout: 10000 })
      .toBe('false');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should toggle vibration with N key', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Default: vibration should be 'true'
    await expect
      .poll(async () => readMetric(page, 'cam_vibrationEnabled')(), { timeout: 10000 })
      .toBe('true');

    // Press N to disable vibration
    await page.keyboard.press('n');

    await expect
      .poll(async () => readMetric(page, 'cam_vibrationEnabled')(), { timeout: 10000 })
      .toBe('false');

    // Press N again to enable
    await page.keyboard.press('n');

    await expect
      .poll(async () => readMetric(page, 'cam_vibrationEnabled')(), { timeout: 10000 })
      .toBe('true');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should toggle debug camera with F4 in dev mode', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Should start in driver mode
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    // Press F4 to switch to debug mode (dev server)
    await page.keyboard.press('F4');

    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('debug');

    // Press F4 again to return to previous game mode
    await page.keyboard.press('F4');

    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should show pointer lock state in metrics', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // In driver mode without clicking, pointer lock should be 'false'
    await expect
      .poll(async () => readMetric(page, 'cam_pointerLocked')(), { timeout: 10000 })
      .toBe('false');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should expose a +z forward vector in driver mode', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Driver camera forward is +z in the default left-handed scene. The debug
    // panel exposes the world-space forward as cam_cameraForwardX/Y/Z.
    await expect
      .poll(
        async () => {
          const z = await readMetric(page, 'cam_cameraForwardZ')();
          return parseFloat(z);
        },
        { timeout: 10000 },
      )
      .toBeGreaterThan(0.9);

    // X/Y should be near zero for the spawn orientation (no 180deg flip).
    await expect
      .poll(
        async () => {
          const x = await readMetric(page, 'cam_cameraForwardX')();
          return Math.abs(parseFloat(x));
        },
        { timeout: 10000 },
      )
      .toBeLessThan(0.1);

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should keep forward along +z after steering (no 180deg flip)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Steer right to rotate the heading; the forward z-component must stay
    // strongly positive while x swings toward +x (never -x).
    await page.keyboard.down('d');
    await page.waitForTimeout(700);

    const last: { fx: number; fz: number } = { fx: 0, fz: 0 };
    const readForward = async (): Promise<boolean> => {
      last.fx = parseFloat(await readMetric(page, 'cam_cameraForwardX')());
      last.fz = parseFloat(await readMetric(page, 'cam_cameraForwardZ')());
      return Number.isFinite(last.fx) && Number.isFinite(last.fz) && last.fz > 0.5;
    };
    await expect.poll(readForward, { timeout: 15000 }).toBe(true);

    expect(last.fx).toBeGreaterThan(-0.9);
    expect(last.fz).toBeGreaterThan(0.5);

    await page.keyboard.up('d');
    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should recenter the view with V without changing forward direction', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Recenter is a driver-mode command; it must not flip the camera.
    await page.keyboard.press('v');
    await page.waitForTimeout(300);

    await expect
      .poll(
        async () => {
          const z = await readMetric(page, 'cam_cameraForwardZ')();
          return parseFloat(z);
        },
        { timeout: 10000 },
      )
      .toBeGreaterThan(0.9);

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });

  test('should not have page errors throughout camera tests', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Exercise all camera keys in sequence
    await page.keyboard.press('c'); // driver → chase
    await page.waitForTimeout(200);
    await page.keyboard.press('c'); // chase → driver
    await page.waitForTimeout(200);
    await page.keyboard.press('b'); // toggle reduced motion
    await page.waitForTimeout(200);
    await page.keyboard.press('b'); // toggle back
    await page.waitForTimeout(200);
    await page.keyboard.press('n'); // toggle vibration
    await page.waitForTimeout(200);
    await page.keyboard.press('n'); // toggle back
    await page.waitForTimeout(200);
    await page.keyboard.press('F4'); // enter debug
    await page.waitForTimeout(200);
    await page.keyboard.press('F4'); // exit debug
    await page.waitForTimeout(200);
    await page.keyboard.press('v'); // recenter
    await page.waitForTimeout(200);

    // No non-WebGPU errors should have occurred
    const realErrors = errors.filter((e: string) => !e.includes('WebGPU'));
    expect(realErrors).toHaveLength(0);
  });

  test('should exercise all camera modes and accessibility in sequence', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);

    // Start in driver
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    // Switch to chase, verify, switch back
    await page.keyboard.press('c');
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('chase');

    await page.keyboard.press('c');
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    // Toggle reduced motion on and off
    await page.keyboard.press('b');
    await expect
      .poll(async () => readMetric(page, 'cam_reducedMotion')(), { timeout: 10000 })
      .toBe('true');

    await page.keyboard.press('b');
    await expect
      .poll(async () => readMetric(page, 'cam_reducedMotion')(), { timeout: 10000 })
      .toBe('false');

    // Toggle vibration off and on
    await page.keyboard.press('n');
    await expect
      .poll(async () => readMetric(page, 'cam_vibrationEnabled')(), { timeout: 10000 })
      .toBe('false');

    await page.keyboard.press('n');
    await expect
      .poll(async () => readMetric(page, 'cam_vibrationEnabled')(), { timeout: 10000 })
      .toBe('true');

    // Enter/exit debug mode
    await page.keyboard.press('F4');
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('debug');

    await page.keyboard.press('F4');
    await expect
      .poll(async () => readMetric(page, 'cam_cameraMode')(), { timeout: 10000 })
      .toBe('driver');

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });
});
