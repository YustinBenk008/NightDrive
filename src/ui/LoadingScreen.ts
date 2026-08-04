export class LoadingScreen {
  private element: HTMLElement;
  private visible = false;

  constructor(element: HTMLElement) {
    this.element = element;
  }

  show(): void {
    this.visible = true;
    this.render();
  }

  hide(): void {
    this.visible = false;
    this.element.style.display = 'none';
  }

  setStatus(text: string): void {
    const el = this.element.querySelector('.loading-status');
    if (el) {
      el.textContent = text;
    }
  }

  setEngineLabel(label: string): void {
    const el = this.element.querySelector('.loading-engine');
    if (el) {
      el.textContent = `Engine: ${label}`;
    }
  }

  private render(): void {
    if (!this.visible) return;
    this.element.style.display = 'flex';
    this.element.style.alignItems = 'center';
    this.element.style.justifyContent = 'center';
    this.element.style.position = 'fixed';
    this.element.style.inset = '0';
    this.element.style.background = '#000';
    this.element.style.zIndex = '1000';
    this.element.innerHTML = `
      <div class="loading-content" style="text-align:center;color:#e0c070;">
        <h1 style="font-size:2.5rem;letter-spacing:0.3em;margin-bottom:2rem;">NightDrive</h1>
        <div style="width:40px;height:40px;margin:0 auto 1rem;border:3px solid #333;border-top-color:#e0c070;border-radius:50%;"></div>
        <p class="loading-status" style="font-size:0.9rem;color:#999;">Initializing...</p>
        <p class="loading-engine" style="font-size:0.8rem;color:#666;"></p>
      </div>
    `;
  }
}
