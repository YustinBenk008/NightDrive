import type { GameplayConfig } from '@/config/gameplayConfig';
import { defaultGameplayConfig, validateGameplayConfig } from '@/config/gameplayConfig';
import type { SaveSystem } from '@/persistence/SaveSystem';
import type { RoadNetwork, Vec3 } from '@/road';
import type { DeliveryTarget } from './DeliveryPlanner';
import { selectNextDeliveryTarget } from './DeliveryPlanner';

export type GameplayPhase = 'ready' | 'active' | 'gameover';
export type GameOverReason = 'time_expired' | 'rolled_over' | null;
export type GameplayEventType = 'started' | 'delivery_completed' | 'game_over' | null;

export interface GameplayFrameInput {
  readonly position: Vec3;
  readonly forward: Vec3;
  readonly speedMps: number;
  readonly throttle: number;
  readonly upsideDown: boolean;
}

export interface GameplaySnapshot {
  readonly phase: GameplayPhase;
  readonly timerSeconds: number;
  readonly distanceMeters: number;
  readonly score: number;
  readonly deliveriesCompleted: number;
  readonly bestScore: number;
  readonly isNewRecord: boolean;
  readonly targetLabel: string;
  readonly targetDistanceMeters: number;
  /** Signed angle in radians from vehicle forward (+Z) to target: +right, -left. */
  readonly targetBearingRad: number;
  readonly upsideDownWarning: boolean;
  readonly gameOverReason: GameOverReason;
  readonly lastEvent: GameplayEventType;
}

export interface GameplayControllerOptions {
  readonly network: RoadNetwork;
  readonly spawnPosition: Vec3;
  readonly saveSystem: SaveSystem;
  readonly config?: GameplayConfig;
}

/**
 * Pure Phase 7 gameplay state machine:
 *   - `ready`: waits until the player accelerates/moves so boot & settings time
 *     never punishes the player.
 *   - `active`: ticks the countdown timer, scores driven distance, detects
 *     checkpoint arrivals, assigns the next roadside delivery, and watches for
 *     time expiration or sustained rollover.
 *   - `gameover`: persists records via {@link SaveSystem} and exposes run summary.
 */
export class GameplayController {
  private readonly network: RoadNetwork;
  private readonly spawnPosition: Vec3;
  private readonly saveSystem: SaveSystem;
  private readonly config: GameplayConfig;

  private phase: GameplayPhase = 'ready';
  private timerSeconds: number;
  private distanceMeters = 0;
  private deliveryBonusPoints = 0;
  private deliveriesCompleted = 0;
  private visitedSegments = new Set<number>();
  private currentTarget: DeliveryTarget | null = null;
  private lastPosition: Vec3;
  private upsideDownSeconds = 0;
  private gameOverReason: GameOverReason = null;
  private isNewRecord = false;
  private lastEvent: GameplayEventType = null;
  private targetDistanceMeters = 0;
  private targetBearingRad = 0;

  constructor(options: GameplayControllerOptions) {
    this.config = options.config ?? defaultGameplayConfig;
    validateGameplayConfig(this.config);
    this.network = options.network;
    this.spawnPosition = { ...options.spawnPosition };
    this.saveSystem = options.saveSystem;
    this.timerSeconds = this.config.initialTimerSeconds;
    this.lastPosition = { ...this.spawnPosition };
    this.assignNextTarget(this.spawnPosition);
  }

  getPhase(): GameplayPhase {
    return this.phase;
  }

  getCurrentTarget(): DeliveryTarget | null {
    return this.currentTarget;
  }

  /** Resets the current run back to `ready` at spawn while preserving saved records. */
  resetRun(spawnPosition: Vec3 = this.spawnPosition): void {
    this.phase = 'ready';
    this.timerSeconds = this.config.initialTimerSeconds;
    this.distanceMeters = 0;
    this.deliveryBonusPoints = 0;
    this.deliveriesCompleted = 0;
    this.visitedSegments.clear();
    this.lastPosition = { ...spawnPosition };
    this.upsideDownSeconds = 0;
    this.gameOverReason = null;
    this.isNewRecord = false;
    this.lastEvent = null;
    this.assignNextTarget(spawnPosition);
  }

  /** Forces game over (used by tests or external failure triggers). */
  forceGameOver(reason: Exclude<GameOverReason, null>): void {
    if (this.phase === 'gameover') return;
    this.enterGameOver(reason);
  }

