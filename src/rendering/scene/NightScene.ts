import { Scene } from '@babylonjs/core/scene';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { GraphicsConfig } from '@/config/graphicsConfig';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import { computeLocalVectors } from '@/vehicle/VehicleMath';
import type { Vec3, Quat } from '@/vehicle/VehicleMath';
import { defaultRoadNetwork, ROAD_THICKNESS } from '@/config/roadConfig';
import type { RoadSegment as LegacyRoadSegment } from '@/config/roadConfig';
import {
  computeRightNormalXZ,
  computeTangent,
  createRoadMeshBuilder,
  isOnRoad as isOnProceduralRoad,
  sampleBezier,
} from '@/road';
import type { RoadNetwork, RoadSegment as ProceduralRoadSegment } from '@/road';

export interface NightSceneConfig {
  readonly groundSize: number;
  readonly sceneColor: Color3;
  readonly roadColor: Color3;
  readonly groundColor: Color3;
  readonly fogDensity: number;
  readonly fogColor: Color3;
}

export interface ProceduralSceneRoadOptions {
  readonly network: RoadNetwork;
  /** When true, road meshes/dividers are streamed externally by RoadStreamingManager. */
  readonly streamed?: boolean;
}

/**
 * Fogbound Midnight palette: cold slate-blue horizon mist, wet dark asphalt,
 * deep pine-forest floor, and crisp moonlight contrast against warm halogen
 * headlights.
 */
const DEFAULT: NightSceneConfig = {
  groundSize: 700,
  sceneColor: new Color3(0.08, 0.11, 0.17),
  roadColor: new Color3(0.14, 0.15, 0.18),
  groundColor: new Color3(0.04, 0.055, 0.05),
  fogDensity: 0.0115,
  fogColor: new Color3(0.14, 0.19, 0.27),
};

// Headlight anchors in chassis-local space (+z forward, +x right, +y up).
const HEADLIGHT_OFFSET = { left: -0.78, right: 0.78 };
const HEADLIGHT_HEIGHT = 0.45;
const HEADLIGHT_FORWARD = 2.08;

// Roadside utility poles / street lamps
const LAMP_SPACING = 58;
const LAMP_OFFSET = 3.2;
const LAMP_HEIGHT = 9.2;
const LAMP_RANGE = 32;
const LAMP_INTENSITY = 1.1;
const MAX_PROCEDURAL_LAMPS = 26;

// Layered pine forest density along both road shoulders
const TREE_SPACING = 6.5;
const TREE_OFFSET = 1.9;
const MAX_PROCEDURAL_TREES = 380;

// Reflective European roadside delineator posts
const DELINEATOR_SPACING = 28;
const MAX_DELINEATORS = 110;

// Distance culling for street-lamp point lights, with hysteresis.
const LAMP_HYSTERESIS_ON = 85;
const LAMP_HYSTERESIS_OFF = 110;

/** Small deterministic PRNG so scene props are stable across reloads. */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Safely creates a procedural Canvas2D DynamicTexture. Returns null under
 * headless NullEngine/jsdom environments where Canvas 2D is unavailable.
 */
type DynamicCanvasCtx = ReturnType<DynamicTexture['getContext']>;

function createSafeDynamicTexture(
  name: string,
  width: number,
  height: number,
  scene: Scene,
  draw: (ctx: DynamicCanvasCtx, w: number, h: number) => void,
): DynamicTexture | null {
  if (scene.getEngine().getClassName() === 'NullEngine') return null;
  try {
    const tex = new DynamicTexture(name, { width, height }, scene, true);
    const ctx = tex.getContext();
    if (!ctx) {
      tex.dispose();
      return null;
    }
    draw(ctx, width, height);
    tex.update();
    return tex;
  } catch {
    return null;
  }
}

export class NightScene implements IDisposable {
  private readonly scene: Scene;
  private readonly hlL: SpotLight;
  private readonly hlR: SpotLight;
  private readonly hlBeamL: Mesh;
  private readonly hlBeamR: Mesh;
  private readonly skyAnchor: TransformNode;
  private readonly roadMat: StandardMaterial;
  private readonly divMat: StandardMaterial;
  private groundMesh: Mesh | null = null;
  private readonly lampLights: Array<{
    light: PointLight;
    x: number;
    z: number;
    on: boolean;
  }> = [];

  static create(
    engine: AbstractEngine,
    graphicsConfig: GraphicsConfig,
    sceneConfig?: Partial<NightSceneConfig>,
    proceduralRoads?: ProceduralSceneRoadOptions,
  ): NightScene {
    const cfg = { ...DEFAULT, ...sceneConfig };

    const scene = new Scene(engine);
    scene.skipPointerMovePicking = true;
    scene.clearColor = new Color4(cfg.sceneColor.r, cfg.sceneColor.g, cfg.sceneColor.b, 1.0);

    if (graphicsConfig.fogEnabled) {
      scene.fogMode = Scene.FOGMODE_EXP2;
      scene.fogDensity = cfg.fogDensity;
      scene.fogColor = cfg.fogColor;
    }

    const instance = new NightScene(scene, cfg);
    instance.addLighting(scene);
    instance.addNightSkyAndMoon(scene);
    instance.addGround(scene, cfg);

    if (proceduralRoads) {
      const segments = Array.from(proceduralRoads.network.segments.values());
      if (!proceduralRoads.streamed) {
        const builder = createRoadMeshBuilder(instance.roadMat, instance.divMat);
        builder.buildSegmentMeshes(segments, scene);
        builder.buildDividerMesh(segments, scene);
      }
      instance.addProceduralUtilityPoles(scene, segments);
      instance.addProceduralDelineatorsAndGuardrails(scene, segments);
      instance.addProceduralTrees(scene, segments, proceduralRoads.network.seed);
      instance.addMistSilhouette(scene, segments);
    } else {
      instance.addRoads(scene);
      instance.addStreetLamps(scene);
      instance.addTrees(scene);
    }

    return instance;
  }

