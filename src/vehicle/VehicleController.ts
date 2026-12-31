import RAPIER from '@dimforge/rapier3d-compat';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import { PhysicsRenderSynchronizer } from '@/rendering/sync/PhysicsRenderSynchronizer';
import type { VehicleConfig } from '@/config/vehicleConfig';
import { defaultVehicleConfig, validateVehicleConfig } from '@/config/vehicleConfig';
import type { VehicleInputState } from '@/input/VehicleInputState';
import type { Quat, Vec3 } from './VehicleMath';
import {
  computeLocalVectors,
  transformLocalToWorld,
  pointVelocity,
  addVec,
  scaleVec,
  dot,
  clamp,
} from './VehicleMath';
import { castWheelRay } from './WheelRaycastSystem';
import type { WheelRaycastOutput, RaycastFn } from './WheelRaycastSystem';
import { CollisionGroups, interactionGroups } from '@/physics/collision/CollisionGroups';
import { computeSuspensionForce } from './SuspensionSystem';
import { computeSteerAngle, computeAckermannWheelAngle } from './SteeringSystem';
import { computeTireForces } from './TireForceSystem';
import type { WheelStateData } from './WheelState';
import { zeroWheelState } from './WheelState';
import type { ChassisStateData } from './ChassisState';
import { zeroChassisState, isUpsideDown } from './ChassisState';
import type { VehicleMotionState } from './VehicleMotionState';
import { zeroVehicleMotionState } from './VehicleMotionState';

const _v3 = new Vector3();
const _q = new Quaternion();
const UP: Vec3 = { x: 0, y: 1, z: 0 };
const DIRECTION_NEUTRAL_SPEED = 0.1;
/** Fraction of maxForwardSpeed above which drive torque smoothly tapers to 0. */
const TORQUE_TAPER_START_RATIO = 0.75;
/** Multiplier applied to yaw stabilization while the handbrake is held. */
const HANDBRAKE_YAW_ASSIST_SCALE = 0.25;

/**
 * Smooth high-speed torque taper: full drive force up to 75% of max speed,
 * then a smooth quadratic roll-off to 0 at `maxForwardSpeed` so the vehicle
 * never hits an abrupt wall when topping out.
 */
export function computeEngineDriveFactor(forwardSpeed: number, maxForwardSpeed: number): number {
  if (!Number.isFinite(maxForwardSpeed) || maxForwardSpeed <= 0) return 0;
  if (forwardSpeed >= maxForwardSpeed) return 0;
  const taperStart = maxForwardSpeed * TORQUE_TAPER_START_RATIO;
  if (forwardSpeed <= taperStart) return 1;
  const t = clamp((forwardSpeed - taperStart) / (maxForwardSpeed - taperStart), 0, 1);
  const remaining = 1 - t;
  return remaining * remaining;
}

/**
 * Raycast-based 4-wheel vehicle controller.
 *
 * Each fixed step (`step`) the controller:
 *   1. Casts one ray per wheel down the suspension axis.
 *   2. Computes per-wheel suspension spring/damping force and load.
 *   3. Computes steering (speed-reduced) and per-wheel tyre forces
 *      (longitudinal drive/brake + lateral grip, with a friction budget).
 *   4. Applies all forces to the rigid body at the contact points.
 *
 * The chassis rigid body, collider and visual mesh are owned here, so the
 * controller is a drop-in replacement for `ChassisController`.
 */
