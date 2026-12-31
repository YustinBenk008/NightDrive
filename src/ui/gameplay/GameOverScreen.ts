import type { GameplaySnapshot } from '@/gameplay/GameplayController';
import { formatDistanceKm } from './GameplayHudView';

export interface GameOverScreenCallbacks {
  readonly onRestart: () => void;
}

/**
 * Full-screen atmospheric game-over summary overlay displaying run score,
 * distance, deliveries, best score record, and restart trigger.
 */
export class GameOverScreen {
  private readonly container: HTMLElement;
  private readonly callbacks: GameOverScreenCallbacks;
  private readonly reasonEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly distanceEl: HTMLElement;
  private readonly deliveriesEl: HTMLElement;
  private readonly bestScoreEl: HTMLElement;
  private readonly restartButton: HTMLButtonElement;
  private readonly onRestartClick = (): void => {
    this.callbacks.onRestart();
  };
  private visible = false;

  constructor(container: HTMLElement, callbacks: GameOverScreenCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.style.display = 'none';
    this.container.innerHTML = `
      <div class="game-over-card">
        <h1 class="game-over-title">FIN DEL RECORRIDO</h1>
        <p class="game-over-reason" data-role="reason"></p>
        <div class="game-over-badge" data-role="record-badge" style="display:none;">NUEVO RÉCORD</div>
        <div class="game-over-stats">
          <div class="game-over-stat">
            <span class="game-over-label">Puntuación</span>
            <span class="game-over-value" data-role="score">0</span>
          </div>
          <div class="game-over-stat">
            <span class="game-over-label">Distancia</span>
            <span class="game-over-value" data-role="distance">0.00 km</span>
          </div>
          <div class="game-over-stat">
            <span class="game-over-label">Entregas</span>
            <span class="game-over-value" data-role="deliveries">0</span>
          </div>
          <div class="game-over-stat">
            <span class="game-over-label">Mejor puntuación</span>
            <span class="game-over-value" data-role="best-score">0</span>
          </div>
        </div>
        <button type="button" class="game-over-button" data-action="restart">Conducir de nuevo</button>
      </div>
    `;

    this.reasonEl = this.requireElement('[data-role="reason"]');
    this.badgeEl = this.requireElement('[data-role="record-badge"]');
    this.scoreEl = this.requireElement('[data-role="score"]');
    this.distanceEl = this.requireElement('[data-role="distance"]');
    this.deliveriesEl = this.requireElement('[data-role="deliveries"]');
    this.bestScoreEl = this.requireElement('[data-role="best-score"]');
    this.restartButton = this.requireElement<HTMLButtonElement>('[data-action="restart"]');
    this.restartButton.addEventListener('click', this.onRestartClick);
  }

  update(snapshot: GameplaySnapshot): void {
    const shouldShow = snapshot.phase === 'gameover';
    if (!shouldShow) {
      if (this.visible) {
        this.visible = false;
        this.container.style.display = 'none';
      }
      return;
    }

    if (!this.visible) {
      this.visible = true;
      this.container.style.display = 'flex';
    }

    this.reasonEl.textContent =
      snapshot.gameOverReason === 'rolled_over'
        ? 'El vehículo volcó en la oscuridad.'
        : 'Se agotó el tiempo de entrega.';
    this.badgeEl.style.display = snapshot.isNewRecord ? 'inline-block' : 'none';
    this.scoreEl.textContent = String(snapshot.score);
    this.distanceEl.textContent = formatDistanceKm(snapshot.distanceMeters);
    this.deliveriesEl.textContent = String(snapshot.deliveriesCompleted);
    this.bestScoreEl.textContent = String(snapshot.bestScore);
  }

  isVisible(): boolean {
    return this.visible;
  }

  dispose(): void {
    this.restartButton.removeEventListener('click', this.onRestartClick);
    this.visible = false;
    this.container.style.display = 'none';
    this.container.innerHTML = '';
  }

  private requireElement<T extends HTMLElement>(selector: string): T {
    const el = this.container.querySelector<T>(selector);
    if (!el) throw new Error(`Missing game-over element: ${selector}`);
    return el;
  }
}
