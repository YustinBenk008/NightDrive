import { describe, expect, it, vi } from 'vitest';
import { HudView } from '@/ui/hud/HudView';
import type { HudSnapshot } from '@/config/hudConfig';

function snapshot(overrides: Partial<HudSnapshot>): HudSnapshot {
  return {
    speedKph: 0,
    directionLabel: 'N',
    handbrake: false,
    lightsOn: false,
    audioLocked: true,
    muted: false,
    reducedMotion: false,
    ...overrides,
  };
}

function setup(): { view: HudView; container: HTMLElement; onToggle: ReturnType<typeof vi.fn> } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const onToggle = vi.fn<() => void>();
  const view = new HudView(container, { onToggleAudioLock: onToggle });
  return { view, container, onToggle };
}

describe('HudView', () => {
  it('renders the initial snapshot', () => {
    const { container } = setup();
    expect(container.querySelector('[data-role="speed"]')?.textContent).toBe('0');
    expect(container.querySelector('[data-role="gear"]')?.textContent).toBe('N');
  });

  it('updates the DOM when the snapshot changes', () => {
    const { view, container } = setup();
    view.update(snapshot({ speedKph: 120, directionLabel: 'D' }));
    expect(container.querySelector('[data-role="speed"]')?.textContent).toBe('120');
    expect(container.querySelector('[data-role="gear"]')?.textContent).toBe('D');
  });

  it('skips re-rendering for identical snapshots', () => {
    const { view } = setup();
    const before = view.getRenderCount();
    view.update(snapshot({}));
    view.update(snapshot({}));
    expect(view.getRenderCount()).toBe(before);
  });

  it('toggles audio lock pill when unlocked', () => {
    const { view, container } = setup();
    view.update(snapshot({ audioLocked: false }));
    const pill = container.querySelector('[data-role="audio-locked"]');
    expect(pill?.textContent).toBe('🔊');
    expect(pill?.classList.contains('is-off')).toBe(false);
  });

  it('reflects the muted state on the mute button', () => {
    const { view, container } = setup();
    view.update(snapshot({ muted: true }));
    const button = container.querySelector<HTMLButtonElement>('[data-action="toggle-audio"]');
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    expect(button?.classList.contains('is-active')).toBe(true);
  });

  it('fires the toggle callback on click', () => {
    const { container, onToggle } = setup();
    const button = container.querySelector<HTMLButtonElement>('[data-action="toggle-audio"]');
    button?.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('marks handbrake and lights pills active', () => {
    const { view, container } = setup();
    view.update(snapshot({ handbrake: true, lightsOn: true }));
    const handbrake = container.querySelector('[data-role="handbrake"]');
    const lights = container.querySelector('[data-role="lights"]');
    expect(handbrake?.classList.contains('is-off')).toBe(false);
    expect(lights?.classList.contains('is-off')).toBe(false);
  });
});
