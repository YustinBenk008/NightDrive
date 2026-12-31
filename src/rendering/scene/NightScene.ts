import { Scene } from '@babylonjs/core/scene';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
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

const DEFAULT: NightSceneConfig = {
  groundSize: 600,
  sceneColor: new Color3(0.05, 0.05, 0.11),
  roadColor: new Color3(0.2, 0.2, 0.23),
  groundColor: new Color3(0.06, 0.08, 0.05),
  fogDensity: 0.0016,
  fogColor: new Color3(0.06, 0.06, 0.09),
};

// Headlight anchors in chassis-local space (+z forward, +x right, +y up).
const HEADLIGHT_OFFSET = { left: -0.95, right: 0.95 };
const HEADLIGHT_HEIGHT = 0.55;
const HEADLIGHT_FORWARD = 2.05;

// Street lamps line the main drag; spacing and offset from the road centre.
const LAMP_SPACING = 60;
const LAMP_OFFSET = 7.5;
const LAMP_HEIGHT = 5;
const LAMP_RANGE = 38;
const LAMP_INTENSITY = 2.2;
const MAX_PROCEDURAL_LAMPS = 28;

const TREE_SPACING = 14;
const TREE_OFFSET = 2.5;
const MAX_PROCEDURAL_TREES = 220;

// Distance culling for street-lamp point lights, with hysteresis so a
// switching edge does not flicker the lights while the car drives past.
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