export class VehicleController implements IDisposable {
  private readonly body: RAPIER.RigidBody;
  private readonly mesh: Mesh | null;
  private readonly visualRoot: TransformNode | null;
  private readonly visualTransform: {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number; w: number };
  };
  private readonly sync: PhysicsRenderSynchronizer | null;
  private readonly config: VehicleConfig;
  private readonly world: RAPIER.World;
  private readonly wheelStates: WheelStateData[];
  private readonly rayFn: RaycastFn;
  private readonly sleepEnabled: boolean;
  private state: ChassisStateData;
  private motionState: VehicleMotionState;
  /** Accumulated time the brake has been held in the reverse transition zone. */
  private brakeHoldTime = 0;

  constructor(
    world: RAPIER.World,
    scene: Scene | undefined,
    config: VehicleConfig = defaultVehicleConfig,
    options: { readonly sleepEnabled?: boolean; readonly ccdEnabled?: boolean } = {},
  ) {
    validateVehicleConfig(config);
    this.world = world;
    this.sleepEnabled = options.sleepEnabled ?? true;
    this.config = config;
    this.state = zeroChassisState();
    this.motionState = zeroVehicleMotionState();
    this.wheelStates = config.wheels.map(() => zeroWheelState());

    const b = config.body;
    const hw = b.width / 2;
    const hh = b.height / 2;
    const hl = b.length / 2;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(b.spawnPosition.x, b.spawnPosition.y, b.spawnPosition.z)
      .setRotation(b.spawnRotation)
      // CCD (continuous collision detection) keeps the chassis from tunneling
      // through the ground at high speed. Predictive soft-CCD is not used —
      // it only helps thin objects and costs broadphase time.
      .setCcdEnabled(options.ccdEnabled ?? true)
      // Sleep is enabled from the physics config. When awake at rest the car
      // would freeze mid-drive, so step() re-arms the body on any input.
      .setCanSleep(this.sleepEnabled);
    this.body = world.createRigidBody(bodyDesc);
    this.body.setLinearDamping(b.linearDamping);
    this.body.setAngularDamping(b.angularDamping);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(hw, hh, hl);
    colliderDesc.setFriction(b.friction);
    colliderDesc.setRestitution(b.restitution);
    colliderDesc.setCollisionGroups(
      interactionGroups(CollisionGroups.VEHICLE, CollisionGroups.WORLD),
    );
    const principalAngularInertia = {
      x: (b.massKg * (b.height * b.height + b.length * b.length)) / 12,
      y: (b.massKg * (b.width * b.width + b.length * b.length)) / 12,
      z: (b.massKg * (b.width * b.width + b.height * b.height)) / 12,
    };
    colliderDesc.setMassProperties(b.massKg, b.centerOfMassOffset, principalAngularInertia, {
      x: 0,
      y: 0,
      z: 0,
      w: 1,
    });
    world.createCollider(colliderDesc, this.body);

    if (scene) {
      const visualRoot = new TransformNode('vehicleVisualRoot', scene);
      const visualRotation = new Quaternion();
      visualRoot.rotationQuaternion = visualRotation;
      this.mesh = MeshBuilder.CreateBox(
        'chassis',
        { width: b.width, height: b.height, depth: b.length },
        scene,
      );
      const mat = new StandardMaterial('chassisMat', scene);
      mat.diffuseColor = new Color3(0.24, 0.1, 0.1);
      mat.specularColor = new Color3(0.32, 0.3, 0.32);
      mat.specularPower = 36;
      mat.emissiveColor = new Color3(0.022, 0.01, 0.012);
      this.mesh.material = mat;
      this.mesh.parent = visualRoot;
      this.mesh.position.setAll(0);
      this.mesh.rotationQuaternion = new Quaternion();

      // Late-1980s boxy hatchback upper greenhouse + glass + bumpers + lights
      // (parented to `this.mesh` so VehicleCabinVisual toggles the entire exterior at once)
      const trimMat = new StandardMaterial('chassisTrimMat', scene);
      trimMat.diffuseColor = new Color3(0.05, 0.055, 0.065);
      trimMat.specularColor = new Color3(0.12, 0.13, 0.15);

      const glassMat = new StandardMaterial('chassisGlassMat', scene);
      glassMat.diffuseColor = new Color3(0.05, 0.08, 0.12);
      glassMat.specularColor = new Color3(0.55, 0.65, 0.8);
      glassMat.specularPower = 64;
      glassMat.emissiveColor = new Color3(0.02, 0.032, 0.05);

      const headlightMat = new StandardMaterial('chassisHeadlightMat', scene);
      headlightMat.diffuseColor = Color3.Black();
      headlightMat.specularColor = Color3.Black();
      headlightMat.emissiveColor = new Color3(1.0, 0.94, 0.78);
      headlightMat.disableLighting = true;

      const taillightMat = new StandardMaterial('chassisTaillightMat', scene);
      taillightMat.diffuseColor = Color3.Black();
      taillightMat.specularColor = Color3.Black();
      taillightMat.emissiveColor = new Color3(1.0, 0.12, 0.08);
      taillightMat.disableLighting = true;

      const halfW = b.width * 0.5;
      const halfH = b.height * 0.5;
      const halfL = b.length * 0.5;

      const greenhouse = MeshBuilder.CreateBox(
        'chassis_greenhouse',
        { width: halfW * 1.68, height: 0.62, depth: halfL * 1.08 },
        scene,
      );
      greenhouse.parent = this.mesh;
      greenhouse.position.set(0, halfH + 0.28, -0.22);
      greenhouse.material = mat;
      greenhouse.isPickable = false;

      const windshieldExt = MeshBuilder.CreateBox(
        'chassis_windshieldExt',
        { width: halfW * 1.56, height: 0.48, depth: 0.04 },
        scene,
      );
      windshieldExt.parent = this.mesh;
      windshieldExt.position.set(0, halfH + 0.27, halfL * 0.54 - 0.16);
      windshieldExt.rotation.x = -0.34;
      windshieldExt.material = glassMat;
      windshieldExt.isPickable = false;

      const rearGlass = MeshBuilder.CreateBox(
        'chassis_rearGlass',
        { width: halfW * 1.54, height: 0.46, depth: 0.04 },
        scene,
      );
      rearGlass.parent = this.mesh;
      rearGlass.position.set(0, halfH + 0.27, -halfL * 0.54 - 0.24);
      rearGlass.rotation.x = 0.28;
      rearGlass.material = glassMat;
      rearGlass.isPickable = false;

      for (const side of [-1, 1]) {
        const sideGlass = MeshBuilder.CreateBox(
          `chassis_sideGlass_${side < 0 ? 'L' : 'R'}`,
          { width: 0.03, height: 0.42, depth: halfL * 0.94 },
          scene,
        );
        sideGlass.parent = this.mesh;
        sideGlass.position.set(side * (halfW * 0.84 + 0.005), halfH + 0.29, -0.22);
        sideGlass.material = glassMat;
        sideGlass.isPickable = false;
      }

      const frontGrille = MeshBuilder.CreateBox(
        'chassis_grille',
        { width: halfW * 1.12, height: 0.24, depth: 0.04 },
        scene,
      );
      frontGrille.parent = this.mesh;
      frontGrille.position.set(0, 0.04, halfL + 0.015);
      frontGrille.material = trimMat;
      frontGrille.isPickable = false;

      for (const zSign of [-1, 1]) {
        const bumper = MeshBuilder.CreateBox(
          `chassis_bumper_${zSign > 0 ? 'F' : 'R'}`,
          { width: halfW * 2.04, height: 0.16, depth: 0.12 },
          scene,
        );
        bumper.parent = this.mesh;
        bumper.position.set(0, -halfH + 0.08, zSign * (halfL + 0.03));
        bumper.material = trimMat;
        bumper.isPickable = false;
      }

      for (const side of [-1, 1]) {
        const hl = MeshBuilder.CreateBox(
          `chassis_headlight_${side < 0 ? 'L' : 'R'}`,
          { width: 0.34, height: 0.2, depth: 0.04 },
          scene,
        );
        hl.parent = this.mesh;
        hl.position.set(side * (halfW - 0.24), 0.06, halfL + 0.018);
        hl.material = headlightMat;
        hl.isPickable = false;

        const tl = MeshBuilder.CreateBox(
          `chassis_taillight_${side < 0 ? 'L' : 'R'}`,
          { width: 0.34, height: 0.16, depth: 0.04 },
          scene,
        );
        tl.parent = this.mesh;
        tl.position.set(side * (halfW - 0.26), 0.08, -halfL - 0.018);
        tl.material = taillightMat;
        tl.isPickable = false;
      }

      // Subtle wet-asphalt crimson taillight reflection pool behind rear bumper
      const tailGlowMat = new StandardMaterial('chassisTailGlowMat', scene);
      tailGlowMat.diffuseColor = Color3.Black();
      tailGlowMat.specularColor = Color3.Black();
      tailGlowMat.emissiveColor = new Color3(0.85, 0.1, 0.06);
      tailGlowMat.alpha = 0.16;
      tailGlowMat.disableLighting = true;
      const tailGlow = MeshBuilder.CreateGround(
        'chassis_tailGlow',
        { width: 1.9, height: 2.8 },
        scene,
      );
      tailGlow.parent = this.mesh;
      tailGlow.position.set(0, -halfH - 0.32, -halfL - 1.55);
      tailGlow.material = tailGlowMat;
      tailGlow.isPickable = false;

      this.visualRoot = visualRoot;
      this.visualTransform = { position: visualRoot.position, rotation: visualRotation };
      this.sync = new PhysicsRenderSynchronizer(visualRoot);
      this.sync.reset(b.spawnPosition, b.spawnRotation);
    } else {
      this.mesh = null;
      this.visualRoot = null;
      this.visualTransform = {
        position: { ...b.spawnPosition },
        rotation: { ...b.spawnRotation },
      };
      this.sync = null;
    }

    // Reusable ray buffers: wheel rays are cast 4x per fixed step, up to
    // maxSubSteps times per frame, so per-ray allocation adds real garbage
    // pressure. These are mutated in place and safe because
    // castRayAndGetNormal returns synchronously.
    const rayOrigin = new RAPIER.Vector3(0, 0, 0);
    const rayDirection = new RAPIER.Vector3(0, 0, 0);
    const ray = new RAPIER.Ray(rayOrigin, rayDirection);

    this.rayFn = (origin, direction, maxToi): ReturnType<RaycastFn> => {
      rayOrigin.x = origin.x;
      rayOrigin.y = origin.y;
      rayOrigin.z = origin.z;
      rayDirection.x = direction.x;
      rayDirection.y = direction.y;
      rayDirection.z = direction.z;
      const hit = this.world.castRayAndGetNormal(
        ray,
        maxToi,
        true,
        undefined,
        // Only the world (ground + roads) is hit by suspension rays. The
        // query acts as a VEHICLE member whose filter is WORLD: a VEHICLE
        // chassis collider is not in the WORLD membership, so it is never hit
        // (filterExcludeRigidBody is belt-and-braces).
        interactionGroups(CollisionGroups.VEHICLE, CollisionGroups.WORLD),
        undefined,
        this.body,
      );
      if (!hit) return { hit: false, timeOfImpact: maxToi, normal: UP };
      const n = hit.normal;
      return {
        hit: true,
        timeOfImpact: hit.timeOfImpact,
        normal: { x: n.x, y: n.y, z: n.z },
      };
    };
  }

  getBody(): RAPIER.RigidBody {
    return this.body;
  }

  getMesh(): Mesh | null {
    return this.mesh;
  }

  getVisualRoot(): TransformNode | null {
    return this.visualRoot;
  }

  getVisualTransform(): { position: Vec3; rotation: Quat } {
    return this.visualTransform;
  }

  getState(): ChassisStateData {
    return this.state;
  }

  getMotionState(): VehicleMotionState {
    return this.motionState;
  }

  getWheelStates(): readonly WheelStateData[] {
    return this.wheelStates;
  }

  /**
   * Runs one vehicle physics step. Called once per fixed tick, before the
   * world steps, so the forces are integrated by the engine.
   *
   * Forces are explicitly reset before applying new ones because this
   * rapier build persists applied forces across steps.
   *
   * @param dt fixed simulation timestep, used for time-based control transitions.
   */
  step(input: VehicleInputState, dt: number): void {
    // A sleeping chassis would ignore suspension forces and freeze mid-drive.
    // Wake it as soon as the player gives any input so it always responds.
    if (
      this.sleepEnabled &&
      (input.throttle !== 0 || input.brake !== 0 || input.steering !== 0 || input.handbrake)
    ) {
      this.body.wakeUp();
    }
    this.body.resetForces(true);
    this.body.resetTorques(true);

    const t = this.body.translation();
    const r = this.body.rotation();
    const lv = this.body.linvel();
    const av = this.body.angvel();
    const com = this.body.worldCom();

    const position: Vec3 = { x: t.x, y: t.y, z: t.z };
    const rotation = { x: r.x, y: r.y, z: r.z, w: r.w };
    const linvel: Vec3 = { x: lv.x, y: lv.y, z: lv.z };
    const angvel: Vec3 = { x: av.x, y: av.y, z: av.z };

    const basis = computeLocalVectors(rotation);
    const forward = basis.forward;
    const right = basis.right;
    const up = basis.up;
    const down = { x: -up.x, y: -up.y, z: -up.z };

    const forwardSpeed = dot(linvel, forward);
    const lateralSpeed = dot(linvel, right);
    const cfg = this.config;
    const wheels = cfg.wheels;

    const nDriven = wheels.reduce((n, w) => n + (w.driven ? 1 : 0), 0);
    const nHandbrake = wheels.reduce((n, w) => n + (w.handbrake ? 1 : 0), 0);
    const nFront = wheels.reduce((n, w) => n + (w.anchor.z > 0 ? 1 : 0), 0);
    const nRear = wheels.length - nFront;
    const zMax = Math.max(...wheels.map((w) => w.anchor.z));
    const zMin = Math.min(...wheels.map((w) => w.anchor.z));
    const wheelbase = Math.max(zMax - zMin, 0.01);
    const xMax = Math.max(...wheels.map((w) => w.anchor.x));
    const xMin = Math.min(...wheels.map((w) => w.anchor.x));
    const trackWidth = Math.max(xMax - xMin, 0.01);

    const driveFactor =
      input.throttle > 0 ? computeEngineDriveFactor(forwardSpeed, cfg.maxForwardSpeed) : 0;
    const throttle =
      driveFactor > 0 ? (cfg.engineForce * input.throttle * driveFactor) / Math.max(nDriven, 1) : 0;

    // Brake / reverse transition. While moving forward faster than
    // `reverseEngageSpeed` the service brake is applied. Below that speed
    // we enter a transition zone: the car stops being braked but does not
    // reverse until the brake has been held at rest for
    // `reverseEngageDelay` seconds, so a quick S tap never flips the car
    // into reverse mid-braking.
    const brakingForward = input.brake > 0 && forwardSpeed > cfg.reverseEngageSpeed;
    const inTransition =
      input.brake > 0 &&
      forwardSpeed <= cfg.reverseEngageSpeed &&
      forwardSpeed > -cfg.maxReverseSpeed;
    this.brakeHoldTime = inTransition ? this.brakeHoldTime + dt : 0;
    const reversing = inTransition && this.brakeHoldTime >= cfg.reverseEngageDelay;
    const reverse = reversing ? (-cfg.reverseForce * input.brake) / Math.max(nDriven, 1) : 0;
    const handbrakeLock = cfg.handbrakeForce / Math.max(nHandbrake, 1);

    // Aero drag + optional downforce at the centre of mass.
    const speed = Math.hypot(linvel.x, linvel.y, linvel.z);
    const drag = scaleVec(linvel, -cfg.aerodynamicDragCoefficient * speed);
    this.body.addForce({ x: drag.x, y: drag.y, z: drag.z }, true);
    if (cfg.downforceCoefficient > 0) {
      const downforce = cfg.downforceCoefficient * speed * speed;
      this.body.addForce(
        { x: -up.x * downforce, y: -up.y * downforce, z: -up.z * downforce },
        true,
      );
    }

    // Soft yaw stabiliser (bicycle model): damps any yaw rate above the
    // kinematic rate the steering requests. Reduced while the handbrake is
    // held so intentional oversteer / drifting is not fought by the damper.
    const steerAngle = computeSteerAngle(
      input.steering,
      cfg.maxSteerAngle,
      cfg.highSpeedSteerAngle,
      forwardSpeed,
      cfg.steerReductionSpeed,
    );
    const yawAssistScale = input.handbrake ? HANDBRAKE_YAW_ASSIST_SCALE : 1;
    const yawRate = dot(angvel, up);
    const expectedYawRate = (forwardSpeed * Math.tan(steerAngle)) / wheelbase;
    const yawExcess = yawRate - expectedYawRate;
    const yawTorque = clamp(
      -cfg.yawDampingTorque * yawAssistScale * yawExcess,
      -cfg.maxYawAssistTorque * yawAssistScale,
      cfg.maxYawAssistTorque * yawAssistScale,
    );
    if (Math.abs(yawTorque) > 1e-6) {
      this.body.addTorque({ x: up.x * yawTorque, y: up.y * yawTorque, z: up.z * yawTorque }, true);
    }

    for (let i = 0; i < wheels.length; i++) {
      const wheel = wheels[i]!;
      const isFront = wheel.anchor.z > 0;

      const anchorLocal = transformLocalToWorld(wheel.anchor, rotation);
      const anchorWorld = addVec(anchorLocal, position);

      const wheelSteerAngle = wheel.steered
        ? computeAckermannWheelAngle(steerAngle, wheel.anchor.x, wheelbase, trackWidth)
        : 0;

      const ray: WheelRaycastOutput = castWheelRay(
        {
          anchorWorld,
          down,
          restLength: wheel.suspensionRestLength,
          travel: wheel.suspensionTravel,
          radius: wheel.radius,
        },
        this.rayFn,
      );

      const normal = ray.contact && dot(ray.normal, UP) < 0 ? scaleVec(ray.normal, -1) : ray.normal;

      // Steered wheels rotate their own forward/lateral axes around the
      // body up axis; this is what actually turns the vehicle.
      const steerCos = Math.cos(wheelSteerAngle);
      const steerSin = Math.sin(wheelSteerAngle);
      const wheelForward = {
        x: forward.x * steerCos + right.x * steerSin,
        y: forward.y * steerCos + right.y * steerSin,
        z: forward.z * steerCos + right.z * steerSin,
      };
      const wheelRight = {
        x: -forward.x * steerSin + right.x * steerCos,
        y: -forward.y * steerSin + right.y * steerCos,
        z: -forward.z * steerSin + right.z * steerCos,
      };

      const anchorOffset = {
        x: anchorWorld.x - com.x,
        y: anchorWorld.y - com.y,
        z: anchorWorld.z - com.z,
      };
      const anchorVel = pointVelocity(linvel, angvel, anchorOffset);
      const compressionVelocity = dot(anchorVel, down);
      const suspensionForce = Math.min(
        Math.max(
          computeSuspensionForce(
            {
              springStrength: wheel.springStrength,
              dampingCompression: wheel.dampingCompression,
              dampingRelaxation: wheel.dampingRelaxation,
            },
            ray.compression,
            compressionVelocity,
            wheel.suspensionTravel,
          ),
          0,
        ),
        cfg.maxSuspensionForce,
      );

      const contactOffset = {
        x: ray.contactPoint.x - com.x,
        y: ray.contactPoint.y - com.y,
        z: ray.contactPoint.z - com.z,
      };
      const contactVel = ray.contact ? pointVelocity(linvel, angvel, contactOffset) : anchorVel;
      const wheelForwardSpeed = dot(contactVel, wheelForward);
      const wheelLateralSpeed = dot(contactVel, wheelRight);

      let desiredLong = 0;
      if (wheel.driven) desiredLong += throttle + reverse;
      if (brakingForward) {
        // Brake bias: front axle gets `brakeBiasFront` of the total force,
        // the rear gets the rest, so braking pitches less and the tail
        // does not lift as much.
        const bias = isFront ? cfg.brakeBiasFront : 1 - cfg.brakeBiasFront;
        const axleCount = isFront ? nFront : nRear;
        desiredLong -= (cfg.brakeForce * input.brake * bias) / Math.max(axleCount, 1);
      }
      if (input.handbrake && wheel.handbrake && Math.abs(forwardSpeed) > 0.3) {
        desiredLong -= Math.sign(forwardSpeed) * handbrakeLock;
      }

      let lateralGrip = wheel.lateralGrip;
      if (input.handbrake && wheel.handbrake) {
        lateralGrip *= cfg.handbrakeGripMultiplier;
      }

      const tyre = computeTireForces(
        {
          longitudinalGrip: wheel.longitudinalGrip,
          lateralGrip,
          frictionMultiplier: wheel.frictionMultiplier,
          lateralStiffness: cfg.lateralStiffness,
        },
        {
          load: suspensionForce,
          longitudinalForce: desiredLong,
          forwardSpeed: wheelForwardSpeed,
          lateralVelocity: wheelLateralSpeed,
        },
      );

      // Rolling resistance only opposes actual rolling motion: it ramps in
      // over the first m/s and vanishes at rest, otherwise the car creeps
      // backward while stationary.
      const rollScale = clamp(wheelForwardSpeed / 1, -1, 1);
      const rolling = scaleVec(
        wheelForward,
        -wheel.rollingResistance * suspensionForce * rollScale,
      );
      const wheelForce = {
        x:
          normal.x * suspensionForce +
          wheelForward.x * tyre.longitudinal +
          wheelRight.x * tyre.lateral +
          rolling.x,
        y:
          normal.y * suspensionForce +
          wheelForward.y * tyre.longitudinal +
          wheelRight.y * tyre.lateral +
          rolling.y,
        z:
          normal.z * suspensionForce +
          wheelForward.z * tyre.longitudinal +
          wheelRight.z * tyre.lateral +
          rolling.z,
      };

      if (ray.contact && suspensionForce > 0) {
        this.body.addForceAtPoint(wheelForce, ray.contactPoint, true);
      }

      // ── Telemetry ──
      this.wheelStates[i] = {
        worldAnchor: anchorWorld,
        worldContact: ray.contactPoint,
        worldNormal: normal,
        compression: ray.compression,
        load: suspensionForce,
        contact: ray.contact,
        steerAngle: wheelSteerAngle,
        longitudinalSlip: tyre.longitudinalSlip,
        longitudinalForce: tyre.longitudinal,
        lateralForce: tyre.lateral,
        forwardSpeed: wheelForwardSpeed,
        lateralSpeed: wheelLateralSpeed,
      };
    }

    // Soft angular-velocity cap: prevents violent flips and spins while
    // leaving normal driving rotation untouched.
    const angSpeed = Math.hypot(angvel.x, angvel.y, angvel.z);
    if (angSpeed > cfg.maxAngularSpeed) {
      const scale = cfg.maxAngularSpeed / angSpeed;
      this.body.setAngvel({ x: angvel.x * scale, y: angvel.y * scale, z: angvel.z * scale }, true);
    }

    const groundedWheelCount = this.wheelStates.reduce(
      (count, wheel) => count + (wheel.contact ? 1 : 0),
      0,
    );
    const averageSuspensionCompression =
      this.wheelStates.reduce((sum, wheel) => sum + wheel.compression, 0) /
      Math.max(this.wheelStates.length, 1);
    const longitudinalAcceleration =
      Number.isFinite(dt) && dt > 0 ? (forwardSpeed - this.motionState.forwardSpeed) / dt : 0;
    const direction =
      forwardSpeed > DIRECTION_NEUTRAL_SPEED
        ? 'forward'
        : forwardSpeed < -DIRECTION_NEUTRAL_SPEED
          ? 'reverse'
          : 'neutral';

    this.motionState = {
      speedMetersPerSecond: speed,
      speedKilometersPerHour: speed * 3.6,
      forwardSpeed,
      lateralSpeed,
      longitudinalAcceleration: Number.isFinite(longitudinalAcceleration)
        ? longitudinalAcceleration
        : 0,
      steeringAngle: steerAngle,
      averageSuspensionCompression,
      groundedWheelCount,
      handbrake: input.handbrake,
      direction,
    };
  }

  captureAfterStep(): void {
    this.sync?.capturePrevious();

    const t = this.body.translation();
    const r = this.body.rotation();
    _v3.set(t.x, t.y, t.z);
    _q.set(r.x, r.y, r.z, r.w);
    this.sync?.captureCurrent(_v3, _q);

    const lv = this.body.linvel();
    const av = this.body.angvel();
    const b = this.config.body;
    const grounded = this.wheelStates.some((w) => w.contact);

    const upsideDown = isUpsideDown({ x: r.x, y: r.y, z: r.z, w: r.w }, b.upsideDownThreshold);

    this.state = {
      position: { x: t.x, y: t.y, z: t.z },
      rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
      grounded,
      upsideDown,
      sleeping: this.body.isSleeping(),
    };

    if (!this.visualRoot) {
      this.visualTransform.position.x = t.x;
      this.visualTransform.position.y = t.y;
      this.visualTransform.position.z = t.z;
      this.visualTransform.rotation.x = r.x;
      this.visualTransform.rotation.y = r.y;
      this.visualTransform.rotation.z = r.z;
      this.visualTransform.rotation.w = r.w;
    }
  }

  applyInterpolation(alpha: number): void {
    this.sync?.applyInterpolation(alpha);
  }

  reset(): void {
    const sp = this.config.body.spawnPosition;
    const sr = this.config.body.spawnRotation;
    this.body.setTranslation({ x: sp.x, y: sp.y, z: sp.z }, true);
    this.body.setRotation(sr, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.wakeUp();
    this.sync?.reset(sp, sr);
    if (!this.visualRoot) {
      this.visualTransform.position.x = sp.x;
      this.visualTransform.position.y = sp.y;
      this.visualTransform.position.z = sp.z;
      this.visualTransform.rotation.x = sr.x;
      this.visualTransform.rotation.y = sr.y;
      this.visualTransform.rotation.z = sr.z;
      this.visualTransform.rotation.w = sr.w;
    }
    this.brakeHoldTime = 0;
    this.motionState = zeroVehicleMotionState();
    for (let i = 0; i < this.wheelStates.length; i++) {
      this.wheelStates[i] = zeroWheelState();
    }
  }

  dispose(): void {
    this.sync?.dispose();
    this.mesh?.dispose(false, true);
    this.visualRoot?.dispose();
    this.world.removeRigidBody(this.body);
  }
}
