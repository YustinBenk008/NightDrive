import { test, expect } from '@playwright/test';

test.describe('NightDrive bootstrap', () => {
  test('should load, show canvas, and hide loading screen', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await page.goto('/');

    const canvas = page.locator('#game-canvas');
    await expect(canvas).toBeVisible({ timeout: 10000 });

    const loading = page.locator('#loading-screen');
    await expect(loading).toHaveCount(1);

    await page.waitForFunction(
      () => {
        const ls = document.getElementById('loading-screen');
        return ls && (ls.style.display === 'none' || getComputedStyle(ls).display === 'none');
      },
      { timeout: 15000 },
    );

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });
});
