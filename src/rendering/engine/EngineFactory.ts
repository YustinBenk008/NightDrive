import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Engine } from '@babylonjs/core/Engines/engine';
import type { GraphicsConfig } from '@/config/graphicsConfig';
import type { EngineType, EngineRuntime } from './EngineType';

export interface EngineCreatorOptions {
  readonly canvas: HTMLCanvasElement;
  readonly config: GraphicsConfig;
}

export async function createEngine(options: EngineCreatorOptions): Promise<EngineRuntime> {
  const { canvas, config } = options;

  if (config.preferWebGpu && navigator.gpu) {
    try {
      const engine = new WebGPUEngine(canvas, {
        antialias: config.antialias,
        setMaximumLimits: false,
      });
      await engine.initAsync();
      return { engine, type: 'webgpu' };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[EngineFactory] WebGPU failed, falling back to WebGL: ${message}`);
    }
  }

  const engine = new Engine(canvas, config.antialias, {
    adaptToDeviceRatio: config.adaptToDeviceRatio,
    preserveDrawingBuffer: false,
    stencil: true,
  });

  return { engine, type: 'webgl' };
}

export function getEngineDisplayName(type: EngineType): string {
  return type === 'webgpu' ? 'WebGPU' : 'WebGL';
}
