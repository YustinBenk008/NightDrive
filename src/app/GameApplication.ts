import RAPIER from '@dimforge/rapier3d-compat';
import type { EngineRuntime } from '@/rendering/engine/EngineType';
import { createEngine } from '@/rendering/engine/EngineFactory';
import { NightScene } from '@/rendering/scene/NightScene';
import { DisposableStore } from '@/rendering/lifecycle/DisposableStore';
import { DebugPanel } from '@/debug/DebugPanel';
import { LoadingScreen } from '@/ui/LoadingScreen';
import { ErrorScreen } from '@/ui/ErrorScreen';
import { defaultGraphicsConfig } from '@/config/graphicsConfig';
import { defaultPhysicsConfig } from '@/config/physicsConfig';
import { PhysicsWorld } from '@/physics/PhysicsWorld';
import { PhysicsStepController } from '@/physics/PhysicsStepController';
import { PhysicsDebugRenderer } from '@/physics/PhysicsDebugRenderer';
import { VehicleController } from '@/vehicle/VehicleController';
import { defaultVehicleConfig } from '@/config/vehicleConfig';
import { InputManager } from '@/input/InputManager';
import { WheelDebugRenderer } from '@/debug/WheelDebugRenderer';
import { computeLocalVectors, clamp } from '@/vehicle/VehicleMath';
import {
  createBabylonRapierRoadStreamer,
  createRoadMeshBuilder,
  createRoadPhysicsMaker,
  defaultProceduralRoadConfig,
  defaultStreamingConfig,
  generateRoadNetwork,
} from '@/road';
import type { RoadNetwork, RoadPhysicsMaker, RoadStreamingManager } from '@/road';
import { createVehiclePresentation } from './VehiclePresentation';
import type { VehiclePresentation } from './VehiclePresentation';
import { defaultCameraConfig } from '@/config/cameraConfig';
import { defaultCabinConfig } from '@/config/cabinConfig';
import type { GraphicsConfig } from '@/config/graphicsConfig';
import type { ApplicationState } from './ApplicationState';
import { canTransition } from './ApplicationState';
import { AudioManager } from '@/audio/AudioManager';
import type { AudioFrameTelemetry } from '@/audio/AudioManager';
import { defaultAudioConfig } from '@/config/audioConfig';
import { defaultGameplayConfig } from '@/config/gameplayConfig';
import { DeliveryBeaconVisual, GameplayController } from '@/gameplay';
import { SaveSystem } from '@/persistence/SaveSystem';
import { GameplayHudView } from '@/ui/gameplay/GameplayHudView';
import { GameOverScreen } from '@/ui/gameplay/GameOverScreen';

const GROUND_SIZE = 600;
const GROUND_RECENTER_DISTANCE = 50;

export interface GameAppOptions {
  readonly canvas: HTMLCanvasElement;
  readonly loadingEl: HTMLElement;
  readonly errorEl: HTMLElement;
  readonly graphicsConfig?: Partial<GraphicsConfig>;
  readonly audioContainers: {
    readonly hud: HTMLElement;
    readonly unlock: HTMLElement;
    readonly subtitles: HTMLElement;
    readonly settings: HTMLElement;
    readonly audioDebug: HTMLElement;
  };
  readonly gameplayContainers?: {
    readonly hud: HTMLElement;
    readonly gameOver: HTMLElement;
  };
}

export class GameApplication {
  private readonly options: GameAppOptions;
  private readonly graphicsConfig: GraphicsConfig;
  private readonly disposables = new DisposableStore();
  private readonly loadingScreen: LoadingScreen;
  private readonly errorScreen: ErrorScreen;

  private engineRuntime: EngineRuntime | null = null;
  private nightScene: NightScene | null = null;
  private debugPanel: DebugPanel | null = null;

