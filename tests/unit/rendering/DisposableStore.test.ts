import { describe, it, expect } from 'vitest';
import { DisposableStore } from '@/rendering/lifecycle/DisposableStore';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

describe('DisposableStore', () => {
  it('should track and call dispose on added disposables', () => {
    let disposed = false;
    const d: IDisposable = {
      dispose: () => {
        disposed = true;
      },
    };
    const store = new DisposableStore();

    store.add(d);
    expect(disposed).toBe(false);

    store.dispose();
    expect(disposed).toBe(true);
  });

  it('should call callback disposals', () => {
    let called = false;
    const store = new DisposableStore();
    store.addCallback(() => {
      called = true;
    });
    store.dispose();
    expect(called).toBe(true);
  });

  it('should immediately dispose if store is already disposed', () => {
    const store = new DisposableStore();
    store.dispose();

    let disposed = false;
    const d: IDisposable = {
      dispose: () => {
        disposed = true;
      },
    };
    store.add(d);
    expect(disposed).toBe(true);
  });

  it('should mark as disposed', () => {
    const store = new DisposableStore();
    expect(store.isDisposed).toBe(false);
    store.dispose();
    expect(store.isDisposed).toBe(true);
  });

  it('should not call dispose twice on same disposable', () => {
    let count = 0;
    const d: IDisposable = {
      dispose: () => {
        count++;
      },
    };
    const store = new DisposableStore();
    store.add(d);
    store.dispose();
    store.dispose();
    expect(count).toBe(1);
  });
});
