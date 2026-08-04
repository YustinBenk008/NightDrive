export class ErrorScreen {
  private element: HTMLElement;

  constructor(element: HTMLElement) {
    this.element = element;
  }

  show(message: string): void {
    this.element.style.display = 'flex';
    this.element.style.alignItems = 'center';
    this.element.style.justifyContent = 'center';
    this.element.style.position = 'fixed';
    this.element.style.inset = '0';
    this.element.style.background = '#0a0a0a';
    this.element.style.zIndex = '2000';
    this.element.innerHTML = `
      <div style="text-align:center;color:#c04040;max-width:500px;padding:2rem;">
        <h1 style="font-size:2rem;letter-spacing:0.3em;color:#e0c070;margin-bottom:1rem;">NightDrive</h1>
        <h2 style="font-size:1.2rem;margin-bottom:1rem;">Something went wrong</h2>
        <p style="font-family:monospace;font-size:0.85rem;color:#cc6666;margin-bottom:1.5rem;word-break:break-all;">${this.escape(message)}</p>
        <p style="font-size:0.85rem;color:#777;margin-bottom:1.5rem;">Make sure your browser supports WebGL or WebGPU.</p>
        <button onclick="window.location.reload()" style="padding:0.6rem 2rem;background:#333;color:#ccc;border:1px solid #555;cursor:pointer;font-size:1rem;border-radius:4px;">Reload</button>
      </div>
    `;
  }

  hide(): void {
    this.element.style.display = 'none';
  }

  private escape(html: string): string {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(html));
    return div.innerHTML;
  }
}