  private constructor(scene: Scene, cfg: NightSceneConfig) {
    this.scene = scene;
    this.skyAnchor = new TransformNode('skyAnchor', scene);
    this.hlL = createHeadlight('headlightL', scene);
    this.hlR = createHeadlight('headlightR', scene);
    this.hlBeamL = createHeadlightBeam('headlightBeamL', scene);
    this.hlBeamR = createHeadlightBeam('headlightBeamR', scene);

    this.roadMat = new StandardMaterial('roadMat', scene);
    this.roadMat.diffuseColor = cfg.roadColor;
    // Wet midnight asphalt sheen catches warm headlights & cool moonlight.
    this.roadMat.specularColor = new Color3(0.46, 0.48, 0.52);
    this.roadMat.specularPower = 48;
    this.roadMat.ambientColor = cfg.roadColor.scale(0.5);

    this.divMat = new StandardMaterial('divMat', scene);
    this.divMat.diffuseColor = new Color3(0.82, 0.84, 0.88);
    this.divMat.specularColor = Color3.Black();
    this.divMat.emissiveColor = new Color3(0.76, 0.79, 0.84);
    this.divMat.disableLighting = true;
    this.divMat.freeze();
  }

  get(): Scene {
    return this.scene;
  }

  getRoadMaterial(): StandardMaterial {
    return this.roadMat;
  }

  getDividerMaterial(): StandardMaterial {
    return this.divMat;
  }

  /** Recenters the dynamic ground mesh beneath the player for unbounded driving. */
  updateGroundPosition(x: number, z: number): void {
    if (!this.groundMesh) return;
    this.groundMesh.position.x = x;
    this.groundMesh.position.z = z;
  }

  /**
   * Positions both headlights, subtle volumetric fog beams, and the distant
   * moonlit sky anchor relative to the vehicle.
   */
  updateVehicleLights(position: Vec3, rotation: Quat): void {
    const basis = computeLocalVectors(rotation);
    const f = basis.forward;
    const r = basis.right;
    const u = basis.up;
    const yaw = Math.atan2(f.x, f.z);

    const place = (side: number, light: SpotLight, beam: Mesh): void => {
      const lx = position.x + r.x * side + u.x * HEADLIGHT_HEIGHT + f.x * HEADLIGHT_FORWARD;
      const ly = position.y + r.y * side + u.y * HEADLIGHT_HEIGHT + f.y * HEADLIGHT_FORWARD;
      const lz = position.z + r.z * side + u.z * HEADLIGHT_HEIGHT + f.z * HEADLIGHT_FORWARD;
      light.position.set(lx, ly, lz);
      light.direction.set(f.x, f.y - 0.085, f.z);

      // Position volumetric cone projecting forward from headlight lens
      beam.position.set(lx + f.x * 5.2, ly - 0.16, lz + f.z * 5.2);
      beam.rotation.set(Math.PI * 0.5 + 0.055, yaw, 0);
    };

    place(HEADLIGHT_OFFSET.left, this.hlL, this.hlBeamL);
    place(HEADLIGHT_OFFSET.right, this.hlR, this.hlBeamR);

    this.skyAnchor.position.set(position.x, 0, position.z);
    this.updateLampDistanceCulling(position.x, position.z);
  }

  private addLighting(scene: Scene): void {
    const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
    ambient.intensity = 0.5;
    ambient.diffuse = new Color3(0.32, 0.42, 0.58);
    ambient.groundColor = new Color3(0.08, 0.11, 0.15);

    const moonlight = new DirectionalLight('moonlight', new Vector3(-0.22, -0.58, -0.78), scene);
    moonlight.intensity = 0.68;
    moonlight.diffuse = new Color3(0.66, 0.78, 0.96);
    moonlight.specular = new Color3(0.42, 0.52, 0.68);
  }

