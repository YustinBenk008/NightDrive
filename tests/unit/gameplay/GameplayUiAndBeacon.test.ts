import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DeliveryBeaconVisual } from '@/gameplay/DeliveryBeaconVisual';
import type { GameplaySnapshot } from '@/gameplay/GameplayController';
import {
  GameplayHudView,
  formatTimer,
  bearingToArrow,
  formatDistanceKm,
} from '@/ui/gameplay/GameplayHudView';
import { GameOverScreen } from '@/ui/gameplay/GameOverScreen';

function makeSnapshot(overrides: Partial<GameplaySnapshot> = {}): GameplaySnapshot {
  return {
    phase: 'active',
    timerSeconds: 75.2,
    distanceMeters: 1250,
    score: 1750,
    deliveriesCompleted: 2,
    bestScore: 2000,
    isNewRecord: false,
    targetLabel: 'Parador del Km 4',
    targetDistanceMeters: 215,
    targetBearingRad: 0,
    upsideDownWarning: false,
    gameOverReason: null,
    lastEvent: null,
    ...overrides,
  };
}

describe('GameplayHudView & formatters', () => {
  it('formats timer, distances, and directional arrows cleanly', () => {
    expect(formatTimer(90)).toBe('01:30');
    expect(formatTimer(14.1)).toBe('00:15');
    expect(formatTimer(0)).toBe('00:00');
    expect(formatTimer(-5)).toBe('00:00');
    expect(formatDistanceKm(1250)).toBe('1.25 km');
    expect(formatDistanceKm(-10)).toBe('0.00 km');
    expect(bearingToArrow(0)).toBe('↑');
    expect(bearingToArrow(Math.PI / 2)).toBe('→');
    expect(bearingToArrow(-Math.PI / 2)).toBe('←');
    expect(bearingToArrow(Math.PI)).toBe('↓');
  });

  it('diffs snapshots, toggles urgent timer and rollover warning, and hides on gameover', () => {
    const container = document.createElement('div');
    const hud = new GameplayHudView(container);

    const snap = makeSnapshot();
    hud.update(snap);
    expect(hud.getRenderCount()).toBe(1);
    expect(container.querySelector('[data-role="timer"]')?.textContent).toBe('01:16');
    expect(container.querySelector('[data-role="score"]')?.textContent).toBe('1750');
    expect(container.querySelector('[data-role="distance"]')?.textContent).toBe('1.25 km');
    expect(container.querySelector('[data-role="deliveries"]')?.textContent).toBe('2');

    // Identical display state skips DOM writes.
    hud.update(makeSnapshot());
    expect(hud.getRenderCount()).toBe(1);

    // Urgent timer + warning updates DOM.
    hud.update(makeSnapshot({ timerSeconds: 9.4, upsideDownWarning: true }));
    expect(hud.getRenderCount()).toBe(2);
    expect(container.querySelector('[data-role="timer"]')?.classList.contains('is-urgent')).toBe(
      true,
    );
    expect(container.querySelector<HTMLElement>('[data-role="warning"]')?.style.display).toBe(
      'block',
    );

    // Gameover hides the HUD.
    hud.update(makeSnapshot({ phase: 'gameover' }));
    expect(container.style.display).toBe('none');

    hud.dispose();
    expect(container.innerHTML).toBe('');
  });
});

describe('GameOverScreen', () => {
  it('shows summary stats, record badge, and triggers restart callback on click', () => {
    const container = document.createElement('div');
    const onRestart = vi.fn();
    const screen = new GameOverScreen(container, { onRestart });

    expect(screen.isVisible()).toBe(false);
    screen.update(makeSnapshot({ phase: 'active' }));
    expect(screen.isVisible()).toBe(false);

    screen.update(
      makeSnapshot({
        phase: 'gameover',
        gameOverReason: 'rolled_over',
        score: 3400,
        bestScore: 3400,
        isNewRecord: true,
        deliveriesCompleted: 3,
      }),
    );
    expect(screen.isVisible()).toBe(true);
    expect(container.style.display).toBe('flex');
    expect(container.querySelector('[data-role="reason"]')?.textContent).toContain('volcó');
    expect(container.querySelector<HTMLElement>('[data-role="record-badge"]')?.style.display).toBe(
      'inline-block',
    );
    expect(container.querySelector('[data-role="best-score"]')?.textContent).toBe('3400');

    container.querySelector<HTMLButtonElement>('[data-action="restart"]')?.click();
    expect(onRestart).toHaveBeenCalledTimes(1);

    // Transitioning back to ready hides the overlay.
    screen.update(makeSnapshot({ phase: 'ready' }));
    expect(screen.isVisible()).toBe(false);
    expect(container.style.display).toBe('none');

    screen.dispose();
    expect(container.innerHTML).toBe('');
  });
});

describe('DeliveryBeaconVisual', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it('activates, positions, pulses, and disposes cleanly without extra lights', () => {
    const lightsBefore = scene.lights.length;
    const beacon = new DeliveryBeaconVisual(scene);
    const root = scene.getTransformNodeByName('deliveryBeacon_root');
    expect(root).not.toBeNull();
    expect(root!.isEnabled()).toBe(false);
    expect(scene.lights.length).toBe(lightsBefore);

    beacon.setTarget({ x: 12, y: 0, z: 180 });
    expect(root!.isEnabled()).toBe(true);
    expect(root!.position.x).toBe(12);
    expect(root!.position.z).toBe(180);

    beacon.update(1.5);
    const ring = scene.getMeshByName('deliveryBeacon_ring');
    expect(ring).not.toBeNull();
    expect(ring!.scaling.x).not.toBe(1);

    beacon.setTarget(null);
    expect(root!.isEnabled()).toBe(false);

    beacon.dispose();
    expect(scene.getTransformNodeByName('deliveryBeacon_root')).toBeNull();
  });
});
