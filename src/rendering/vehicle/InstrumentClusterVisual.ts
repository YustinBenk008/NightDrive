import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { CabinAnchorRegistry } from '@/rendering/vehicle/CabinAnchorPoints';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { moveTowardExp } from '@/camera/CameraMath';
import { speedometerNeedleAngle } from '@/rendering/vehicle/InstrumentMath';

/** Configuration for the instrument cluster visuals. */
export interface InstrumentClusterConfig {
  readonly speedometer: { readonly minKph: number; readonly maxKph: number };
  readonly tachometer: { readonly minRpm: number; readonly maxRpm: number };
}

/** All materials required by the instrument cluster. */
export interface InstrumentClusterMaterials {
  readonly dashboard: StandardMaterial;
  readonly amberInstrument: StandardMaterial;
  readonly greenIndicator: StandardMaterial;
  readonly redWarning: StandardMaterial;
  readonly metal: StandardMaterial;
}

/** Angular sweep for the tachometer needle, matching speedometer convention. */
const TACH_MAX_SWEEP_RAD = (5 * Math.PI) / 6;

/** Exponential damping rate for analog gauge needles (1/s). */
const NEEDLE_SMOOTHING = 12;

function createDialMaterial(
  name: string,
  scene: Scene,
  labels: readonly string[],
  unitLabel: string,
  redlineFromRatio?: number,
): { mat: StandardMaterial; tex: DynamicTexture | null } {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.disableLighting = true;

  if (scene.getEngine().getClassName() === 'NullEngine') {
    mat.emissiveColor = new Color3(0.06, 0.08, 0.11);
    return { mat, tex: null };
  }

  try {
    const tex = new DynamicTexture(`${name}_tex`, { width: 256, height: 256 }, scene, true);
    const ctx = tex.getContext() as
      | (ReturnType<DynamicTexture['getContext']> & {
          textAlign: string;
          textBaseline: string;
        })
      | null;
    if (!ctx) {
      tex.dispose();
      mat.emissiveColor = new Color3(0.06, 0.08, 0.11);
      return { mat, tex: null };
    }

    const cx = 128;
    const cy = 128;

    // Deep matte-black circular instrument well with soft rim
    ctx.fillStyle = '#06080d';
    ctx.fillRect(0, 0, 256, 256);

    const bg = ctx.createRadialGradient(cx, cy, 16, cx, cy, 120);
    bg.addColorStop(0, '#0f141e');
    bg.addColorStop(0.85, '#07090f');
    bg.addColorStop(1, '#1a2230');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, 122, 0, Math.PI * 2);
    ctx.fill();

    // Subtle bezel ring
    ctx.strokeStyle = 'rgba(175, 198, 228, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 118, 0, Math.PI * 2);
    ctx.stroke();

    // Sweep arc from -210 deg (7 o'clock) clockwise to +30 deg (5 o'clock)
    const startAngle = (150 * Math.PI) / 180;
    const totalArc = (240 * Math.PI) / 180;
    const majorCount = labels.length - 1;
    const totalTicks = majorCount * 4;

    for (let i = 0; i <= totalTicks; i++) {
      const ratio = i / totalTicks;
      const a = startAngle + ratio * totalArc;
      const isMajor = i % 4 === 0;
      const isRed = redlineFromRatio !== undefined && ratio >= redlineFromRatio;

      const rOut = 108;
      const rIn = isMajor ? 88 : 97;
      ctx.strokeStyle = isRed
        ? 'rgba(235, 92, 74, 0.9)'
        : isMajor
          ? 'rgba(218, 232, 248, 0.92)'
          : 'rgba(160, 182, 210, 0.55)';
      ctx.lineWidth = isMajor ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.stroke();

      if (isMajor) {
        const label = labels[i / 4] ?? '';
        const rText = 69;
        ctx.fillStyle = isRed ? '#e96d5c' : '#d2e0f2';
        ctx.font = 'bold 18px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx + Math.cos(a) * rText, cy + Math.sin(a) * rText);
      }
    }

    // Subtle unit caption at lower dial center
    ctx.fillStyle = 'rgba(170, 192, 220, 0.65)';
    ctx.font = '13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(unitLabel, cx, 184);

    // Center cap
    ctx.fillStyle = '#1b2330';
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fill();

    tex.update();
    tex.vScale = -1;
    tex.vOffset = 1;
    mat.emissiveTexture = tex;
    return { mat, tex };
  } catch {
    mat.emissiveColor = new Color3(0.06, 0.08, 0.11);
    return { mat, tex: null };
  }
}

