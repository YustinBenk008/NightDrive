export interface GraphicsConfig {
  readonly preferWebGpu: boolean;
  readonly hardwareScalingLevel: number;
  readonly antialias: boolean;
  readonly adaptToDeviceRatio: boolean;
  readonly shadowsEnabled: boolean;
  readonly fogEnabled: boolean;
  readonly debugPanelEnabled: boolean;
  readonly maxLights: number;
}

export const defaultGraphicsConfig: GraphicsConfig = {
  preferWebGpu: true,
  hardwareScalingLevel: 1.0,
  antialias: true,
  adaptToDeviceRatio: false,
  shadowsEnabled: false,
  fogEnabled: true,
  debugPanelEnabled: import.meta.env.DEV,
  maxLights: 8,
};
