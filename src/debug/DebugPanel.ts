/**
 * Floating debug overlay.
 *
 * The DOM shell (header, table, footer, close button) is built once in the
 * constructor. Metrics rows are created lazily the first time a key is seen and
 * their value cells reused afterwards, so per-frame updates only mutate
 * existing text nodes instead of rebuilding `innerHTML` every frame (which
 * forced layout churn and leaked a close listener on every update).
 */
export class DebugPanel {
  readonly element: HTMLDivElement;
  private valueCells = new Map<string, HTMLTableCellElement>();
  private visible = false;

  constructor() {
    this.element = document.createElement('div');
    this.element.id = 'debug-panel';
    Object.assign(this.element.style, {
      display: 'none',
      position: 'fixed',
      top: '8px',
      right: '8px',
      background: 'rgba(0,0,0,0.85)',
      color: '#0f0',
      fontFamily: 'monospace',
      fontSize: '0.75rem',
      padding: '8px 12px',
      border: '1px solid #333',
      borderRadius: '4px',
      minWidth: '200px',
      zIndex: '999',
    });

    const header = document.createElement('div');
    Object.assign(header.style, {
      display: 'flex',
      justifyContent: 'space-between',
      marginBottom: '4px',
      borderBottom: '1px solid #333',
      paddingBottom: '2px',
    });
    const title = document.createElement('span');
    title.textContent = 'Debug';
    const close = document.createElement('button');
    close.className = 'dbg-close';
    close.textContent = '×';
    Object.assign(close.style, {
      background: 'none',
      border: 'none',
      color: '#f00',
      cursor: 'pointer',
    });
    close.addEventListener('click', () => this.hide());
    header.append(title, close);

    // Lazy body: rows are appended as new metric keys arrive.
    this.body = this.element.appendChild(document.createElement('tbody'));

    const footer = document.createElement('div');
    footer.textContent =
      'WASD:drive · Space:handbrake · C:camera · V:recenter · F4:debug · F5:cabin · M:motion · N:vibrate · R:reset · F1:panel · F2:physics · F3:wheels';
    Object.assign(footer.style, { marginTop: '4px', color: '#666', fontSize: '0.7rem' });

    const table = document.createElement('table');
    table.style.width = '100%';
    table.appendChild(this.body);
    this.element.append(header, table, footer);
    document.body.appendChild(this.element);
  }

  private readonly body: HTMLTableSectionElement;

  update(metrics: Record<string, string>): void {
    if (!this.visible) return;
    for (const [key, value] of Object.entries(metrics)) {
      let cell = this.valueCells.get(key);
      if (!cell) {
        cell = this.appendRow(key);
      }
      if (cell.textContent !== value) {
        cell.textContent = value;
      }
    }
  }

  private appendRow(key: string): HTMLTableCellElement {
    const row = document.createElement('tr');
    const labelCell = document.createElement('td');
    labelCell.textContent = key;
    Object.assign(labelCell.style, { color: '#888', padding: '1px 4px' });
    const valueCell = document.createElement('td');
    valueCell.textContent = '';
    Object.assign(valueCell.style, { padding: '1px 4px' });
    row.append(labelCell, valueCell);
    this.body.appendChild(row);
    this.valueCells.set(key, valueCell);
    return valueCell;
  }

  toggle(): void {
    if (this.visible) {
      this.hide();
    } else {
      this.show();
    }
  }

  show(): void {
    this.visible = true;
    this.element.style.display = 'block';
  }

  hide(): void {
    this.visible = false;
    this.element.style.display = 'none';
  }

  dispose(): void {
    this.element.remove();
  }
}