  private physicsWorld: PhysicsWorld | null = null;
  private stepController!: PhysicsStepController;
  private roadNetwork: RoadNetwork | null = null;
  private roadPhysicsMaker: RoadPhysicsMaker | null = null;
  private groundBody: RAPIER.RigidBody | null = null;
  private groundCenterX = 0;
  private groundCenterZ = 0;
  private roadStreamer: RoadStreamingManager | null = null;
  private vehicle: VehicleController | null = null;
  private inputManager: InputManager | null = null;
  private presentation: VehiclePresentation | null = null;
  private wheelDebug: WheelDebugRenderer | null = null;
  private physDebug: PhysicsDebugRenderer | null = null;
  private audio: AudioManager | null = null;
  private saveSystem: SaveSystem | null = null;
  private gameplay: GameplayController | null = null;
  private deliveryBeacon: DeliveryBeaconVisual | null = null;
  private gameplayHud: GameplayHudView | null = null;
  private gameOverScreen: GameOverScreen | null = null;

  private lastFrameTime = 0;
  private lastFpsTime = 0;
  private currentFps = 0;
  private currentFrameTime = 0;
  private frameCount = 0;
  private currentState: ApplicationState = 'booting';
  private lastPhysResult: import('@/physics/PhysicsStepController').PhysicsStepResult | null = null;
  private lastInput: import('@/input/VehicleInputState').VehicleInputState | null = null;
  private disposed = false;

  constructor(options: GameAppOptions) {
    this.options = options;
    this.graphicsConfig = { ...defaultGraphicsConfig, ...options.graphicsConfig };
    this.loadingScreen = new LoadingScreen(options.loadingEl);
    this.errorScreen = new ErrorScreen(options.errorEl);
  }

