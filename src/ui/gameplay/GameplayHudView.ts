import type { GameplaySnapshot } from '@/gameplay/GameplayController';

const DIRECTION_ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;

export function formatTimer(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function bearingToArrow(bearingRad: number): string {
  if (!Number.isFinite(bearingRad)) return '↑';
  const normalized = ((bearingRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const sector = Math.round(normalized / (Math.PI / 4)) % 8;
  return DIRECTION_ARROWS[sector] ?? '↑';
}

export function formatDistanceKm(meters: number): string {
  const safe = Number.isFinite(meters) && meters > 0 ? meters : 0;
  return `${(safe / 1000).toFixed(2)} km`;
}

/**
 * Top-center gameplay HUD showing countdown timer, distance, score, completed
 * deliveries, and directional waypoint indicator. Uses serialized snapshot
 * diffing so the DOM is untouched on frames with unchanged display values.
 */
export class GameplayHudView {
  private readonly container: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly distanceEl: HTMLElement;
  private readonly deliveriesEl: HTMLElement;
  private readonly targetArrowEl: HTMLElement;
  private readonly targetLabelEl: HTMLElement;
  private readonly targetDistEl: HTMLElement;
  private readonly warningEl: HTMLElement;
  private previousSerialized = '';
  private renderCount = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.container.innerHTML = `
      <div class="gameplay-hud-bar">
        <div class="gameplay-hud-stat">
          <span class="gameplay-hud-k">TIEMPO</span>
          <span class="gameplay-hud-v gameplay-hud-timer" data-role="timer">01:30</span>
        </div>
        <div class="gameplay-hud-stat">
          <span class="gameplay-hud-k">PUNTOS</span>
          <span class="gameplay-hud-v" data-role="score">0</span>
        </div>
        <div class="gameplay-hud-stat">
          <span class="gameplay-hud-k">DISTANCIA</span>
          <span class="gameplay-hud-v" data-role="distance">0.00 km</span>
        </div>
        <div class="gameplay-hud-stat">
          <span class="gameplay-hud-k">ENTREGAS</span>
          <span class="gameplay-hud-v" data-role="deliveries">0</span>
        </div>
      </div>
      <div class="gameplay-hud-objective">
        <span class="gameplay-hud-arrow" data-role="target-arrow">↑</span>
        <span class="gameplay-hud-target" data-role="target-label">Destino</span>
        <span class="gameplay-hud-dist" data-role="target-dist">0 m</span>
      </div>
      <div class="gameplay-hud-warning" data-role="warning" style="display:none;">
        ¡Vehículo volcado! Pulsa R para reincorporar
      </div>
    `;

    this.timerEl = this.requireElement('[data-role="timer"]');
    this.scoreEl = this.requireElement('[data-role="score"]');
    this.distanceEl = this.requireElement('[data-role="distance"]');
    this.deliveriesEl = this.requireElement('[data-role="deliveries"]');
    this.targetArrowEl = this.requireElement('[data-role="target-arrow"]');
    this.targetLabelEl = this.requireElement('[data-role="target-label"]');
    this.targetDistEl = this.requireElement('[data-role="target-dist"]');
    this.warningEl = this.requireElement('[data-role="warning"]');
  }

  update(snapshot: GameplaySnapshot): void {
    const timerText = formatTimer(snapshot.timerSeconds);
    const urgent = snapshot.phase === 'active' && snapshot.timerSeconds <= 15;
    const distanceText = formatDistanceKm(snapshot.distanceMeters);
    const arrow = bearingToArrow(snapshot.targetBearingRad);
    const targetDist = `${Math.round(snapshot.targetDistanceMeters)} m`;
    const hidden = snapshot.phase === 'gameover';

    const serialized = [
      hidden ? '1' : '0',
      timerText,
      urgent ? '1' : '0',
      String(snapshot.score),
      distanceText,
      String(snapshot.deliveriesCompleted),
      arrow,
      snapshot.targetLabel,
      targetDist,
      snapshot.upsideDownWarning ? '1' : '0',
    ].join('|');

    if (serialized === this.previousSerialized) return;
    this.previousSerialized = serialized;
    this.renderCount++;

    this.container.style.display = hidden ? 'none' : 'flex';
    this.timerEl.textContent = timerText;
    this.timerEl.classList.toggle('is-urgent', urgent);
    this.scoreEl.textContent = String(snapshot.score);
    this.distanceEl.textContent = distanceText;
    this.deliveriesEl.textContent = String(snapshot.deliveriesCompleted);
    this.targetArrowEl.textContent = arrow;
    this.targetLabelEl.textContent = snapshot.targetLabel;
    this.targetDistEl.textContent = targetDist;
    this.warningEl.style.display = snapshot.upsideDownWarning ? 'block' : 'none';
  }

  getRenderCount(): number {
    return this.renderCount;
  }

  dispose(): void {
    this.previousSerialized = '';
    this.container.style.display = 'none';
    this.container.innerHTML = '';
  }

  private requireElement(selector: string): HTMLElement {
    const el = this.container.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Missing gameplay HUD element: ${selector}`);
    return el;
  }
}
