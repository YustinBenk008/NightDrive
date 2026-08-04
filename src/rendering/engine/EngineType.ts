export type EngineType = 'webgpu' | 'webgl';

export interface EngineRuntime {
  readonly engine: import('@babylonjs/core').AbstractEngine;
  readonly type: EngineType;
}