  update(input: GameplayFrameInput, dt: number): GameplaySnapshot {
    this.lastEvent = null;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;

    if (this.phase === 'ready') {
      this.updateNavigation(input.position, input.forward);
      if (input.speedMps >= this.config.startTriggerSpeedMps || input.throttle > 0.05) {
        this.phase = 'active';
        this.lastPosition = { ...input.position };
        this.lastEvent = 'started';
      }
      return this.getSnapshot();
    }

    if (this.phase === 'gameover') {
      this.updateNavigation(input.position, input.forward);
      return this.getSnapshot();
    }

    // Active run: accumulate horizontal distance (ignore huge teleport spikes).
    const stepDist = Math.hypot(
      input.position.x - this.lastPosition.x,
      input.position.z - this.lastPosition.z,
    );
    if (Number.isFinite(stepDist) && stepDist < 25) {
      this.distanceMeters += stepDist;
    }
    this.lastPosition = { ...input.position };

    // Countdown timer.
    this.timerSeconds = Math.max(0, this.timerSeconds - safeDt);

    // Upside-down rollover grace window.
    if (input.upsideDown) {
      this.upsideDownSeconds += safeDt;
    } else {
      this.upsideDownSeconds = 0;
    }

    this.updateNavigation(input.position, input.forward);

    // Check delivery checkpoint arrival.
    if (
      this.currentTarget &&
      this.targetDistanceMeters <= this.config.checkpointRadiusMeters &&
      this.timerSeconds > 0
    ) {
      this.deliveriesCompleted++;
      const timeBonus = Math.round(this.timerSeconds * this.config.timeBonusPerSecond);
      this.deliveryBonusPoints += this.config.deliveryBaseScore + timeBonus;
      this.timerSeconds = Math.min(
        this.config.maxTimerSeconds,
        this.timerSeconds + this.config.deliveryBonusSeconds,
      );
      this.visitedSegments.add(this.currentTarget.segmentId);
      this.assignNextTarget(input.position);
      this.updateNavigation(input.position, input.forward);
      this.lastEvent = 'delivery_completed';
    }

    // Check loss conditions.
    if (this.timerSeconds <= 0) {
      this.enterGameOver('time_expired');
    } else if (this.upsideDownSeconds >= this.config.upsideDownGraceSeconds) {
      this.enterGameOver('rolled_over');
    }

    return this.getSnapshot();
  }

  getScore(): number {
    return (
      Math.floor(this.distanceMeters * this.config.distanceScorePerMeter) + this.deliveryBonusPoints
    );
  }

  getSnapshot(): GameplaySnapshot {
    const score = this.getScore();
    const savedBest = this.saveSystem.getData().bestScore;
    return {
      phase: this.phase,
      timerSeconds: this.timerSeconds,
      distanceMeters: this.distanceMeters,
      score,
      deliveriesCompleted: this.deliveriesCompleted,
      bestScore: Math.max(savedBest, score),
      isNewRecord: this.isNewRecord,
      targetLabel: this.currentTarget?.label ?? 'Sin destino',
      targetDistanceMeters: this.targetDistanceMeters,
      targetBearingRad: this.targetBearingRad,
      upsideDownWarning: this.phase === 'active' && this.upsideDownSeconds > 0.5,
      gameOverReason: this.gameOverReason,
      lastEvent: this.lastEvent,
    };
  }

  private assignNextTarget(fromPosition: Vec3): void {
    this.visitedSegments.add(this.network.originId);
    this.currentTarget = selectNextDeliveryTarget({
      network: this.network,
      fromPosition,
      visitedSegmentIds: this.visitedSegments,
      deliveryNumber: this.deliveriesCompleted + 1,
      minDistanceMeters: this.config.minDeliveryDistanceMeters,
      maxDistanceMeters: this.config.maxDeliveryDistanceMeters,
    });
    if (this.currentTarget) {
      this.targetDistanceMeters = Math.hypot(
        this.currentTarget.position.x - fromPosition.x,
        this.currentTarget.position.z - fromPosition.z,
      );
    } else {
      this.targetDistanceMeters = 0;
    }
  }

  private updateNavigation(position: Vec3, forward: Vec3): void {
    if (!this.currentTarget) {
      this.targetDistanceMeters = 0;
      this.targetBearingRad = 0;
      return;
    }
    const dx = this.currentTarget.position.x - position.x;
    const dz = this.currentTarget.position.z - position.z;
    this.targetDistanceMeters = Math.hypot(dx, dz);

    const fLen = Math.hypot(forward.x, forward.z);
    if (fLen < 1e-5 || this.targetDistanceMeters < 1e-5) {
      this.targetBearingRad = 0;
      return;
    }
    const fx = forward.x / fLen;
    const fz = forward.z / fLen;
    const tx = dx / this.targetDistanceMeters;
    const tz = dz / this.targetDistanceMeters;

    // Left-handed (+Z forward, +X right): dot = cos, rightDot = sin.
    const cos = fx * tx + fz * tz;
    const sin = fz * tx - fx * tz;
    this.targetBearingRad = Math.atan2(sin, cos);
  }

  private enterGameOver(reason: Exclude<GameOverReason, null>): void {
    this.phase = 'gameover';
    this.gameOverReason = reason;
    this.lastEvent = 'game_over';
    const result = this.saveSystem.recordRun({
      score: this.getScore(),
      distanceMeters: this.distanceMeters,
      deliveries: this.deliveriesCompleted,
      seed: this.network.seed,
    });
    this.isNewRecord = result.isNewBestScore && this.getScore() > 0;
  }
}
