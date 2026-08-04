import { describe, it, expect } from 'vitest';
import { defaultGraphicsConfig } from '@/config/graphicsConfig';

describe('GraphicsConfig', () => {
  it('should prefer WebGPU by default', () => {
    expect(defaultGraphicsConfig.preferWebGpu).toBe(true);
  });

  it('should disable shadows by default', () => {
    expect(defaultGraphicsConfig.shadowsEnabled).toBe(false);
  });

  it('should enable fog by default', () => {
    expect(defaultGraphicsConfig.fogEnabled).toBe(true);
  });

  it('should have valid hardwareScalingLevel', () => {
    expect(defaultGraphicsConfig.hardwareScalingLevel).toBeGreaterThan(0);
    expect(defaultGraphicsConfig.hardwareScalingLevel).toBeLessThanOrEqual(2);
  });

  it('should set maxLights to a reasonable value', () => {
    expect(defaultGraphicsConfig.maxLights).toBeGreaterThan(0);
    expect(defaultGraphicsConfig.maxLights).toBeLessThanOrEqual(64);
  });

  it('should set antialias', () => {
    expect(typeof defaultGraphicsConfig.antialias).toBe('boolean');
  });

  it('should not adapt to device ratio by default', () => {
    expect(defaultGraphicsConfig.adaptToDeviceRatio).toBe(false);
  });
});