  /**
   * Misty moonlit sky dome + cratered full moon + atmospheric blue halo.
   * All elements bypass scene fog so the moon always glows cleanly through
   * the midnight cloud deck.
   */
  private addNightSkyAndMoon(scene: Scene): void {
    // Sky dome with vertical midnight-to-fog horizon gradient & subtle clouds
    const skyDome = MeshBuilder.CreateSphere(
      'nightSkyDome',
      { diameter: 620, segments: 12, sideOrientation: Mesh.BACKSIDE },
      scene,
    );
    skyDome.parent = this.skyAnchor;
    skyDome.isPickable = false;
    skyDome.infiniteDistance = false;

    const skyMat = new StandardMaterial('nightSkyMat', scene);
    skyMat.disableLighting = true;
    skyMat.fogEnabled = false;
    const skyTex = createSafeDynamicTexture('nightSkyTex', 256, 256, scene, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#090e19');
      grad.addColorStop(0.28, '#10192a');
      grad.addColorStop(0.46, '#1b283d');
      grad.addColorStop(0.54, '#24334a');
      grad.addColorStop(1.0, '#162030');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Soft nocturnal cloud streaks across the upper sky
      const rng = seededRandom(0x4d00);
      for (let i = 0; i < 42; i++) {
        const cx = rng() * w;
        const cy = h * (0.14 + rng() * 0.34);
        const rx = 24 + rng() * 58;
        const ry = 4 + rng() * 11;
        const alpha = 0.04 + rng() * 0.08;
        const cg = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
        cg.addColorStop(0, `rgba(140, 170, 210, ${alpha.toFixed(3)})`);
        cg.addColorStop(1, 'rgba(140, 170, 210, 0)');
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, ry / rx);
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
    if (skyTex) {
      skyMat.emissiveTexture = skyTex;
    } else {
      skyMat.emissiveColor = new Color3(0.12, 0.17, 0.25);
    }
    skyMat.freeze();
    skyDome.material = skyMat;

    // Atmospheric radial moon halo behind the lunar disc
    const halo = MeshBuilder.CreatePlane('moonHalo', { size: 78 }, scene);
    halo.parent = this.skyAnchor;
    halo.position.set(16, 62, 238);
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    halo.isPickable = false;

    const haloMat = new StandardMaterial('moonHaloMat', scene);
    haloMat.disableLighting = true;
    haloMat.fogEnabled = false;
    haloMat.backFaceCulling = false;
    const haloTex = createSafeDynamicTexture('moonHaloTex', 128, 128, scene, (ctx, w, h) => {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const g = ctx.createRadialGradient(cx, cy, w * 0.08, cx, cy, w * 0.5);
      g.addColorStop(0.0, 'rgba(205, 224, 255, 0.52)');
      g.addColorStop(0.32, 'rgba(135, 170, 220, 0.20)');
      g.addColorStop(0.7, 'rgba(72, 102, 148, 0.06)');
      g.addColorStop(1.0, 'rgba(40, 60, 95, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    if (haloTex) {
      haloTex.hasAlpha = true;
      haloMat.emissiveTexture = haloTex;
      haloMat.opacityTexture = haloTex;
    } else {
      haloMat.emissiveColor = new Color3(0.55, 0.68, 0.88);
      haloMat.alpha = 0.2;
    }
    haloMat.freeze();
    halo.material = haloMat;

    // Full textured moon disc high above the foggy road horizon
    const moon = MeshBuilder.CreateDisc('fullMoon', { radius: 8.6, tessellation: 24 }, scene);
    moon.parent = this.skyAnchor;
    moon.position.set(16, 62, 234);
    moon.billboardMode = Mesh.BILLBOARDMODE_ALL;
    moon.isPickable = false;

    const moonMat = new StandardMaterial('fullMoonMat', scene);
    moonMat.disableLighting = true;
    moonMat.fogEnabled = false;
    const moonTex = createSafeDynamicTexture('fullMoonTex', 128, 128, scene, (ctx, w, h) => {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = w * 0.48;
      const base = ctx.createRadialGradient(cx - 8, cy - 8, 6, cx, cy, r);
      base.addColorStop(0, '#eef4ff');
      base.addColorStop(0.72, '#cfdcf0');
      base.addColorStop(1, '#98adc9');
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Subtle lunar maria / craters
      const maria: ReadonlyArray<[number, number, number, number]> = [
        [0.42, 0.38, 0.16, 0.22],
        [0.58, 0.44, 0.14, 0.19],
        [0.48, 0.58, 0.18, 0.16],
        [0.36, 0.54, 0.1, 0.14],
        [0.64, 0.62, 0.11, 0.15],
        [0.52, 0.28, 0.09, 0.13],
      ];
      for (const [mx, my, mr, alpha] of maria) {
        ctx.fillStyle = `rgba(110, 128, 156, ${alpha})`;
        ctx.beginPath();
        ctx.arc(mx * w, my * h, mr * w, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    if (moonTex) {
      moonMat.emissiveTexture = moonTex;
    } else {
      moonMat.emissiveColor = new Color3(0.86, 0.91, 0.98);
    }
    moonMat.freeze();
    moon.material = moonMat;
  }

  private addGround(scene: Scene, cfg: NightSceneConfig): void {
    const ground = MeshBuilder.CreateGround(
      'ground',
      { width: cfg.groundSize, height: cfg.groundSize },
      scene,
    );
    ground.position.y = -0.5;
    const mat = new StandardMaterial('groundMat', scene);
    mat.diffuseColor = cfg.groundColor;
    mat.specularColor = Color3.Black();
    mat.ambientColor = cfg.groundColor.scale(0.6);
    ground.material = mat;
    ground.isPickable = false;
    this.groundMesh = ground;
  }

  private addRoads(scene: Scene): void {
    for (const segment of defaultRoadNetwork) {
      const alongZ = segment.axis === 'z';
      const road = MeshBuilder.CreateBox(
        `road_${segment.x}_${segment.z}_${segment.axis}`,
        alongZ
          ? { width: segment.width, height: ROAD_THICKNESS, depth: segment.length }
          : { width: segment.length, height: ROAD_THICKNESS, depth: segment.width },
        scene,
      );
      road.position = new Vector3(segment.x, ROAD_THICKNESS / 2, segment.z);
      road.receiveShadows = true;
      road.material = this.roadMat;

      this.addDividerLine(scene, segment, this.divMat);
    }
  }

  /** Dashed centre line along a segment's driving axis via thin instances. */
  private addDividerLine(scene: Scene, segment: LegacyRoadSegment, divMat: StandardMaterial): void {
    const alongZ = segment.axis === 'z';
    const step = 4;
    const count = Math.floor(segment.length / step);

    const master = MeshBuilder.CreateBox(
      'divMaster',
      { width: 0.15, height: 0.02, depth: 1 },
      scene,
    );
    master.material = divMat;

    const matrices: Matrix[] = [];
    for (let i = 0; i < count; i++) {
      const along = -segment.length / 2 + i * step + 2;
      const pos = new Vector3(
        alongZ ? segment.x : segment.x + along,
        ROAD_THICKNESS + 0.01,
        alongZ ? segment.z + along : segment.z,
      );
      matrices.push(buildComposeMatrix(pos, alongZ ? 0 : Math.PI / 2));
    }
    if (matrices.length > 0) {
      master.thinInstanceAdd(matrices);
    }
  }

  /** Street lamps along the legacy static road (retained for unit-test compatibility). */
  private addStreetLamps(scene: Scene): void {
    const poleMat = new StandardMaterial('poleMat', scene);
    poleMat.diffuseColor = new Color3(0.2, 0.2, 0.2);
    poleMat.specularColor = new Color3(0.1, 0.1, 0.1);
    poleMat.ambientColor = new Color3(0.1, 0.1, 0.1);

    const bulbMat = new StandardMaterial('lampBulbMat', scene);
    bulbMat.diffuseColor = new Color3(1.0, 0.95, 0.75);
    bulbMat.emissiveColor = new Color3(1.0, 0.9, 0.6);

    const main = defaultRoadNetwork[0]!;
    const length = main.length;
    const positions: Array<[number, number]> = [];
    for (let z = -length / 2 + LAMP_SPACING; z < length / 2; z += LAMP_SPACING) {
      positions.push([-main.width / 2 - LAMP_OFFSET, z]);
      positions.push([main.width / 2 + LAMP_OFFSET, z]);
    }

    positions.forEach(([x, z], index) => {
      const pole = MeshBuilder.CreateCylinder(
        `lamp_${index}`,
        { height: 5, diameter: 0.18 },
        scene,
      );
      pole.position = new Vector3(x, 2.5, z);
      pole.material = poleMat;

      const bulb = MeshBuilder.CreateSphere(`lampBulb_${index}`, { diameter: 0.3 }, scene);
      bulb.position = new Vector3(x, 4.6, z);
      bulb.material = bulbMat;

      const light = new PointLight(`lampLight_${index}`, new Vector3(x, 3.8, z), scene);
      light.intensity = LAMP_INTENSITY;
      light.range = LAMP_RANGE;
      light.diffuse = new Color3(0.85, 0.9, 1.0);
      light.setEnabled(false);
      this.lampLights.push({ light, x, z, on: false });
    });
  }

  /**
   * Turns on only the pole lights within range of the vehicle, using
   * hysteresis so lights never flicker at threshold boundaries.
   */
  updateLampDistanceCulling(px: number, pz: number): void {
    for (const lamp of this.lampLights) {
      const dx = lamp.x - px;
      const dz = lamp.z - pz;
      const distSq = dx * dx + dz * dz;
      if (lamp.on) {
        if (distSq > LAMP_HYSTERESIS_OFF * LAMP_HYSTERESIS_OFF) {
          lamp.on = false;
          lamp.light.setEnabled(false);
        }
      } else {
        if (distSq < LAMP_HYSTERESIS_ON * LAMP_HYSTERESIS_ON) {
          lamp.on = true;
          lamp.light.setEnabled(true);
        }
      }
    }
  }

  /** Legacy conifer trees for non-procedural mode. */
  private addTrees(scene: Scene): void {
    const trunkMat = new StandardMaterial('treeTrunkMat', scene);
    trunkMat.diffuseColor = new Color3(0.1, 0.07, 0.05);
    trunkMat.specularColor = Color3.Black();

    const foliageMat = new StandardMaterial('treeFoliageMat', scene);
    foliageMat.diffuseColor = new Color3(0.05, 0.09, 0.07);
    foliageMat.specularColor = Color3.Black();

    const trunkMaster = MeshBuilder.CreateCylinder(
      'treeTrunkMaster',
      { height: 0.9, diameter: 0.25 },
      scene,
    );
    trunkMaster.material = trunkMat;

    const foliageMaster = MeshBuilder.CreateCylinder(
      'treeFoliageMaster',
      { height: 1, diameterBottom: 1, diameterTop: 0, tessellation: 6 },
      scene,
    );
    foliageMaster.material = foliageMat;

    const rand = seededRandom(0x5eed);
    const margin = 1.0;
    const trunkMatrices: Matrix[] = [];
    const foliageMatrices: Matrix[] = [];

    for (const segment of defaultRoadNetwork) {
      const alongZ = segment.axis === 'z';
      const halfLength = segment.length / 2;
      const halfWidth = segment.width / 2;
      const count = Math.floor(segment.length / TREE_SPACING);

      for (let i = 0; i < count; i++) {
        const along = -halfLength + i * TREE_SPACING + rand() * 3;
        const jitter = rand() * 2;
        const side = i % 2 === 0 ? -1 : 1;
        const cross = side * (halfWidth + TREE_OFFSET + jitter);

        const x = alongZ ? segment.x + cross : segment.x + along + jitter * 0.5;
        const z = alongZ ? segment.z + along : segment.z + cross;
        if (isOnRoad(x, z, margin)) continue;

        const height = 2.5 + rand() * 2.5;
        const bottom = 1.4 + rand() * 0.8;
        const rotationY = rand() * Math.PI * 2;

        trunkMatrices.push(buildComposeMatrix(new Vector3(x, 0.45, z), rotationY));
        foliageMatrices.push(
          buildComposeMatrix(new Vector3(x, 0.9 + height / 2, z), rotationY, {
            x: bottom,
            y: height,
            z: bottom,
          }),
        );
      }
    }

    if (trunkMatrices.length > 0) {
      trunkMaster.thinInstanceAdd(trunkMatrices);
    }
    if (foliageMatrices.length > 0) {
      foliageMaster.thinInstanceAdd(foliageMatrices);
    }
  }

  /**
   * Tall wooden utility poles with horizontal crossarms and dark power lines
   * running along the left shoulder of generated roads (thin-instanced).
   */
  private addProceduralUtilityPoles(
    scene: Scene,
    segments: readonly ProceduralRoadSegment[],
  ): void {
    const woodMat = new StandardMaterial('utilityWoodMat', scene);
    woodMat.diffuseColor = new Color3(0.11, 0.09, 0.08);
    woodMat.specularColor = Color3.Black();
    woodMat.ambientColor = new Color3(0.05, 0.05, 0.06);
    woodMat.freeze();

    const wireMat = new StandardMaterial('utilityWireMat', scene);
    wireMat.diffuseColor = Color3.Black();
    wireMat.specularColor = Color3.Black();
    wireMat.emissiveColor = new Color3(0.04, 0.05, 0.08);
    wireMat.disableLighting = true;
    wireMat.freeze();

    const poles: Array<{ x: number; z: number; yaw: number; segId: number }> = [];
    for (const segment of segments) {
      if (poles.length >= MAX_PROCEDURAL_LAMPS) break;
      const count = Math.max(1, Math.floor(segment.length / LAMP_SPACING));
      const offset = -(segment.width * 0.5 + LAMP_OFFSET);

      for (let i = 0; i < count && poles.length < MAX_PROCEDURAL_LAMPS; i++) {
        const t = (i + 0.5) / count;
        const pt = sampleBezier(segment.controlPoints, t);
        const tangent = computeTangent(segment.controlPoints, t);
        const right = computeRightNormalXZ(tangent);
        const x = pt.x + right.x * offset;
        const z = pt.z + right.z * offset;
        if (isOnProceduralRoad(x, z, segments, 1.0)) continue;
        poles.push({ x, z, yaw: Math.atan2(tangent.x, tangent.z), segId: segment.id });
      }
    }

    if (poles.length === 0) return;

    const poleMaster = MeshBuilder.CreateCylinder(
      'lampPoleMaster',
      { height: LAMP_HEIGHT, diameterTop: 0.16, diameterBottom: 0.24, tessellation: 6 },
      scene,
    );
    poleMaster.material = woodMat;
    poleMaster.isPickable = false;

    const crossarmMaster = MeshBuilder.CreateBox(
      'utilityCrossarmMaster',
      { width: 2.1, height: 0.14, depth: 0.14 },
      scene,
    );
    crossarmMaster.material = woodMat;
    crossarmMaster.isPickable = false;

    const wireMaster = MeshBuilder.CreateBox(
      'utilityWireMaster',
      { width: 0.035, height: 0.035, depth: 1 },
      scene,
    );
    wireMaster.material = wireMat;
    wireMaster.isPickable = false;

    const poleMatrices: Matrix[] = [];
    const crossarmMatrices: Matrix[] = [];
    const wireMatrices: Matrix[] = [];

    poles.forEach((p, index) => {
      poleMatrices.push(buildComposeMatrix(new Vector3(p.x, LAMP_HEIGHT * 0.5 - 0.3, p.z), p.yaw));
      crossarmMatrices.push(buildComposeMatrix(new Vector3(p.x, LAMP_HEIGHT - 1.1, p.z), p.yaw));

      // Connect consecutive poles with twin overhead power lines
      if (index > 0) {
        const prev = poles[index - 1]!;
        const dx = p.x - prev.x;
        const dz = p.z - prev.z;
        const span = Math.hypot(dx, dz);
        if (span > 12 && span < 95) {
          const mx = (prev.x + p.x) * 0.5;
          const mz = (prev.z + p.z) * 0.5;
          const wireYaw = Math.atan2(dx, dz);
          const rx = Math.cos(wireYaw);
          const rz = -Math.sin(wireYaw);
          for (const lat of [-0.72, 0.72]) {
            wireMatrices.push(
              buildComposeMatrix(
                new Vector3(mx + rx * lat, LAMP_HEIGHT - 1.45, mz + rz * lat),
                wireYaw,
                { x: 1, y: 1, z: span },
              ),
            );
          }
        }
      }

      // Subtle cool mist ambient point light near selected poles (distance-culled)
      if (index % 2 === 0) {
        const light = new PointLight(
          `lampLight_${index}`,
          new Vector3(p.x, LAMP_HEIGHT - 2.0, p.z),
          scene,
        );
        light.intensity = LAMP_INTENSITY;
        light.range = LAMP_RANGE;
        light.diffuse = new Color3(0.62, 0.74, 0.92);
        light.setEnabled(false);
        this.lampLights.push({ light, x: p.x, z: p.z, on: false });
      }
    });

    poleMaster.thinInstanceAdd(poleMatrices);
    crossarmMaster.thinInstanceAdd(crossarmMatrices);
    poleMaster.freezeWorldMatrix();
    crossarmMaster.freezeWorldMatrix();
    if (wireMatrices.length > 0) {
      wireMaster.thinInstanceAdd(wireMatrices);
      wireMaster.freezeWorldMatrix();
    } else {
      wireMaster.dispose();
    }
  }

  /**
   * Reflective European white/black road delineator posts along both shoulders
   * plus galvanized steel guardrails along curves (all thin-instanced).
   */
  private addProceduralDelineatorsAndGuardrails(
    scene: Scene,
    segments: readonly ProceduralRoadSegment[],
  ): void {
    const postMat = new StandardMaterial('delineatorPostMat', scene);
    postMat.diffuseColor = new Color3(0.75, 0.78, 0.82);
    postMat.specularColor = Color3.Black();
    postMat.emissiveColor = new Color3(0.18, 0.2, 0.24);
    postMat.freeze();

    const bandMat = new StandardMaterial('delineatorBandMat', scene);
    bandMat.diffuseColor = Color3.Black();
    bandMat.specularColor = Color3.Black();
    bandMat.emissiveColor = new Color3(0.86, 0.9, 0.96);
    bandMat.disableLighting = true;
    bandMat.freeze();

    const railMat = new StandardMaterial('guardrailMat', scene);
    railMat.diffuseColor = new Color3(0.32, 0.36, 0.42);
    railMat.specularColor = new Color3(0.45, 0.48, 0.54);
    railMat.specularPower = 32;
    railMat.freeze();

    const postMatrices: Matrix[] = [];
    const reflectorMatrices: Matrix[] = [];
    const railMatrices: Matrix[] = [];
    const railPostMatrices: Matrix[] = [];

    for (const segment of segments) {
      const halfWidth = segment.width * 0.5;

      // Delineator posts on straight and curved shoulders
      if (postMatrices.length < MAX_DELINEATORS) {
        const count = Math.max(1, Math.floor(segment.length / DELINEATOR_SPACING));
        const offset = halfWidth + 0.85;
        for (let i = 0; i < count && postMatrices.length < MAX_DELINEATORS; i++) {
          const t = (i + 0.4) / count;
          const pt = sampleBezier(segment.controlPoints, t);
          const tangent = computeTangent(segment.controlPoints, t);
          const right = computeRightNormalXZ(tangent);
          const yaw = Math.atan2(tangent.x, tangent.z);

          for (const side of [-1, 1]) {
            if (postMatrices.length >= MAX_DELINEATORS) break;
            const x = pt.x + right.x * side * offset;
            const z = pt.z + right.z * side * offset;
            if (isOnProceduralRoad(x, z, segments, 0.35)) continue;
            postMatrices.push(buildComposeMatrix(new Vector3(x, 0.42, z), yaw));
            reflectorMatrices.push(buildComposeMatrix(new Vector3(x, 0.72, z), yaw));
          }
        }
      }

      // Galvanized steel guardrails along the right shoulder of origin & curves
      if ((segment.type === 'curve' || segment.id === 0) && railMatrices.length < 120) {
        const steps = segment.type === 'curve' ? 10 : 8;
        const railOffset = halfWidth + 0.95;
        const segSpan = (segment.length / steps) * 1.06;
        for (let i = 0; i < steps && railMatrices.length < 120; i++) {
          const t = (i + 0.5) / steps;
          const pt = sampleBezier(segment.controlPoints, t);
          const tangent = computeTangent(segment.controlPoints, t);
          const right = computeRightNormalXZ(tangent);
          const yaw = Math.atan2(tangent.x, tangent.z);
          const x = pt.x + right.x * railOffset;
          const z = pt.z + right.z * railOffset;
          if (isOnProceduralRoad(x, z, segments, 0.4)) continue;
          railMatrices.push(
            buildComposeMatrix(new Vector3(x, 0.62, z), yaw, { x: 1, y: 1, z: segSpan }),
          );
          railPostMatrices.push(buildComposeMatrix(new Vector3(x, 0.34, z), yaw));
        }
      }
    }

    if (postMatrices.length > 0) {
      const postMaster = MeshBuilder.CreateBox(
        'delineatorPostMaster',
        { width: 0.11, height: 0.88, depth: 0.08 },
        scene,
      );
      postMaster.material = postMat;
      postMaster.isPickable = false;
      postMaster.thinInstanceAdd(postMatrices);
      postMaster.freezeWorldMatrix();

      const reflMaster = MeshBuilder.CreateBox(
        'delineatorReflMaster',
        { width: 0.125, height: 0.16, depth: 0.095 },
        scene,
      );
      reflMaster.material = bandMat;
      reflMaster.isPickable = false;
      reflMaster.thinInstanceAdd(reflectorMatrices);
      reflMaster.freezeWorldMatrix();
    }

    if (railMatrices.length > 0) {
      const railMaster = MeshBuilder.CreateBox(
        'guardrailBeamMaster',
        { width: 0.09, height: 0.24, depth: 1 },
        scene,
      );
      railMaster.material = railMat;
      railMaster.isPickable = false;
      railMaster.thinInstanceAdd(railMatrices);
      railMaster.freezeWorldMatrix();

      const railPostMaster = MeshBuilder.CreateBox(
        'guardrailPostMaster',
        { width: 0.08, height: 0.72, depth: 0.08 },
        scene,
      );
      railPostMaster.material = railMat;
      railPostMaster.isPickable = false;
      railPostMaster.thinInstanceAdd(railPostMatrices);
      railPostMaster.freezeWorldMatrix();
    }
  }

  /**
   * Layered multi-tier conifer pine forest flanking both road shoulders
   * (4 thin-instance draw calls total: trunk + 3 stacked pine bough tiers).
   */
  private addProceduralTrees(
    scene: Scene,
    segments: readonly ProceduralRoadSegment[],
    seed: number,
  ): void {
    const trunkMat = new StandardMaterial('treeTrunkMat', scene);
    trunkMat.diffuseColor = new Color3(0.04, 0.032, 0.028);
    trunkMat.specularColor = Color3.Black();
    trunkMat.ambientColor = new Color3(0.02, 0.022, 0.028);
    trunkMat.freeze();

    const foliageMat = new StandardMaterial('treeFoliageMat', scene);
    foliageMat.diffuseColor = new Color3(0.022, 0.042, 0.04);
    foliageMat.specularColor = Color3.Black();
    foliageMat.ambientColor = new Color3(0.015, 0.028, 0.036);
    foliageMat.freeze();

    const trunkMaster = MeshBuilder.CreateCylinder(
      'treeTrunkMaster',
      { height: 1, diameterBottom: 0.34, diameterTop: 0.16, tessellation: 5 },
      scene,
    );
    trunkMaster.material = trunkMat;
    trunkMaster.isPickable = false;

    const tierLowMaster = MeshBuilder.CreateCylinder(
      'treeFoliageLowMaster',
      { height: 1, diameterBottom: 1, diameterTop: 0.18, tessellation: 6 },
      scene,
    );
    tierLowMaster.material = foliageMat;
    tierLowMaster.isPickable = false;

    const tierMidMaster = MeshBuilder.CreateCylinder(
      'treeFoliageMidMaster',
      { height: 1, diameterBottom: 1, diameterTop: 0.12, tessellation: 6 },
      scene,
    );
    tierMidMaster.material = foliageMat;
    tierMidMaster.isPickable = false;

    const tierTopMaster = MeshBuilder.CreateCylinder(
      'treeFoliageTopMaster',
      { height: 1, diameterBottom: 1, diameterTop: 0, tessellation: 6 },
      scene,
    );
    tierTopMaster.material = foliageMat;
    tierTopMaster.isPickable = false;

    const rand = seededRandom(seed ^ 0x5eed);
    const margin = 1.4;
    const trunkMatrices: Matrix[] = [];
    const lowMatrices: Matrix[] = [];
    const midMatrices: Matrix[] = [];
    const topMatrices: Matrix[] = [];

    for (const segment of segments) {
      if (trunkMatrices.length >= MAX_PROCEDURAL_TREES) break;
      const halfWidth = segment.width / 2;
      const count = Math.floor(segment.length / TREE_SPACING);

      for (let i = 0; i < count && trunkMatrices.length < MAX_PROCEDURAL_TREES; i++) {
        const t = Math.min(Math.max((i + rand()) / Math.max(count, 1), 0), 1);
        const pt = sampleBezier(segment.controlPoints, t);
        const tangent = computeTangent(segment.controlPoints, t);
        const right = computeRightNormalXZ(tangent);

        // Alternate near-road pines and deeper backdrop silhouettes
        const side = i % 2 === 0 ? -1 : 1;
        const depthBand = i % 3 === 0 ? 5.5 + rand() * 8.5 : rand() * 3.8;
        const cross = side * (halfWidth + TREE_OFFSET + depthBand);
        const x = pt.x + right.x * cross;
        const z = pt.z + right.z * cross;
        if (isOnProceduralRoad(x, z, segments, margin)) continue;

        const scaleH = 7.5 + rand() * 6.5;
        const width = 2.6 + rand() * 1.9;
        const trunkH = scaleH * 0.34;
        const rotY = rand() * Math.PI * 2;

        trunkMatrices.push(
          buildComposeMatrix(new Vector3(x, trunkH * 0.5 - 0.3, z), rotY, {
            x: 1,
            y: trunkH,
            z: 1,
          }),
        );
        lowMatrices.push(
          buildComposeMatrix(new Vector3(x, trunkH * 0.72 + scaleH * 0.22, z), rotY, {
            x: width,
            y: scaleH * 0.4,
            z: width,
          }),
        );
        midMatrices.push(
          buildComposeMatrix(new Vector3(x, trunkH * 0.72 + scaleH * 0.47, z), rotY + 0.5, {
            x: width * 0.76,
            y: scaleH * 0.36,
            z: width * 0.76,
          }),
        );
        topMatrices.push(
          buildComposeMatrix(new Vector3(x, trunkH * 0.72 + scaleH * 0.72, z), rotY + 1.0, {
            x: width * 0.48,
            y: scaleH * 0.34,
            z: width * 0.48,
          }),
        );
      }
    }

    if (trunkMatrices.length > 0) {
      trunkMaster.thinInstanceAdd(trunkMatrices);
      tierLowMaster.thinInstanceAdd(lowMatrices);
      tierMidMaster.thinInstanceAdd(midMatrices);
      tierTopMaster.thinInstanceAdd(topMatrices);
      trunkMaster.freezeWorldMatrix();
      tierLowMaster.freezeWorldMatrix();
      tierMidMaster.freezeWorldMatrix();
      tierTopMaster.freezeWorldMatrix();
    }
  }

  /**
   * Subtle eerie roadside silhouette standing quietly between the pine trees
   * in the fog (atmospheric psychological-horror detail).
   */
  private addMistSilhouette(scene: Scene, segments: readonly ProceduralRoadSegment[]): void {
    const origin = segments[0];
    if (!origin) return;
    const pt = sampleBezier(origin.controlPoints, 0.72);
    const tangent = computeTangent(origin.controlPoints, 0.72);
    const right = computeRightNormalXZ(tangent);
    const x = pt.x + right.x * (origin.width * 0.5 + 3.8);
    const z = pt.z + right.z * (origin.width * 0.5 + 3.8);

    const mat = new StandardMaterial('mistFigureMat', scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = new Color3(0.02, 0.025, 0.035);
    mat.freeze();

    const root = new TransformNode('mistFigure_root', scene);
    root.position.set(x, 0, z);

    const torso = MeshBuilder.CreateBox(
      'mistFigure_torso',
      { width: 0.44, height: 1.05, depth: 0.22 },
      scene,
    );
    torso.parent = root;
    torso.position.y = 1.48;
    torso.material = mat;
    torso.isPickable = false;

    const head = MeshBuilder.CreateSphere(
      'mistFigure_head',
      { diameter: 0.28, segments: 6 },
      scene,
    );
    head.parent = root;
    head.position.y = 2.18;
    head.material = mat;
    head.isPickable = false;

    for (const side of [-0.12, 0.12]) {
      const leg = MeshBuilder.CreateCylinder(
        `mistFigure_leg_${side > 0 ? 'r' : 'l'}`,
        { height: 1.05, diameter: 0.14, tessellation: 5 },
        scene,
      );
      leg.parent = root;
      leg.position.set(side, 0.5, 0);
      leg.material = mat;
      leg.isPickable = false;
    }

    for (const side of [-0.28, 0.28]) {
      const arm = MeshBuilder.CreateCylinder(
        `mistFigure_arm_${side > 0 ? 'r' : 'l'}`,
        { height: 0.92, diameter: 0.11, tessellation: 5 },
        scene,
      );
      arm.parent = root;
      arm.position.set(side, 1.38, 0);
      arm.rotation.z = side > 0 ? 0.08 : -0.08;
      arm.material = mat;
      arm.isPickable = false;
    }
  }

  dispose(): void {
    this.scene.dispose();
  }
}

/**
 * True when (x, z) sits on any legacy road segment (plus a small margin).
 */
function isOnRoad(x: number, z: number, margin: number): boolean {
  for (const segment of defaultRoadNetwork) {
    if (segment.axis === 'z') {
      const onX = Math.abs(x - segment.x) < segment.width / 2 + margin;
      const onZ = Math.abs(z - segment.z) < segment.length / 2 + margin;
      if (onX && onZ) return true;
    } else {
      const onX = Math.abs(x - segment.x) < segment.length / 2 + margin;
      const onZ = Math.abs(z - segment.z) < segment.width / 2 + margin;
      if (onX && onZ) return true;
    }
  }
  return false;
}

function buildComposeMatrix(
  position: Vector3,
  rotationY: number,
  scale: { x: number; y: number; z: number } = { x: 1, y: 1, z: 1 },
): Matrix {
  const rotation = new Quaternion();
  rotation.set(0, Math.sin(rotationY / 2), 0, Math.cos(rotationY / 2));
  const result = new Matrix();
  Matrix.ComposeToRef(new Vector3(scale.x, scale.y, scale.z), rotation, position, result);
  return result;
}

function createHeadlight(name: string, scene: Scene): SpotLight {
  const light = new SpotLight(
    name,
    new Vector3(0, 1, 0),
    new Vector3(0, -0.085, 1),
    Math.PI / 3.2,
    1.4,
    scene,
  );
  light.intensity = 4.4;
  light.range = 98;
  light.diffuse = new Color3(1.0, 0.9, 0.72);
  light.specular = new Color3(0.9, 0.8, 0.6);
  return light;
}

function createHeadlightBeam(name: string, scene: Scene): Mesh {
  const beam = MeshBuilder.CreateCylinder(
    name,
    { height: 8.5, diameterTop: 2.2, diameterBottom: 0.28, tessellation: 10 },
    scene,
  );
  const mat = new StandardMaterial(`${name}Mat`, scene);
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = new Color3(0.95, 0.86, 0.68);
  mat.alpha = 0.016;
  mat.backFaceCulling = false;
  mat.disableLighting = true;
  mat.freeze();
  beam.material = mat;
  beam.isPickable = false;
  return beam;
}
