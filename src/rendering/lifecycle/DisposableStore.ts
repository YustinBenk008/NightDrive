export interface IDisposable {
  dispose(): void;
}

export class DisposableStore implements IDisposable {
  private disposables: IDisposable[] = [];
  private callbacks: (() => void)[] = [];
  private disposed = false;

  add(disposable: IDisposable): void {
    if (this.disposed) {
      disposable.dispose();
      return;
    }
    this.disposables.push(disposable);
  }

  addCallback(callback: () => void): void {
    if (this.disposed) {
      callback();
      return;
    }
    this.callbacks.push(callback);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch (error: unknown) {
        console.error('[DisposableStore] Error during disposal:', error);
      }
    }

    for (const callback of this.callbacks) {
      try {
        callback();
      } catch (error: unknown) {
        console.error('[DisposableStore] Error during callback:', error);
      }
    }

    this.disposables = [];
    this.callbacks = [];
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
}
