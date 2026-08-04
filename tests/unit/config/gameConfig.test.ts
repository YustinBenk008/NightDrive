import { describe, it, expect } from 'vitest';
import { defaultGameConfig } from '@/config/gameConfig';

describe('GameConfig', () => {
  it('should have master volume between 0 and 1', () => {
    expect(defaultGameConfig.audio.masterVolume).toBeGreaterThanOrEqual(0);
    expect(defaultGameConfig.audio.masterVolume).toBeLessThanOrEqual(1);
  });

  it('should have rendering profile set', () => {
    expect(['low', 'medium', 'high', 'auto']).toContain(defaultGameConfig.rendering.profile);
  });
});