export class NightScene implements IDisposable {
  private readonly scene: Scene;
  private readonly hlL: SpotLight;
  private readonly hlR: SpotLight;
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
      scene.fogMode = Scene.FOGMODE_EXP;
      scene.fogDensity = cfg.fogDensity;
      scene.fogColor = cfg.fogColor;
    }

    const instance = new NightScene(scene, cfg);
    instance.addLighting(scene);
    instance.addGround(scene, cfg);

    if (proceduralRoads) {
      const segments = Array.from(proceduralRoads.network.segments.values());
      if (!proceduralRoads.streamed) {
        const builder = createRoadMeshBuilder(instance.roadMat, instance.divMat);
        builder.buildSegmentMeshes(segments, scene);
        builder.buildDividerMesh(segments, scene);
      }
      instance.addProceduralStreetLamps(scene, segments);
      instance.addProceduralTrees(scene, segments, proceduralRoads.network.seed);
    } else {
      instance.addRoads(scene);
      instance.addStreetLamps(scene);
      instance.addTrees(scene);
    }

    return instance;
  }

  private constructor(scene: Scene, cfg: NightSceneConfig) {
    this.scene = scene;
    this.hlL = createHeadlight('headlightL', scene);
    this.hlR = createHeadlight('headlightR', scene);

    this.roadMat = new StandardMaterial('roadMat', scene);
    this.roadMat.diffuseColor = cfg.roadColor;
    // Slightly reflective so headlights and moonlight read the surface.
    this.roadMat.specularColor = new Color3(0.28, 0.28, 0.32);
    this.roadMat.specularPower = 32;
    this.roadMat.ambientColor = cfg.roadColor.scale(0.6);

    this.divMat = new StandardMaterial('divMat', scene);
    this.divMat.diffuseColor = new Color3(0.85, 0.8, 0.15);
    this.divMat.specularColor = Color3.Black();
    this.divMat.emissiveColor = new Color3(0.75, 0.68, 0.12);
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
   * Positions both headlights on the chassis and points them forward,
   * so they actually light the road ahead of the vehicle.
   */
  updateVehicleLights(position: Vec3, rotation: Quat): void {
    const basis = computeLocalVectors(rotation);
    const f = basis.forward;
    const r = basis.right;
    const u = basis.up;

    const place = (side: number, light: SpotLight): void => {
      light.position.set(
        position.x + r.x * side + u.x * HEADLIGHT_HEIGHT + f.x * HEADLIGHT_FORWARD,
        position.y + r.y * side + u.y * HEADLIGHT_HEIGHT + f.y * HEADLIGHT_FORWARD,
        position.z + r.z * side + u.z * HEADLIGHT_HEIGHT + f.z * HEADLIGHT_FORWARD,
      );
      light.direction.set(f.x, f.y - 0.06, f.z);
    };

    place(HEADLIGHT_OFFSET.left, this.hlL);
    place(HEADLIGHT_OFFSET.right, this.hlR);

    this.updateLampDistanceCulling(position.x, position.z);
  }

  private addLighting(scene: Scene): void {
    const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
    ambient.intensity = 0.42;
    ambient.diffuse = new Color3(0.28, 0.32, 0.44);
    ambient.groundColor = new Color3(0.14, 0.16, 0.22);

    const moonlight = new DirectionalLight('moonlight', new Vector3(0.5, -0.3, -0.3), scene);
    moonlight.intensity = 0.55;
    moonlight.diffuse = new Color3(0.65, 0.7, 0.9);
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

    // Each dash is one thin instance of a shared master box (0.15 wide, 1 deep
    // along +z). A single geometry + material renders every dash, so there is
    // one draw call per segment instead of one per dash.
    // NB: the master must stay visible for the thin instances to be processed
    // (scene._evaluateActiveMeshes gates on isVisible). Its own copy is never
    // drawn: hasThinInstances short-circuits to _renderWithThinInstances.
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

  /** Street lamps along the main drag, each with a point light. */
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
        { height: LAMP_HEIGHT, diameter: 0.18 },
        scene,
      );
      pole.position = new Vector3(x, LAMP_HEIGHT / 2, z);
      pole.material = poleMat;

      const bulb = MeshBuilder.CreateSphere(`lampBulb_${index}`, { diameter: 0.3 }, scene);
      bulb.position = new Vector3(x, LAMP_HEIGHT - 0.4, z);
      bulb.material = bulbMat;

      const light = new PointLight(
        `lampLight_${index}`,
        new Vector3(x, LAMP_HEIGHT - 1.2, z),
        scene,
      );
      light.intensity = LAMP_INTENSITY;
      light.range = LAMP_RANGE;
      light.diffuse = new Color3(1.0, 0.85, 0.6);
      // Off at birth; updateLampDistanceCulling enables the ones near the car.
      light.setEnabled(false);
      this.lampLights.push({ light, x, z, on: false });
    });
  }

  /**
   * Turns on only the street lamps within range of the vehicle, using
   * hysteresis (turn on under `_ON`, off beyond `_OFF`) so the cost of many
   * point lights is avoided while fragility is not. The lamp geometry itself
   * stays rendered so the strip reads as a road regardless of lighting pass.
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

  /** Conifer trees on both edges of every road segment via thin instances. */
  private addTrees(scene: Scene): void {
    const trunkMat = new StandardMaterial('treeTrunkMat', scene);
    trunkMat.diffuseColor = new Color3(0.12, 0.07, 0.04);
    trunkMat.specularColor = Color3.Black();
    trunkMat.ambientColor = new Color3(0.06, 0.035, 0.02);

    const foliageMat = new StandardMaterial('treeFoliageMat', scene);
    foliageMat.diffuseColor = new Color3(0.06, 0.13, 0.04);
    foliageMat.specularColor = Color3.Black();
    foliageMat.ambientColor = new Color3(0.04, 0.08, 0.03);

    // Master meshes: a single trunk and a single foliage cone. The hundreds of
    // trees become thin instances sharing this geometry + material, so the
    // whole forest costs a handful of draw calls instead of hundreds.
    const trunkMaster = MeshBuilder.CreateCylinder(
      'treeTrunkMaster',
      { height: 0.9, diameter: 0.25 },
      scene,
    );
    // NB: masters must remain visible — hasThinInstances short-circuits to
    // _renderWithThinInstances so their own copy is not drawn, but _evaluate
    // _ActiveMeshes gates on isVisible and would cull all instances otherwise.
    trunkMaster.material = trunkMat;

    // Unit foliage cone (height 1, bottom diameter 1); scaled per instance.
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

  /** Street lamps placed along generated road centerlines with distance culling. */
  private addProceduralStreetLamps(scene: Scene, segments: readonly ProceduralRoadSegment[]): void {
    const poleMat = new StandardMaterial('poleMat', scene);
    poleMat.diffuseColor = new Color3(0.2, 0.2, 0.2);
    poleMat.specularColor = new Color3(0.1, 0.1, 0.1);
    poleMat.ambientColor = new Color3(0.1, 0.1, 0.1);
    poleMat.freeze();

    const bulbMat = new StandardMaterial('lampBulbMat', scene);
    bulbMat.diffuseColor = new Color3(1.0, 0.95, 0.75);
    bulbMat.emissiveColor = new Color3(1.0, 0.9, 0.6);
    bulbMat.disableLighting = true;
    bulbMat.freeze();

    const positions: Array<[number, number]> = [];
    let sideToggle = 1;
    for (const segment of segments) {
      if (positions.length >= MAX_PROCEDURAL_LAMPS) break;
      const count = Math.max(1, Math.floor(segment.length / LAMP_SPACING));
      const offset = segment.width / 2 + LAMP_OFFSET;

      for (let i = 0; i < count && positions.length < MAX_PROCEDURAL_LAMPS; i++) {
        const t = (i + 0.5) / count;
        const pt = sampleBezier(segment.controlPoints, t);
        const tangent = computeTangent(segment.controlPoints, t);
        const right = computeRightNormalXZ(tangent);
        const x = pt.x + right.x * sideToggle * offset;
        const z = pt.z + right.z * sideToggle * offset;
        sideToggle = -sideToggle;
        if (isOnProceduralRoad(x, z, segments, 1.0)) continue;
        positions.push([x, z]);
      }
    }

    if (positions.length === 0) return;

    const poleMaster = MeshBuilder.CreateCylinder(
      'lampPoleMaster',
      { height: LAMP_HEIGHT, diameter: 0.18, tessellation: 6 },
      scene,
    );
    poleMaster.material = poleMat;
    poleMaster.isPickable = false;

    const bulbMaster = MeshBuilder.CreateSphere(
      'lampBulbMaster',
      { diameter: 0.3, segments: 4 },
      scene,
    );
    bulbMaster.material = bulbMat;
    bulbMaster.isPickable = false;

    const poleMatrices: Matrix[] = [];
    const bulbMatrices: Matrix[] = [];

    positions.forEach(([x, z], index) => {
      poleMatrices.push(buildComposeMatrix(new Vector3(x, LAMP_HEIGHT / 2, z), 0));
      bulbMatrices.push(buildComposeMatrix(new Vector3(x, LAMP_HEIGHT - 0.4, z), 0));

      const light = new PointLight(
        `lampLight_${index}`,
        new Vector3(x, LAMP_HEIGHT - 1.2, z),
        scene,
      );
      light.intensity = LAMP_INTENSITY;
      light.range = LAMP_RANGE;
      light.diffuse = new Color3(1.0, 0.85, 0.6);
      light.setEnabled(false);
      this.lampLights.push({ light, x, z, on: false });
    });

    poleMaster.thinInstanceAdd(poleMatrices);
    bulbMaster.thinInstanceAdd(bulbMatrices);
    poleMaster.freezeWorldMatrix();
    bulbMaster.freezeWorldMatrix();
  }

  /** Conifer trees placed deterministically along procedural road edges via thin instances. */
  private addProceduralTrees(
    scene: Scene,
    segments: readonly ProceduralRoadSegment[],
    seed: number,
  ): void {
    const trunkMat = new StandardMaterial('treeTrunkMat', scene);
    trunkMat.diffuseColor = new Color3(0.12, 0.07, 0.04);
    trunkMat.specularColor = Color3.Black();
    trunkMat.ambientColor = new Color3(0.06, 0.035, 0.02);
    trunkMat.freeze();

    const foliageMat = new StandardMaterial('treeFoliageMat', scene);
    foliageMat.diffuseColor = new Color3(0.06, 0.13, 0.04);
    foliageMat.specularColor = Color3.Black();
    foliageMat.ambientColor = new Color3(0.04, 0.08, 0.03);
    foliageMat.freeze();

    const trunkMaster = MeshBuilder.CreateCylinder(
      'treeTrunkMaster',
      { height: 0.9, diameter: 0.25, tessellation: 5 },
      scene,
    );
    trunkMaster.material = trunkMat;
    trunkMaster.isPickable = false;

    const foliageMaster = MeshBuilder.CreateCylinder(
      'treeFoliageMaster',
      { height: 1, diameterBottom: 1, diameterTop: 0, tessellation: 5 },
      scene,
    );
    foliageMaster.material = foliageMat;
    foliageMaster.isPickable = false;

    const rand = seededRandom(seed ^ 0x5eed);
    const margin = 1.2;
    const trunkMatrices: Matrix[] = [];
    const foliageMatrices: Matrix[] = [];

    for (const segment of segments) {
      if (trunkMatrices.length >= MAX_PROCEDURAL_TREES) break;
      const halfWidth = segment.width / 2;
      const count = Math.floor(segment.length / TREE_SPACING);

      for (let i = 0; i < count && trunkMatrices.length < MAX_PROCEDURAL_TREES; i++) {
        const t = Math.min(Math.max((i + rand()) / Math.max(count, 1), 0), 1);
        const pt = sampleBezier(segment.controlPoints, t);
        const tangent = computeTangent(segment.controlPoints, t);
        const right = computeRightNormalXZ(tangent);

        const side = i % 2 === 0 ? -1 : 1;
        const cross = side * (halfWidth + TREE_OFFSET + rand() * 3.5);
        const x = pt.x + right.x * cross;
        const z = pt.z + right.z * cross;
        if (isOnProceduralRoad(x, z, segments, margin)) continue;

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
      trunkMaster.freezeWorldMatrix();
    }
    if (foliageMatrices.length > 0) {
      foliageMaster.thinInstanceAdd(foliageMatrices);
      foliageMaster.freezeWorldMatrix();
    }
  }

  dispose(): void {
    this.scene.dispose();
  }
}

/**
 * True when (x, z) sits on any road segment (plus a small margin), so trees
 * never block a drivable surface or spawn in the middle of an intersection.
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
    new Vector3(0, -0.06, 1),
    Math.PI / 6,
    0.01,
    scene,
  );
  light.intensity = 2.2;
  light.range = 70;
  light.diffuse = new Color3(1.0, 0.92, 0.62);
  light.specular = new Color3(0.6, 0.5, 0.3);
  return light;
}
