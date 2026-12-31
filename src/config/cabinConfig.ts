export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface LocalAnchor {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly rotation: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  };
}

export interface CabinAnchors {
  readonly driverCamera: LocalAnchor;
  readonly steeringWheel: LocalAnchor;
  readonly speedometer: LocalAnchor;
  readonly tachometer: LocalAnchor;
  readonly radio: LocalAnchor;
  readonly digitalClock: LocalAnchor;
  readonly centerMirror: LocalAnchor;
  readonly leftMirror: LocalAnchor;
  readonly rightMirror: LocalAnchor;
  readonly note: LocalAnchor;
  readonly map: LocalAnchor;
  readonly dogFigurine: LocalAnchor;
  readonly gearLever: LocalAnchor;
  readonly handbrake: LocalAnchor;
  readonly passengerSeat: LocalAnchor;
  readonly rearSeats: LocalAnchor;
}

export interface CabinConfig {
  readonly dimensions: { readonly width: number; readonly height: number; readonly length: number };
  readonly palette: {
    readonly charcoal: RgbColor;
    readonly charcoalHighlight: RgbColor;
    readonly amber: RgbColor;
    readonly amberDim: RgbColor;
  };
  readonly steering: {
    readonly ratio: number;
    readonly maxAngleDeg: number;
    readonly smoothing: number;
  };
  readonly speedometer: { readonly minKph: number; readonly maxKph: number };
  /** Estimated ICE-style range, retained for the cabin display only. */
  readonly tachometer: { readonly minRpm: number; readonly maxRpm: number };
  readonly anchors: CabinAnchors;
}

const rotation = { x: 0, y: 0, z: 0, w: 1 } as const;
const anchor = (x: number, y: number, z: number): LocalAnchor => ({
  position: { x, y, z },
  rotation,
});

export const defaultCabinConfig: CabinConfig = {
  dimensions: { width: 1.55, height: 1.1, length: 3.1 },
  palette: {
    charcoal: { r: 0.055, g: 0.055, b: 0.06 },
    charcoalHighlight: { r: 0.13, g: 0.13, b: 0.14 },
    amber: { r: 1, g: 0.43, b: 0.08 },
    amberDim: { r: 0.32, g: 0.12, b: 0.025 },
  },
  steering: { ratio: 15.5, maxAngleDeg: 450, smoothing: 12 },
  speedometer: { minKph: 0, maxKph: 220 },
  tachometer: { minRpm: 0, maxRpm: 7000 },
  anchors: {
    driverCamera: anchor(-0.32, 0.85, 0.44),
    steeringWheel: anchor(-0.32, 0.635, 0.81),
    speedometer: anchor(-0.41, 0.66, 1.0),
    tachometer: anchor(-0.23, 0.66, 1.0),
    radio: anchor(0.06, 0.54, 1.02),
    digitalClock: anchor(0.06, 0.64, 1.01),
    centerMirror: anchor(0.02, 0.985, 0.86),
    leftMirror: anchor(-0.78, 0.88, 0.72),
    rightMirror: anchor(0.78, 0.88, 0.72),
    note: anchor(0.18, 0.745, 1.08),
    map: anchor(0.32, 0.42, 0.84),
    dogFigurine: anchor(0.24, 0.76, 1.08),
    gearLever: anchor(0.14, 0.25, 0.74),
    handbrake: anchor(0.32, 0.22, 0.54),
    passengerSeat: anchor(0.34, 0.36, 0.22),
    rearSeats: anchor(0, 0.36, -0.86),
  },
};

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
}

function assertPositive(value: number, name: string): void {
  assertFinite(value, name);
  if (value <= 0) throw new Error(`${name} must be positive`);
}

function validateAnchor(anchorValue: LocalAnchor, name: string): void {
  assertFinite(anchorValue.position.x, `${name}.position.x`);
  assertFinite(anchorValue.position.y, `${name}.position.y`);
  assertFinite(anchorValue.position.z, `${name}.position.z`);
  assertFinite(anchorValue.rotation.x, `${name}.rotation.x`);
  assertFinite(anchorValue.rotation.y, `${name}.rotation.y`);
  assertFinite(anchorValue.rotation.z, `${name}.rotation.z`);
  assertFinite(anchorValue.rotation.w, `${name}.rotation.w`);
}

/** Fails fast when a serializable cabin definition cannot be rendered safely. */
export function validateCabinConfig(config: CabinConfig): void {
  assertPositive(config.dimensions.width, 'dimensions.width');
  assertPositive(config.dimensions.height, 'dimensions.height');
  assertPositive(config.dimensions.length, 'dimensions.length');

  for (const [name, color] of Object.entries(config.palette)) {
    assertFinite(color.r, `palette.${name}.r`);
    assertFinite(color.g, `palette.${name}.g`);
    assertFinite(color.b, `palette.${name}.b`);
    if (color.r < 0 || color.r > 1 || color.g < 0 || color.g > 1 || color.b < 0 || color.b > 1) {
      throw new Error(`palette.${name} channels must be within [0, 1]`);
    }
  }

  assertPositive(config.steering.ratio, 'steering.ratio');
  assertPositive(config.steering.maxAngleDeg, 'steering.maxAngleDeg');
  assertPositive(config.steering.smoothing, 'steering.smoothing');
  assertFinite(config.speedometer.minKph, 'speedometer.minKph');
  assertPositive(config.speedometer.maxKph, 'speedometer.maxKph');
  if (config.speedometer.minKph < 0 || config.speedometer.maxKph <= config.speedometer.minKph) {
    throw new Error('speedometer range must be ordered and non-negative');
  }
  assertFinite(config.tachometer.minRpm, 'tachometer.minRpm');
  assertPositive(config.tachometer.maxRpm, 'tachometer.maxRpm');
  if (config.tachometer.minRpm < 0 || config.tachometer.maxRpm <= config.tachometer.minRpm) {
    throw new Error('tachometer range must be ordered and non-negative');
  }

  for (const [name, anchorValue] of Object.entries(config.anchors)) {
    validateAnchor(anchorValue, `anchors.${name}`);
  }
}
