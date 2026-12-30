export interface AudioDebugMetricsState {
  readonly state: string;
  readonly visible: boolean;
  readonly unlocked: boolean;
  readonly listenerForward: { x: number; y: number; z: number };
  readonly activeSounds: number;
  readonly busEffective: ReadonlyArray<{ id: string; effective: number }>;
  readonly vehicle: ReadonlyArray<{ id: string; value: number | string }>;
}

/**
 * F6 audio debug overlay. Mirrors the #debug-panel pattern used by the vehicle
 * debug panel so the E2E suite can assert audio behavior via DOM reads.
 */
export class AudioDebugMetrics {
  private readonly container: HTMLElement;
  private readonly stateEl: HTMLElement | null;
  private readonly rowsEl: HTMLElement | null;
  private visible = false;
  private previousSerialized = '';

  constructor(container: HTMLElement) {
    this.container = container;
    this.container.style.display = 'none';
    this.container.innerHTML = `
      <div class="audio-debug-panel">
        <div class="audio-debug-header">
          <span>Audio</span>
          <span class="audio-debug-state" data-role="state"></span>
        </div>
        <table class="audio-debug-body">
          <tbody data-role="rows"></tbody>
        </table>
      </div>
    `;
    this.stateEl = this.container.querySelector<HTMLElement>('[data-role="state"]');
    this.rowsEl = this.container.querySelector<HTMLElement>('[data-role="rows"]');
    this.render({
      state: 'uninitialized',
      visible: false,
      unlocked: false,
      listenerForward: { x: 0, y: 0, z: 0 },
      activeSounds: 0,
      busEffective: [],
      vehicle: [],
    });
  }

  update(state: AudioDebugMetricsState): void {
    if (state.visible !== this.visible) {
      this.visible = state.visible;
      this.container.style.display = state.visible ? 'block' : 'none';
    }
    if (!state.visible) return;

    const serialized = this.serialize(state);
    if (serialized === this.previousSerialized) return;
    this.previousSerialized = serialized;
    this.render(state);
  }

  getVisible(): boolean {
    return this.visible;
  }

  dispose(): void {
    this.visible = false;
    this.previousSerialized = '';
    this.container.style.display = 'none';
    this.container.innerHTML = '';
  }

  private serialize(state: AudioDebugMetricsState): string {
    const parts: string[] = [state.visible ? '1' : '0', state.state, state.unlocked ? '1' : '0'];
    parts.push(
      `${state.listenerForward.x.toFixed(3)}|${state.listenerForward.y.toFixed(3)}|${state.listenerForward.z.toFixed(3)}`,
    );
    parts.push(String(state.activeSounds));
    for (const bus of state.busEffective) parts.push(`${bus.id}:${bus.effective.toFixed(3)}`);
    for (const item of state.vehicle) parts.push(`${item.id}:${item.value}`);
    return parts.join(',');
  }

  private render(state: AudioDebugMetricsState): void {
    const stateEl = this.stateEl;
    const rowsEl = this.rowsEl;
    if (!stateEl || !rowsEl) return;

    stateEl.textContent = state.state;
    stateEl.classList.toggle('is-running', state.state === 'running');

    const rows: string[] = [
      this.row('unlocked', state.unlocked ? 'yes' : 'no'),
      this.row('forward.x', state.listenerForward.x.toFixed(3)),
      this.row('forward.y', state.listenerForward.y.toFixed(3)),
      this.row('forward.z', state.listenerForward.z.toFixed(3)),
      this.row('sounds', String(state.activeSounds)),
    ];
    for (const bus of state.busEffective) {
      rows.push(this.row(`bus.${bus.id}`, bus.effective.toFixed(3)));
    }
    for (const item of state.vehicle) {
      rows.push(
        this.row(
          `veh.${item.id}`,
          typeof item.value === 'number' ? item.value.toFixed(3) : item.value,
        ),
      );
    }
    rowsEl.innerHTML = rows.join('');
  }

  private row(name: string, value: string): string {
    return `<tr><td>${name}</td><td>${value}</td></tr>`;
  }
}
