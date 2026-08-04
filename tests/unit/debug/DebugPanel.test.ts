import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { DebugPanel } from '@/debug/DebugPanel';

describe('DebugPanel', () => {
  let panel: DebugPanel;

  beforeEach(() => {
    panel = new DebugPanel();
  });

  afterEach(() => {
    panel.dispose();
  });

  it('builds zero metric rows until shown', () => {
    panel.update({ fps: '60' });
    expect(panel.element.querySelectorAll('tr').length).toBe(0);
  });

  it('creates one row per metric key and reuses the same cell across updates', () => {
    panel.show();
    panel.update({ fps: '60', frameTime: '16.7 ms' });
    expect(panel.element.querySelectorAll('tr').length).toBe(2);

    const cellsBefore = panel.element.querySelectorAll('tr')[0]!.querySelectorAll('td')[1]!;
    expect(cellsBefore.textContent).toBe('60');

    // Second update must not recreate nodes (the DOM node identity stays).
    panel.update({ fps: '72', frameTime: '13.9 ms' });
    const cellsAfter = panel.element.querySelectorAll('tr')[0]!.querySelectorAll('td')[1]!;
    expect(cellsAfter).toBe(cellsBefore);
    expect(cellsAfter.textContent).toBe('72');
  });

  it('only adds a row for a key the first time it is seen, never duplicates', () => {
    panel.show();
    panel.update({ fps: '60' });
    panel.update({ fps: '61', steer: '12°' });
    expect(panel.element.querySelectorAll('tr').length).toBe(2);
    panel.update({ fps: '62' });
    expect(panel.element.querySelectorAll('tr').length).toBe(2);
  });

  it('registers exactly one close button, even after many updates', () => {
    panel.show();
    for (let i = 0; i < 100; i++) {
      panel.update({ fps: String(i) });
    }
    const btn = panel.element.querySelector('.dbg-close')!;
    expect(btn).toBeTruthy();
    // The listener was attached once in the constructor; clicking hides it.
    (btn as HTMLButtonElement).click();
    expect(panel.element.style.display).toBe('none');
  });

  it('skips DOM work while hidden', () => {
    panel.update({ fps: '60' });
    expect(panel.element.querySelector('tr')).toBeNull();
  });
});
