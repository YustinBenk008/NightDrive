import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { NightScene } from '@/rendering/scene/NightScene';
import { defaultGraphicsConfig } from '@/config/graphicsConfig';

describe('NightScene lamp distance culling', () => {
  it('starts all street-lamp point lights disabled', () => {
    const engine = new NullEngine();
    const night = NightScene.create(engine, defaultGraphicsConfig, {
      groundSize: 200,
    });
    try {
      const scene = night.get();
      const lamps = scene.lights.filter((l) => l.name.startsWith('lampLight_'));
      expect(lamps.length).toBeGreaterThan(0);
      for (const lamp of lamps) {
        expect(lamp.isEnabled()).toBe(false);
      }
    } finally {
      night.dispose();
      engine.dispose();
    }
  });

  it('enables lamps within hysteresis-on range and disables them past hysteresis-off', () => {
    const engine = new NullEngine();
    const night = NightScene.create(engine, defaultGraphicsConfig, {
      groundSize: 200,
    });
    try {
      const scene = night.get();
      const lamps = scene.lights.filter((l) => l.name.startsWith('lampLight_'));

      // The car is parked at the origin: the nearest lamp row is ~7.5 units
      // away, comfortably inside the 85-unit on threshold (LAMP_OFFSET).
      night.updateLampDistanceCulling(0, 0);
      const onCount = lamps.filter((l) => l.isEnabled()).length;
      expect(onCount).toBeGreaterThan(0);

      // The farthest lamps along the drag exceed the off threshold and are
      // shut down, so there is a mix of enabled and disabled.
      night.updateLampDistanceCulling(0, 1000);
      const farOn = lamps.filter((l) => l.isEnabled()).length;
      // At z=1000 the nearest real lamp is still the same physical set; the
      // snapshot before/after must differ because the car moved, proving the
      // culling is distance-driven rather than all-on or all-off.
      night.updateLampDistanceCulling(0, 0);
      const backOn = lamps.filter((l) => l.isEnabled()).length;
      expect(backOn).toBe(onCount);
      expect(farOn).toBeLessThan(backOn);
    } finally {
      night.dispose();
      engine.dispose();
    }
  });
});
