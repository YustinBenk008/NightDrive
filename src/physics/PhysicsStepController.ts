export interface PhysicsStepResult {
  readonly stepsExecuted: number;
  readonly interpolationAlpha: number;
  readonly droppedTime: number;
  readonly accumulator: number;
}

export class PhysicsStepController {
  private accumulator = 0;
  private droppedTime = 0;

  private readonly fixedDt: number;
  private readonly maxSubSteps: number;
  private readonly maxAccumulatedTime: number;

  constructor(fixedDt: number, maxSubSteps: number, maxAccumulatedTime: number) {
    this.fixedDt = fixedDt;
    this.maxSubSteps = maxSubSteps;
    this.maxAccumulatedTime = maxAccumulatedTime;
  }

  advance(frameDelta: number, step: (fixedDt: number) => void): PhysicsStepResult {
    if (frameDelta <= 0) {
      return {
        stepsExecuted: 0,
        interpolationAlpha: 0,
        droppedTime: 0,
        accumulator: this.accumulator,
      };
    }

    if (frameDelta > this.maxAccumulatedTime) {
      this.droppedTime += frameDelta - this.maxAccumulatedTime;
      frameDelta = this.maxAccumulatedTime;
    }

    this.accumulator += frameDelta;

    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSubSteps) {
      step(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }

    if (this.accumulator >= this.fixedDt) {
      this.droppedTime += this.accumulator;
      this.accumulator = 0;
      steps = this.maxSubSteps;
    }

    const alpha = this.accumulator / this.fixedDt;

    return {
      stepsExecuted: steps,
      interpolationAlpha: Math.min(Math.max(alpha, 0), 1),
      droppedTime: this.droppedTime,
      accumulator: this.accumulator,
    };
  }

  reset(): void {
    this.accumulator = 0;
    this.droppedTime = 0;
  }

  getAccumulator(): number {
    return this.accumulator;
  }

  getDroppedTime(): number {
    return this.droppedTime;
  }
}
