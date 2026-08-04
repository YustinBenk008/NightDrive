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

/** Reads a row from the audio debug panel (#audio-debug). */
function readAudioMetric(page: Page, name: string): () => Promise<string> {
  return () =>
    page.evaluate((metricName: string) => {
      const panelEl = document.getElementById('audio-debug');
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

/** Unlocks audio through the in-game unlock screen. */
async function unlockAudio(page: Page): Promise<void> {
  const button = page.locator('#audio-unlock .audio-unlock-button');
  await expect(button).toBeVisible({ timeout: 10000 });
  await button.click();
  await expect(page.locator('#audio-unlock')).toBeHidden({ timeout: 10000 });
}

test.describe('NightDrive audio', () => {
  test('shows the unlock screen until a user gesture, then hides it', async ({ page }) => {
    await waitForBoot(page);
    const unlock = page.locator('#audio-unlock');
    await expect(unlock).toBeVisible();
    await expect(unlock.locator('.audio-unlock-title')).toContainText('ACTIVAR AUDIO');

    await unlockAudio(page);
    await expect(unlock).toBeHidden();
  });

  test('audio becomes unlocked after clicking Comenzar', async ({ page }) => {
    await waitForBoot(page);
    await page.keyboard.press('F6');
    const unlocked = readAudioMetric(page, 'unlocked');
    await unlockAudio(page);
    await expect.poll(unlocked, { timeout: 10000 }).toBe('yes');
  });

  test('F6 toggles the audio debug and settings panels in dev mode', async ({ page }) => {
    await waitForBoot(page);
    await expect(page.locator('#audio-debug')).toBeHidden();
    await page.keyboard.press('F6');
    await expect(page.locator('#audio-debug')).toBeVisible();
    await expect(page.locator('#audio-settings')).toBeVisible();
    await page.keyboard.press('F6');
    await expect(page.locator('#audio-debug')).toBeHidden();
    await expect(page.locator('#audio-settings')).toBeHidden();
  });

  test('M mutes the master bus and M again restores it', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    await page.keyboard.press('F6');
    const masterBus = readAudioMetric(page, 'bus.master');

    await expect.poll(masterBus, { timeout: 10000 }).not.toBe('0.000');
    await page.keyboard.press('KeyM');
    await expect.poll(masterBus, { timeout: 5000 }).toBe('0.000');
    await page.keyboard.press('KeyM');
    await expect.poll(masterBus, { timeout: 5000 }).not.toBe('0.000');
  });

  test('the HUD mute button mirrors the muted state', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    const button = page.locator('#hud [data-action="toggle-audio"]');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('KeyM');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('KeyM');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  test('the HUD audio-locked indicator clears after unlock', async ({ page }) => {
    await waitForBoot(page);
    const locked = page.locator('#hud [data-role="audio-locked"]');
    await expect(locked).toContainText('🔇');
    await unlockAudio(page);
    await expect(locked).toContainText('🔊');
  });

  test('the audio listener forward points along +Z in driver mode', async ({ page }) => {
    await waitForBoot(page);
    await page.keyboard.press('F6');
    const forwardZ = readAudioMetric(page, 'forward.z');
    await page.keyboard.down('KeyW');
    await expect.poll(forwardZ, { timeout: 20000 }).toMatch(/^0\.9\d*$/);
    await page.keyboard.up('KeyW');
  });

  test('engine RPM rises while accelerating', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    await page.keyboard.press('F6');
    const rpm = readAudioMetric(page, 'veh.rpm');
    await page.keyboard.down('KeyW');
    await expect.poll(rpm, { timeout: 20000 }).not.toBe('850');
    await page.keyboard.up('KeyW');
  });

  test('road noise volume grows with speed', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    await page.keyboard.press('F6');
    const road = readAudioMetric(page, 'veh.road');
    await page.keyboard.down('KeyW');
    await expect.poll(road, { timeout: 20000 }).not.toBe('0.000');
    await page.keyboard.up('KeyW');
  });

  test('wind noise appears at speed', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    await page.keyboard.press('F6');
    const wind = readAudioMetric(page, 'veh.wind');
    await page.keyboard.down('KeyW');
    await expect.poll(wind, { timeout: 20000 }).not.toBe('0.000');
    await page.keyboard.up('KeyW');
  });

  test('the engine bus has a non-zero effective volume after unlock', async ({ page }) => {
    await waitForBoot(page);
    await page.keyboard.press('F6');
    const engineBus = readAudioMetric(page, 'bus.engine');
    await unlockAudio(page);
    await expect.poll(engineBus, { timeout: 10000 }).not.toBe('0.000');
  });

  test('subtitles render the first drive cue', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    const text = page.locator('#subtitles [data-role="text"]');
    await expect(text).toContainText('El motor', { timeout: 12000 });
    await expect(page.locator('#subtitles [data-role="speaker"]')).toContainText('Tú');
  });

  test('subtitles disappear between cues', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    await expect(page.locator('#subtitles')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#subtitles')).toBeHidden({ timeout: 30000 });
  });

  test('the HUD shows speed while driving', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    const speed = page.locator('#hud [data-role="speed"]');
    await page.keyboard.down('KeyW');
    await expect
      .poll(async () => Number(await speed.textContent()), { timeout: 20000 })
      .toBeGreaterThan(15);
    await page.keyboard.up('KeyW');
  });

  test('settings panel adjusts a bus volume through the UI', async ({ page }) => {
    await waitForBoot(page);
    await unlockAudio(page);
    await page.keyboard.press('F1');
    await page.keyboard.press('F6');
    const engineRow = page.locator('#audio-settings [data-bus="engine"]');
    await expect(engineRow).toBeVisible();
    const value = engineRow.locator('[data-role="volume"]');
    const before = await value.textContent();
    await engineRow.locator('[data-step="down"]').click();
    await expect.poll(() => value.textContent(), { timeout: 5000 }).not.toBe(before);
  });

  test('does not produce page errors throughout the audio session', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(err.message);
    });

    await waitForBoot(page);
    await unlockAudio(page);
    await page.keyboard.press('F6');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(500);

    expect(errors.filter((e: string) => !e.includes('WebGPU'))).toHaveLength(0);
  });
});