  async initialize(): Promise<void> {
    this.transitionTo('loading');
    this.loadingScreen.show();

    try {
      const runtime = await createEngine({
        canvas: this.options.canvas,
        config: this.graphicsConfig,
      });
      this.engineRuntime = runtime;
      this.loadingScreen.setEngineLabel(runtime.type === 'webgpu' ? 'WebGPU' : 'WebGL');
    } catch (err: unknown) {
      this.fail(`Engine: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    this.loadingScreen.setStatus('Initializing physics...');
    try {
      await RAPIER.init();
      const pCfg = defaultPhysicsConfig;
      this.physicsWorld = PhysicsWorld.create(RAPIER, pCfg);
      this.stepController = new PhysicsStepController(
        pCfg.fixedTimestep,
        pCfg.maxSubSteps,
        pCfg.maxAccumulatedTime,
      );

      this.roadNetwork = generateRoadNetwork(defaultProceduralRoadConfig);
      this.roadPhysicsMaker = createRoadPhysicsMaker(RAPIER);
      this.groundBody = this.roadPhysicsMaker.createGroundCollider(
        this.physicsWorld.getRaw(),
        GROUND_SIZE,
      );
      this.groundCenterX = 0;
      this.groundCenterZ = 0;
    } catch (err: unknown) {
      this.fail(`Physics: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    this.loadingScreen.setStatus('Creating scene...');
    try {
      this.nightScene = NightScene.create(
        this.engineRuntime!.engine,
        this.graphicsConfig,
        { groundSize: GROUND_SIZE },
        { network: this.roadNetwork!, streamed: true },
      );
      this.engineRuntime!.engine.resize();
    } catch (err: unknown) {
      this.fail(`Scene: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    this.loadingScreen.setStatus('Streaming roads...');
    const scene = this.nightScene!.get();
    const world = this.physicsWorld!.getRaw();
    const meshFactory = createRoadMeshBuilder(
      this.nightScene!.getRoadMaterial(),
      this.nightScene!.getDividerMaterial(),
    );
    this.roadStreamer = createBabylonRapierRoadStreamer({
      network: this.roadNetwork!,
      scene,
      world,
      meshFactory,
      physicsMaker: this.roadPhysicsMaker!,
      config: defaultStreamingConfig,
    });
    this.roadStreamer.preload(defaultVehicleConfig.body.spawnPosition);

    this.loadingScreen.setStatus('Creating vehicle...');
    this.vehicle = new VehicleController(world, scene, defaultVehicleConfig, {
      sleepEnabled: defaultPhysicsConfig.sleepEnabled,
      ccdEnabled: true,
    });

    this.inputManager = new InputManager(5, 3.5, 4, 4);

    this.loadingScreen.setStatus('Setting up camera and cabin...');
    this.presentation = createVehiclePresentation(
      scene,
      this.vehicle.getVisualRoot()!,
      this.vehicle,
      {
        vehicle: defaultVehicleConfig,
        cabin: defaultCabinConfig,
        camera: defaultCameraConfig,
      },
      this.options.canvas,
      undefined, // cameraControlsContainer — no DOM overlay in current setup
      import.meta.env.DEV,
    );

    if (this.graphicsConfig.debugPanelEnabled) {
      this.debugPanel = new DebugPanel();
      this.registerDebugToggle();
    }

    if (defaultPhysicsConfig.debugEnabled) {
      this.physDebug = new PhysicsDebugRenderer();
    }
    this.wheelDebug = new WheelDebugRenderer(scene);

    this.loadingScreen.setStatus('Initializing audio...');
    this.audio = new AudioManager({
      config: defaultAudioConfig,
      isDevelopment: import.meta.env.DEV,
      hudContainer: this.options.audioContainers.hud,
      audioUnlockContainer: this.options.audioContainers.unlock,
      subtitleContainer: this.options.audioContainers.subtitles,
      audioSettingsContainer: this.options.audioContainers.settings,
      audioDebugContainer: this.options.audioContainers.audioDebug,
    });
    try {
      await this.audio.initialize();
    } catch (err: unknown) {
      // Audio must never prevent the game from running; it degrades silently.
      console.warn(
        `[GameApplication] Audio disabled: ${err instanceof Error ? err.message : String(err)}`,
      );
      this.audio.dispose();
      this.audio = null;
    }

    this.loadingScreen.setStatus('Initializing gameplay...');
    this.saveSystem = new SaveSystem();
    this.gameplay = new GameplayController({
      network: this.roadNetwork!,
      spawnPosition: defaultVehicleConfig.body.spawnPosition,
      saveSystem: this.saveSystem,
      config: defaultGameplayConfig,
    });
    this.deliveryBeacon = new DeliveryBeaconVisual(scene);
    this.deliveryBeacon.setTarget(this.gameplay.getCurrentTarget()?.position ?? null);
    if (this.options.gameplayContainers) {
      this.gameplayHud = new GameplayHudView(this.options.gameplayContainers.hud);
      this.gameOverScreen = new GameOverScreen(this.options.gameplayContainers.gameOver, {
        onRestart: (): void => this.restartRun(),
      });
      const initialSnapshot = this.gameplay.getSnapshot();
      this.gameplayHud.update(initialSnapshot);
      this.gameOverScreen.update(initialSnapshot);
    }

    this.setupRenderLoop();
    this.setupResizeHandler();
    this.setupPhysicsInput();
    this.setupVisibilityHandler();

    this.loadingScreen.hide();
    this.transitionTo('running');
  }

  getState(): ApplicationState {
    return this.currentState;
  }

  getMetrics(): Record<string, string> {
    const scene = this.nightScene?.get();
    const st = this.vehicle?.getState();
    const motion = this.vehicle?.getMotionState();
    const wheels = this.vehicle?.getWheelStates();
    const pr = this.lastPhysResult;

    const metrics: Record<string, string> = {
      fps: String(Math.round(this.currentFps)),
      frameTime: `${this.currentFrameTime.toFixed(1)} ms`,
      engine: this.engineRuntime?.type ?? 'unknown',
      state: this.currentState,
      meshes: String(scene?.meshes.length ?? 0),
      materials: String(scene?.materials.length ?? 0),
    };

    if (st) {
      metrics['pos'] =
        `${st.position.x.toFixed(1)}, ${st.position.y.toFixed(1)}, ${st.position.z.toFixed(1)}`;
      metrics['speed'] = `${Math.hypot(st.linearVelocity.x, st.linearVelocity.z).toFixed(1)} m/s`;
      metrics['velY'] = `${st.linearVelocity.y.toFixed(1)} m/s`;
      metrics['accel'] = `${(motion?.longitudinalAcceleration ?? 0).toFixed(1)} m/s²`;
      metrics['grounded'] = st.grounded ? 'yes' : 'no';
      metrics['upsideDown'] = st.upsideDown ? 'YES' : 'no';

      // Approximate attitude from the rotation quaternion.
      const basis = computeLocalVectors(st.rotation);
      const pitch = Math.atan2(basis.forward.y, Math.hypot(basis.forward.x, basis.forward.z));
      const roll = Math.asin(clamp(basis.right.y, -1, 1));
      metrics['pitch'] = `${((pitch * 180) / Math.PI).toFixed(1)}°`;
      metrics['roll'] = `${((roll * 180) / Math.PI).toFixed(1)}°`;

      const angSpeed = Math.hypot(st.angularVelocity.x, st.angularVelocity.y, st.angularVelocity.z);
      metrics['angVel'] = `${angSpeed.toFixed(1)} rad/s`;

      if (this.lastInput) {
        metrics['handbrake'] = this.lastInput.handbrake ? 'ON' : 'off';
      }
    }
    if (wheels) {
      const contacts = wheels.filter((w) => w.contact).length;
      metrics['wheels'] = `${contacts}/${wheels.length} contact`;
      const steered = wheels.filter((w) => w.steerAngle !== 0);
      if (steered.length > 0) {
        const avg = steered.reduce((s, w) => s + w.steerAngle, 0) / steered.length;
        metrics['steer'] = `${((avg * 180) / Math.PI).toFixed(1)}°`;
      }

      // Front/rear split uses the wheel's LOCAL anchor sign (world z flips
      // with the car's position, so it cannot be used to classify axles).
      const frontIndices = new Set<number>();
      const rearIndices = new Set<number>();
      wheels.forEach((_, i) => {
        const localZ = defaultVehicleConfig.wheels[i]!.anchor.z;
        if (localZ > 0) frontIndices.add(i);
        else rearIndices.add(i);
      });
      const front = wheels.filter((_, i) => frontIndices.has(i));
      const rear = wheels.filter((_, i) => rearIndices.has(i));
      const avgCompression = (list: typeof wheels): number =>
        list.length === 0
          ? 0
          : list.reduce((s, w) => s + (w.contact ? w.compression : 0), 0) / list.length;
      const totalLoad = (list: typeof wheels): number => list.reduce((s, w) => s + w.load, 0);
      metrics['frontComp'] = `${(avgCompression(front) * 100).toFixed(0)}%`;
      metrics['rearComp'] = `${(avgCompression(rear) * 100).toFixed(0)}%`;
      metrics['frontLoad'] = `${Math.round(totalLoad(front))} N`;
      metrics['rearLoad'] = `${Math.round(totalLoad(rear))} N`;

      const driveF = wheels.reduce((s, w) => s + Math.max(w.longitudinalForce, 0), 0);
      const brakeF = wheels.reduce((s, w) => s + Math.max(-w.longitudinalForce, 0), 0);
      const latF = wheels.reduce((s, w) => s + Math.abs(w.lateralForce), 0);
      metrics['driveF'] = `${Math.round(driveF)} N`;
      metrics['brakeF'] = `${Math.round(brakeF)} N`;
      metrics['latF'] = `${Math.round(latF)} N`;

      let peakGripUsage = 0;
      wheels.forEach((w, i) => {
        const wCfg = defaultVehicleConfig.wheels[i];
        if (!w.contact || !wCfg || w.load <= 1e-3) return;
        const maxLat = Math.max(w.load * wCfg.lateralGrip * wCfg.frictionMultiplier, 1e-3);
        const latRatio = Math.abs(w.lateralForce) / maxLat;
        const usage = Math.min(Math.hypot(w.longitudinalSlip, latRatio), 1);
        if (usage > peakGripUsage) peakGripUsage = usage;
      });
      metrics['gripUse'] = `${Math.round(peakGripUsage * 100)}%`;
    }
    if (pr) {
      metrics['physSteps'] = String(pr.stepsExecuted);
      metrics['physAcc'] = `${(pr.accumulator * 1000).toFixed(1)} ms`;
      metrics['physDropped'] = `${(pr.droppedTime * 1000).toFixed(1)} ms`;
      metrics['interpAlpha'] = pr.interpolationAlpha.toFixed(2);
    }
    metrics['physDebug'] = this.physDebug?.isEnabled() ? 'on' : 'off';

    if (this.roadStreamer) {
      metrics['roadTiles'] =
        `${this.roadStreamer.tilesInRender.length}r/${this.roadStreamer.tilesInPhysics.length}p`;
      metrics['roadSegs'] =
        `${this.roadStreamer.loadedRenderSegmentCount}/${this.roadStreamer.getSegments().size}`;
    }

    if (this.gameplay) {
      const gp = this.gameplay.getSnapshot();
      metrics['gpPhase'] = gp.phase;
      metrics['gpTimer'] = `${gp.timerSeconds.toFixed(1)} s`;
      metrics['gpScore'] = String(gp.score);
      metrics['gpDist'] = `${(gp.distanceMeters / 1000).toFixed(2)} km`;
      metrics['gpDeliveries'] = String(gp.deliveriesCompleted);
      metrics['gpBest'] = String(gp.bestScore);
    }

    // Camera metrics from the presentation layer
    const camMetrics = this.presentation?.getCameraMetrics();
    if (camMetrics) {
      for (const [key, value] of Object.entries(camMetrics)) {
        metrics[`cam_${key}`] = String(value);
      }
    }

    return metrics;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.transitionTo('disposed');
    this.releaseResources();
  }

  private fail(message: string): void {
    console.error(`[GameApplication] ${message}`);
    this.transitionTo('error');
    this.loadingScreen.hide();
    this.errorScreen.show(message);
    // Release any partially-constructed resources (engine, scene, physics,
    // etc.). The error screen is DOM-owned and survives this cleanup.
    this.releaseResources();
  }

  /**
   * Releases every owned resource for an application that may be only partially
   * built. Order is the reverse of construction, each step is guarded so a
   * disposal error never masks the original error, references are nulled, and
   * all DOM listeners registered via the DisposableStore are removed.
   */
  private releaseResources(): void {
    // Stop the render loop first so no frame work runs during teardown.
    if (this.engineRuntime) {
      this.engineRuntime.engine.stopRenderLoop();
    }

    const take = <T>(value: T | null | undefined, dispose: (v: T) => void): void => {
      if (value === null || value === undefined) return;
      try {
        dispose(value);
      } catch (error: unknown) {
        console.error(
          `[GameApplication] dispose error: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    };

    take(this.gameOverScreen, (v) => v.dispose());
    take(this.gameplayHud, (v) => v.dispose());
    take(this.deliveryBeacon, (v) => v.dispose());
    take(this.debugPanel, (v) => v.dispose());
    take(this.physDebug, (v) => v.dispose());
    take(this.wheelDebug, (v) => v.dispose());
    take(this.inputManager, (v) => v.dispose());
    take(this.vehicle, (v) => v.dispose());
    take(this.roadStreamer, (v) => v.dispose());
    take(this.audio, (v) => v.dispose());
    take(this.presentation, (v) => v.dispose());
    take(this.physicsWorld, (v) => v.dispose());
    take(this.nightScene, (v) => v.dispose());
    take(this.engineRuntime, (v) => v.engine.dispose());

    // Drop all internal references so a partially-initialized instance never
    // holds onto disposed resources and re-entry is harmless.
    this.gameOverScreen = null;
    this.gameplayHud = null;
    this.deliveryBeacon = null;
    this.gameplay = null;
    this.saveSystem = null;
    this.debugPanel = null;
    this.physDebug = null;
    this.wheelDebug = null;
    this.inputManager = null;
    this.vehicle = null;
    this.roadStreamer = null;
    this.roadNetwork = null;
    this.roadPhysicsMaker = null;
    this.groundBody = null;
    this.audio = null;
    this.presentation = null;
    this.physicsWorld = null;
    this.nightScene = null;
    this.engineRuntime = null;

    // Remove all DOM listeners registered via the DisposableStore.
    this.disposables.dispose();
  }

  private transitionTo(state: ApplicationState): void {
    if (!canTransition(this.currentState, state)) {
      console.warn(`[GameApplication] Invalid: ${this.currentState} -> ${state}`);
      return;
    }
    this.currentState = state;
  }

  private setupRenderLoop(): void {
    const engine = this.engineRuntime;
    if (!engine) return;
    const scene = this.nightScene?.get();
    if (!scene) return;

    engine.engine.runRenderLoop(() => {
      if (this.currentState !== 'running') return;

      const now = performance.now();
      if (this.lastFrameTime > 0) {
        const delta = (now - this.lastFrameTime) / 1000;
        this.currentFrameTime = now - this.lastFrameTime;

        if (this.stepController && this.vehicle && this.physicsWorld) {
          const input = this.inputManager?.update(delta) ?? null;
          const isGameOver = this.gameplay?.getPhase() === 'gameover';
          const effectiveInput =
            input && isGameOver
              ? { ...input, throttle: 0, brake: 1, steer: 0, handbrake: true }
              : input;
          this.lastInput = effectiveInput;

          this.lastPhysResult = this.stepController.advance(delta, (fixedDt) => {
            if (effectiveInput) this.vehicle!.step(effectiveInput, fixedDt);
            this.physicsWorld!.step();
            this.vehicle!.captureAfterStep();
          });

          const didReset = Boolean(input?.resetRequested);
          if (didReset) {
            this.restartRun();
          }

          // Interpolation (wheels are now handled by VehiclePresentation)
          if (this.lastPhysResult) {
            this.vehicle.applyInterpolation(this.lastPhysResult.interpolationAlpha);
          }

          // Headlights track the chassis; road tiles & dynamic ground stream around it.
          const vState = this.vehicle.getState();
          this.nightScene?.updateVehicleLights(vState.position, vState.rotation);
          this.roadStreamer?.update(vState.position);
          if (
            Math.hypot(
              vState.position.x - this.groundCenterX,
              vState.position.z - this.groundCenterZ,
            ) > GROUND_RECENTER_DISTANCE
          ) {
            this.recenterGround(vState.position.x, vState.position.z);
          }

          // Phase 7 gameplay loop: deliveries, timer, scoring, rollover & game over
          if (this.gameplay && !didReset) {
            const basis = computeLocalVectors(vState.rotation);
            const horizontalSpeed = Math.hypot(vState.linearVelocity.x, vState.linearVelocity.z);
            const gpSnapshot = this.gameplay.update(
              {
                position: vState.position,
                forward: basis.forward,
                speedMps: horizontalSpeed,
                throttle: effectiveInput?.throttle ?? 0,
                upsideDown: vState.upsideDown,
              },
              delta,
            );
            if (gpSnapshot.lastEvent === 'delivery_completed') {
              this.deliveryBeacon?.setTarget(this.gameplay.getCurrentTarget()?.position ?? null);
            }
            if (gpSnapshot.lastEvent === 'game_over') {
              if (document.pointerLockElement && document.exitPointerLock) {
                document.exitPointerLock();
              }
            }
            this.gameplayHud?.update(gpSnapshot);
            this.gameOverScreen?.update(gpSnapshot);
          }
          this.deliveryBeacon?.update(now / 1000);

          // Presentation update: cabin, instruments, camera, overlay, debug
          if (this.lastPhysResult) {
            this.presentation?.update(
              this.lastPhysResult,
              delta,
              now / 1000,
              effectiveInput?.throttle ?? 0,
            );
          }

          // Audio update: listener sync, engine loops, collision sensing, subtitles
          if (this.audio && this.lastPhysResult && effectiveInput) {
            const cameraTransform = this.presentation?.getActiveCameraTransform();
            const cameraMode = this.presentation?.getCameraMode() ?? 'driver';
            this.audio.handleInput(this.presentation?.getLastCameraInput() ?? undefined);
            const telemetry: AudioFrameTelemetry = {
              cameraMode,
              cameraPosition: cameraTransform?.position ?? { x: 0, y: 0, z: 0 },
              cameraRotation: cameraTransform?.rotation ?? { x: 0, y: 0, z: 0, w: 1 },
              lightsOn: true,
              reducedMotion: this.presentation?.getReducedMotion() ?? false,
              vehicle: {
                motion: this.vehicle.getMotionState(),
                wheelStates: this.vehicle.getWheelStates(),
                input: {
                  throttle: effectiveInput.throttle,
                  brake: effectiveInput.brake,
                  handbrake: effectiveInput.handbrake ?? false,
                },
                cameraMode,
                velocity: {
                  x: vState.linearVelocity.x,
                  y: vState.linearVelocity.y,
                  z: vState.linearVelocity.z,
                },
              },
            };
            this.audio.update(telemetry, delta, now / 1000);
          }
        }

        if (this.physDebug && this.physicsWorld) {
          this.physDebug.update(scene, this.physicsWorld.getRaw());
        }
        if (this.wheelDebug && this.vehicle) {
          this.wheelDebug.update(this.vehicle.getWheelStates());
        }

        if (now - this.lastFpsTime >= 1000) {
          this.currentFps = (this.frameCount / (now - this.lastFpsTime + 1)) * 1000;
          this.frameCount = 0;
          this.lastFpsTime = now;
          if (this.debugPanel) {
            this.debugPanel.update(this.getMetrics());
          }
        }
      }
      if (this.lastFpsTime === 0) {
        this.lastFpsTime = now;
      }
      this.lastFrameTime = now;
      this.frameCount++;

      scene.render();
    });
  }

  private setupResizeHandler(): void {
    const handler = (): void => {
      this.engineRuntime?.engine.resize();
    };
    window.addEventListener('resize', handler);
    this.disposables.addCallback(() => window.removeEventListener('resize', handler));
  }

  private setupPhysicsInput(): void {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'F2') {
        e.preventDefault();
        if (this.physDebug?.isEnabled()) {
          this.physDebug.disable();
        } else {
          this.physDebug?.enable();
        }
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (this.wheelDebug?.isEnabled()) {
          this.wheelDebug.disable();
        } else {
          this.wheelDebug?.enable();
        }
      }
    };
    window.addEventListener('keydown', handler);
    this.disposables.addCallback(() => window.removeEventListener('keydown', handler));
  }

  private setupVisibilityHandler(): void {
    const handler = (): void => {
      if (document.hidden && this.stepController) {
        this.stepController.reset();
        this.lastFrameTime = 0;
      }
    };
    document.addEventListener('visibilitychange', handler);
    this.disposables.addCallback(() => document.removeEventListener('visibilitychange', handler));
  }

  private registerDebugToggle(): void {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'F1') {
        e.preventDefault();
        this.debugPanel?.toggle();
      }
    };
    document.addEventListener('keydown', handler);
    this.disposables.addCallback(() => document.removeEventListener('keydown', handler));
  }

  private restartRun(): void {
    this.vehicle?.reset();
    this.inputManager?.reset();
    this.stepController?.reset();
    this.presentation?.resetFilters();
    this.audio?.reset();
    this.roadStreamer?.preload(defaultVehicleConfig.body.spawnPosition);
    this.recenterGround(0, 0);
    if (this.gameplay) {
      this.gameplay.resetRun(defaultVehicleConfig.body.spawnPosition);
      this.deliveryBeacon?.setTarget(this.gameplay.getCurrentTarget()?.position ?? null);
      const snapshot = this.gameplay.getSnapshot();
      this.gameplayHud?.update(snapshot);
      this.gameOverScreen?.update(snapshot);
    }
  }

  private recenterGround(x: number, z: number): void {
    this.groundCenterX = x;
    this.groundCenterZ = z;
    this.nightScene?.updateGroundPosition(x, z);
    if (this.groundBody && this.roadPhysicsMaker) {
      this.roadPhysicsMaker.recenterGroundCollider(this.groundBody, { x, y: 0, z });
    }
  }
}