/**
 * Late-1980s recessed backlit instrument cluster: dual high-contrast analog
 * dials (speedometer & tachometer) facing the driver, glowing needles on the
 * driver-facing side (`z - 0.008`), and status indicators.
 */
export class InstrumentClusterVisual implements IDisposable {
  private readonly root: TransformNode;
  private readonly backingPlate: Mesh;
  private readonly speedGauge: Mesh;
  private readonly speedNeedleBase: TransformNode;
  private readonly speedNeedle: Mesh;
  private readonly speedTickMarks: Mesh[] = [];
  private readonly tachGauge: Mesh;
  private readonly tachNeedleBase: TransformNode;
  private readonly tachNeedle: Mesh;
  private readonly tachTickMarks: Mesh[] = [];
  private readonly headlightIndicator: Mesh;
  private readonly handbrakeIndicator: Mesh;
  private readonly directionIndicator: Mesh;
  private readonly ownedMaterials: StandardMaterial[] = [];
  private readonly ownedTextures: DynamicTexture[] = [];
  private readonly config: InstrumentClusterConfig;
  private currentSpeedAngle = 0;
  private currentTachAngle = 0;

  constructor(
    scene: Scene,
    anchors: CabinAnchorRegistry,
    materials: InstrumentClusterMaterials,
    config: InstrumentClusterConfig,
  ) {
    this.config = config;
    this.root = new TransformNode('instrumentCluster_root', scene);
    this.root.parent = anchors.root;

    const speedAnchor = anchors.get('speedometer');
    const tachAnchor = anchors.get('tachometer');
    const centerX = (speedAnchor.position.x + tachAnchor.position.x) * 0.5;
    const centerY = (speedAnchor.position.y + tachAnchor.position.y) * 0.5;
    const centerZ = speedAnchor.position.z;

    // ── Recessed matte-black cluster backing panel ──
    const backMat = new StandardMaterial('instrumentCluster_backMat', scene);
    backMat.diffuseColor = Color3.Black();
    backMat.specularColor = Color3.Black();
    backMat.emissiveColor = new Color3(0.014, 0.018, 0.024);
    backMat.disableLighting = true;
    this.ownedMaterials.push(backMat);

    this.backingPlate = MeshBuilder.CreateBox(
      'instrumentCluster_backing',
      { width: 0.34, height: 0.16, depth: 0.012 },
      scene,
    );
    this.backingPlate.parent = this.root;
    this.backingPlate.position.set(centerX, centerY, centerZ + 0.006);
    this.backingPlate.material = backMat;
    this.backingPlate.isPickable = false;

    // ── Speedometer backlit dial face (faces -Z toward driver!) ──
    const speedDial = createDialMaterial(
      'instrumentCluster_speedDialMat',
      scene,
      ['0', '40', '80', '120', '160', '200'],
      'km/h',
    );
    this.ownedMaterials.push(speedDial.mat);
    if (speedDial.tex) this.ownedTextures.push(speedDial.tex);

    this.speedGauge = MeshBuilder.CreateDisc(
      'instrumentCluster_speedGauge',
      { radius: 0.068, tessellation: 24 },
      scene,
    );
    this.speedGauge.parent = this.root;
    this.speedGauge.position.set(
      speedAnchor.position.x,
      speedAnchor.position.y,
      speedAnchor.position.z - 0.002,
    );
    this.speedGauge.material = speedDial.mat;
    this.speedGauge.isPickable = false;

    // ── Speedometer needle (zero-mark base rotated to 7-o'clock, needle sweeps clockwise) ──
    this.speedNeedleBase = new TransformNode('instrumentCluster_speedNeedleBase', scene);
    this.speedNeedleBase.parent = this.root;
    this.speedNeedleBase.position.set(
      speedAnchor.position.x,
      speedAnchor.position.y,
      speedAnchor.position.z - 0.008,
    );
    this.speedNeedleBase.rotation.z = (120 * Math.PI) / 180;

    this.speedNeedle = MeshBuilder.CreateBox(
      'instrumentCluster_speedNeedle',
      { width: 0.003, height: 0.05, depth: 0.002 },
      scene,
    );
    this.speedNeedle.parent = this.speedNeedleBase;
    this.speedNeedle.position.set(0, 0.02, 0);
    this.speedNeedle.material = materials.amberInstrument;
    this.speedNeedle.setPivotPoint(new Vector3(0, -0.02, 0));
    this.speedNeedle.isPickable = false;

    // ── Speedometer physical accent ticks (driver-facing side) ──
    for (let i = 0; i <= 4; i++) {
      const tick = MeshBuilder.CreateBox(
        `instrumentCluster_speedTick_${i}`,
        { width: 0.0018, height: 0.005, depth: 0.0015 },
        scene,
      );
      tick.parent = this.root;
      const tickAngle = Math.PI * 1.17 - (i / 4) * Math.PI * 1.33;
      const tickRadius = 0.058;
      tick.position.set(
        speedAnchor.position.x + Math.cos(tickAngle) * tickRadius,
        speedAnchor.position.y + Math.sin(tickAngle) * tickRadius,
        speedAnchor.position.z - 0.005,
      );
      tick.rotation.z = tickAngle - Math.PI / 2;
      tick.material = materials.amberInstrument;
      tick.isPickable = false;
      this.speedTickMarks.push(tick);
    }

    // ── Tachometer backlit dial face ──
    const tachDial = createDialMaterial(
      'instrumentCluster_tachDialMat',
      scene,
      ['0', '1', '2', '3', '4', '5', '6', '7'],
      'x1000',
      0.82,
    );
    this.ownedMaterials.push(tachDial.mat);
    if (tachDial.tex) this.ownedTextures.push(tachDial.tex);

    this.tachGauge = MeshBuilder.CreateDisc(
      'instrumentCluster_tachGauge',
      { radius: 0.068, tessellation: 24 },
      scene,
    );
    this.tachGauge.parent = this.root;
    this.tachGauge.position.set(
      tachAnchor.position.x,
      tachAnchor.position.y,
      tachAnchor.position.z - 0.002,
    );
    this.tachGauge.material = tachDial.mat;
    this.tachGauge.isPickable = false;

    // ── Tachometer needle ──
    this.tachNeedleBase = new TransformNode('instrumentCluster_tachNeedleBase', scene);
    this.tachNeedleBase.parent = this.root;
    this.tachNeedleBase.position.set(
      tachAnchor.position.x,
      tachAnchor.position.y,
      tachAnchor.position.z - 0.008,
    );
    this.tachNeedleBase.rotation.z = (120 * Math.PI) / 180;

    this.tachNeedle = MeshBuilder.CreateBox(
      'instrumentCluster_tachNeedle',
      { width: 0.003, height: 0.05, depth: 0.002 },
      scene,
    );
    this.tachNeedle.parent = this.tachNeedleBase;
    this.tachNeedle.position.set(0, 0.02, 0);
    this.tachNeedle.material = materials.amberInstrument;
    this.tachNeedle.setPivotPoint(new Vector3(0, -0.02, 0));
    this.tachNeedle.isPickable = false;

    // ── Tachometer physical accent ticks ──
    for (let i = 0; i <= 4; i++) {
      const tick = MeshBuilder.CreateBox(
        `instrumentCluster_tachTick_${i}`,
        { width: 0.0018, height: 0.005, depth: 0.0015 },
        scene,
      );
      tick.parent = this.root;
      const tickAngle = Math.PI * 1.17 - (i / 4) * Math.PI * 1.33;
      const tickRadius = 0.058;
      tick.position.set(
        tachAnchor.position.x + Math.cos(tickAngle) * tickRadius,
        tachAnchor.position.y + Math.sin(tickAngle) * tickRadius,
        tachAnchor.position.z - 0.005,
      );
      tick.rotation.z = tickAngle - Math.PI / 2;
      tick.material = materials.amberInstrument;
      tick.isPickable = false;
      this.tachTickMarks.push(tick);
    }

    // ── Headlight indicator (green, driver-facing side) ──
    this.headlightIndicator = MeshBuilder.CreateBox(
      'instrumentCluster_headlight',
      { width: 0.012, height: 0.008, depth: 0.002 },
      scene,
    );
    this.headlightIndicator.parent = this.root;
    this.headlightIndicator.position.set(centerX - 0.024, centerY - 0.056, centerZ - 0.006);
    this.headlightIndicator.material = materials.greenIndicator;
    this.headlightIndicator.setEnabled(true);
    this.headlightIndicator.isPickable = false;

    // ── Handbrake indicator (red) ──
    this.handbrakeIndicator = MeshBuilder.CreateBox(
      'instrumentCluster_handbrake',
      { width: 0.012, height: 0.008, depth: 0.002 },
      scene,
    );
    this.handbrakeIndicator.parent = this.root;
    this.handbrakeIndicator.position.set(centerX + 0.024, centerY - 0.056, centerZ - 0.006);
    this.handbrakeIndicator.material = materials.redWarning;
    this.handbrakeIndicator.setEnabled(false);
    this.handbrakeIndicator.isPickable = false;

    // ── Direction indicator ──
    this.directionIndicator = MeshBuilder.CreateBox(
      'instrumentCluster_direction',
      { width: 0.018, height: 0.007, depth: 0.002 },
      scene,
    );
    this.directionIndicator.parent = this.root;
    this.directionIndicator.position.set(centerX, centerY - 0.056, centerZ - 0.006);
    this.directionIndicator.material = materials.amberInstrument;
    this.directionIndicator.setEnabled(false);
    this.directionIndicator.isPickable = false;
  }

