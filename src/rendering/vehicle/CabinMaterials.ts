import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import type { CabinConfig } from '@/config/cabinConfig';
import type { RgbColor } from '@/config/cabinConfig';

/** All cabin materials, keyed by surface name. Created once, never mutated. */
export interface CabinMaterialSet {
  readonly dashboard: StandardMaterial;
  readonly upholstery: StandardMaterial;
  readonly radio: StandardMaterial;
  readonly metal: StandardMaterial;
  readonly amberInstrument: StandardMaterial;
  readonly greenIndicator: StandardMaterial;
  readonly redWarning: StandardMaterial;
  readonly paper: StandardMaterial;
  readonly mirror: StandardMaterial;
  readonly hoodPaint: StandardMaterial;
  readonly trim: StandardMaterial;
  readonly handSkin: StandardMaterial;
  readonly sleeve: StandardMaterial;
}

function rgb(r: number, g: number, b: number): Color3 {
  return new Color3(r, g, b);
}

function fromPalette(c: RgbColor): Color3 {
  return rgb(c.r, c.g, c.b);
}

/**
 * Creates a frozen record of {@link StandardMaterial} instances for the
 * late-1980s Fogbound Midnight cabin. Subtle ambient/emissive fills keep the
 * charcoal plastics, steering wheel, and hands legible in dim moonlight
 * without washing out the nocturnal atmosphere.
 */
export function createCabinMaterials(
  scene: Scene,
  palette: CabinConfig['palette'],
): Readonly<CabinMaterialSet> {
  const dashboard = new StandardMaterial('mat_dashboard', scene);
  dashboard.diffuseColor = fromPalette(palette.charcoal);
  dashboard.specularColor = rgb(0.08, 0.09, 0.11);
  dashboard.specularPower = 20;
  dashboard.emissiveColor = rgb(0.025, 0.028, 0.036);

  const trim = new StandardMaterial('mat_trim', scene);
  trim.diffuseColor = rgb(0.04, 0.042, 0.048);
  trim.specularColor = rgb(0.06, 0.07, 0.09);
  trim.emissiveColor = rgb(0.015, 0.018, 0.024);

  const upholstery = new StandardMaterial('mat_upholstery', scene);
  upholstery.diffuseColor = rgb(0.14, 0.13, 0.13);
  upholstery.specularColor = Color3.Black();

  const radio = new StandardMaterial('mat_radio', scene);
  radio.diffuseColor = rgb(0.025, 0.028, 0.034);
  radio.specularColor = rgb(0.08, 0.08, 0.1);
  radio.emissiveColor = rgb(0.012, 0.014, 0.018);

  const metal = new StandardMaterial('mat_metal', scene);
  metal.diffuseColor = rgb(0.09, 0.095, 0.11);
  metal.specularColor = rgb(0.24, 0.27, 0.33);
  metal.specularPower = 36;
  metal.emissiveColor = rgb(0.022, 0.026, 0.034);

  const amberInstrument = new StandardMaterial('mat_amberInstrument', scene);
  amberInstrument.diffuseColor = fromPalette(palette.amber);
  amberInstrument.emissiveColor = rgb(0.88, 0.84, 0.72);
  amberInstrument.specularColor = Color3.Black();
  amberInstrument.disableLighting = true;

  const greenIndicator = new StandardMaterial('mat_greenIndicator', scene);
  greenIndicator.diffuseColor = rgb(0, 0.7, 0.15);
  greenIndicator.emissiveColor = rgb(0.15, 0.65, 0.28);
  greenIndicator.specularColor = Color3.Black();
  greenIndicator.disableLighting = true;

  const redWarning = new StandardMaterial('mat_redWarning', scene);
  redWarning.diffuseColor = rgb(0.85, 0.1, 0.08);
  redWarning.emissiveColor = rgb(0.75, 0.15, 0.12);
  redWarning.specularColor = Color3.Black();
  redWarning.disableLighting = true;

  const paper = new StandardMaterial('mat_paper', scene);
  paper.diffuseColor = rgb(0.24, 0.23, 0.22);
  paper.specularColor = rgb(0.02, 0.02, 0.02);

  const mirror = new StandardMaterial('mat_mirror', scene);
  mirror.diffuseColor = rgb(0.08, 0.11, 0.16);
  mirror.specularColor = rgb(0.65, 0.72, 0.85);
  mirror.specularPower = 64;
  mirror.emissiveColor = rgb(0.04, 0.055, 0.08);

  const hoodPaint = new StandardMaterial('mat_hoodPaint', scene);
  hoodPaint.diffuseColor = rgb(0.2, 0.09, 0.09);
  hoodPaint.specularColor = rgb(0.32, 0.34, 0.4);
  hoodPaint.specularPower = 38;
  hoodPaint.emissiveColor = rgb(0.028, 0.016, 0.018);

  const handSkin = new StandardMaterial('mat_handSkin', scene);
  handSkin.diffuseColor = rgb(0.58, 0.44, 0.36);
  handSkin.specularColor = rgb(0.08, 0.07, 0.06);
  handSkin.emissiveColor = rgb(0.16, 0.125, 0.105);

  const sleeve = new StandardMaterial('mat_sleeve', scene);
  sleeve.diffuseColor = rgb(0.06, 0.065, 0.08);
  sleeve.specularColor = Color3.Black();
  sleeve.emissiveColor = rgb(0.02, 0.024, 0.032);

  const set: CabinMaterialSet = {
    dashboard,
    upholstery,
    radio,
    metal,
    amberInstrument,
    greenIndicator,
    redWarning,
    paper,
    mirror,
    hoodPaint,
    trim,
    handSkin,
    sleeve,
  };

  return Object.freeze(set);
}
