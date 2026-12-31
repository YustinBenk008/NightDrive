import { GameApplication } from '@/app/GameApplication';
import type { GameAppOptions } from '@/app/GameApplication';
import { ErrorScreen } from '@/ui/ErrorScreen';
import '@/ui/styles.css';

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required element #${id} not found`);
  }
  return el as T;
}

async function bootstrap(): Promise<void> {
  const canvas = getRequiredElement<HTMLCanvasElement>('game-canvas');
  const loadingEl = getRequiredElement<HTMLDivElement>('loading-screen');
  const errorEl = getRequiredElement<HTMLDivElement>('error-screen');

  const options: GameAppOptions = {
    canvas,
    loadingEl,
    errorEl,
    audioContainers: {
      hud: getRequiredElement<HTMLElement>('hud'),
      unlock: getRequiredElement<HTMLElement>('audio-unlock'),
      subtitles: getRequiredElement<HTMLElement>('subtitles'),
      settings: getRequiredElement<HTMLElement>('audio-settings'),
      audioDebug: getRequiredElement<HTMLElement>('audio-debug'),
    },
    gameplayContainers: {
      hud: getRequiredElement<HTMLElement>('gameplay-hud'),
      gameOver: getRequiredElement<HTMLElement>('game-over'),
    },
  };

  const app = new GameApplication(options);

  // Register the HMR teardown BEFORE initialization so it always runs, even if
  // bootstrapping fails partway through. GameApplication.dispose() is safe to
  // call on a partially-initialized instance and never throws on double calls.
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      app.dispose();
    });
  }

  try {
    await app.initialize();
    console.warn('[NightDrive] Application initialized successfully');
  } catch (error: unknown) {
    // Release any partially-initialized resources before surfacing the error,
    // so a failed load never leaks the engine/scene/physics loop on reload.
    app.dispose();
    const msg = error instanceof Error ? error.message : String(error);
    console.error('[NightDrive] Bootstrap failed:', msg);
    new ErrorScreen(errorEl).show(msg);
    throw error;
  }
}

bootstrap().catch((error: unknown) => {
  console.error('Failed to initialize NightDrive:', error);
});
