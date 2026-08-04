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
}

function rgb(r: number, g: number, b: number): Color3 {
  return new Color3(r, g, b);
}

function fromPalette(c: RgbColor): Color3 {
  return rgb(c.r, c.g, c.b);
}

/**
 * Creates a frozen record of {@link StandardMaterial} instances for the
 * placeholder cabin. All colours come from the config palette or are
 * hard-coded for non-palette surfaces. No textures — placeholder only.
 *
 * Materials are created once during construction; the returned record
 * is frozen so downstream code cannot accidentally mutate it.
 */
export function createCabinMaterials(
  scene: Scene,
  palette: CabinConfig['palette'],
): Readonly<CabinMaterialSet> {
  const dashboard = new StandardMaterial('mat_dashboard', scene);
  dashboard.diffuseColor = fromPalette(palette.charcoal);
  dashboard.specularColor = rgb(0.1, 0.1, 0.1);
  dashboard.emissiveColor = rgb(0.015, 0.015, 0.018);

  const upholstery = new StandardMaterial('mat_upholstery', scene);
  upholstery.diffuseColor = rgb(0.18, 0.17, 0.16);
  upholstery.specularColor = Color3.Black();

  const radio = new StandardMaterial('mat_radio', scene);
  radio.diffuseColor = rgb(0.03, 0.03, 0.035);
  radio.specularColor = rgb(0.05, 0.05, 0.05);

  const metal = new StandardMaterial('mat_metal', scene);
  metal.diffuseColor = rgb(0.35, 0.34, 0.32);
  metal.specularColor = rgb(0.6, 0.6, 0.55);
  metal.specularPower = 32;

  const amberInstrument = new StandardMaterial('mat_amberInstrument', scene);
  amberInstrument.diffuseColor = fromPalette(palette.amber);
  amberInstrument.emissiveColor = fromPalette(palette.amberDim);
  amberInstrument.specularColor = Color3.Black();

  const greenIndicator = new StandardMaterial('mat_greenIndicator', scene);
  greenIndicator.diffuseColor = rgb(0, 0.7, 0.15);
  greenIndicator.emissiveColor = rgb(0, 0.25, 0.05);
  greenIndicator.specularColor = Color3.Black();

  const redWarning = new StandardMaterial('mat_redWarning', scene);
  redWarning.diffuseColor = rgb(0.8, 0, 0);
  redWarning.emissiveColor = rgb(0.3, 0, 0);
  redWarning.specularColor = Color3.Black();

  const paper = new StandardMaterial('mat_paper', scene);
  paper.diffuseColor = rgb(0.88, 0.84, 0.78);
  paper.specularColor = rgb(0.05, 0.05, 0.05);

  const mirror = new StandardMaterial('mat_mirror', scene);
  mirror.diffuseColor = rgb(0.1, 0.1, 0.12);
  mirror.specularColor = rgb(0.7, 0.7, 0.75);
  mirror.specularPower = 64;

  const hoodPaint = new StandardMaterial('mat_hoodPaint', scene);
  hoodPaint.diffuseColor = fromPalette(palette.charcoalHighlight);
  hoodPaint.specularColor = rgb(0.3, 0.3, 0.32);
  hoodPaint.specularPower = 24;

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
  };

  return Object.freeze(set);
}