  update(motion: VehicleMotionState, estimatedRpm: number, dt: number): void {
    const targetSpeedAngle = speedometerNeedleAngle(
      motion.speedKilometersPerHour,
      this.config.speedometer,
    );
    this.currentSpeedAngle = moveTowardExp(
      this.currentSpeedAngle,
      targetSpeedAngle,
      NEEDLE_SMOOTHING,
      dt,
    );
    this.speedNeedle.rotation.z = -this.currentSpeedAngle;

    const tachRange = this.config.tachometer.maxRpm - this.config.tachometer.minRpm;
    const tachClamped = Math.min(
      Math.max(estimatedRpm, this.config.tachometer.minRpm),
      this.config.tachometer.maxRpm,
    );
    const tachT = tachRange > 0 ? (tachClamped - this.config.tachometer.minRpm) / tachRange : 0;
    const targetTachAngle = tachT * TACH_MAX_SWEEP_RAD;
    this.currentTachAngle = moveTowardExp(
      this.currentTachAngle,
      targetTachAngle,
      NEEDLE_SMOOTHING,
      dt,
    );
    this.tachNeedle.rotation.z = -this.currentTachAngle;

    this.handbrakeIndicator.setEnabled(motion.handbrake);
    this.headlightIndicator.setEnabled(true);

    switch (motion.direction) {
      case 'forward':
        this.directionIndicator.setEnabled(motion.speedKilometersPerHour > 0.5);
        break;
      case 'reverse':
      case 'neutral':
        this.directionIndicator.setEnabled(true);
        break;
    }
  }

  dispose(): void {
    this.backingPlate.dispose();
    this.speedGauge.dispose();
    this.speedNeedle.dispose();
    this.speedNeedleBase.dispose();
    for (const tick of this.speedTickMarks) {
      tick.dispose();
    }
    this.speedTickMarks.length = 0;

    this.tachGauge.dispose();
    this.tachNeedle.dispose();
    this.tachNeedleBase.dispose();
    for (const tick of this.tachTickMarks) {
      tick.dispose();
    }
    this.tachTickMarks.length = 0;

    this.headlightIndicator.dispose();
    this.handbrakeIndicator.dispose();
    this.directionIndicator.dispose();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;
    this.root.dispose();
  }
}
