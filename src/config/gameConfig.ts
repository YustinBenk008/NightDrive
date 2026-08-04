export interface GameConfig {
  readonly debug: {
    readonly enabled: boolean;
    readonly showFps: boolean;
    readonly showPhysics: boolean;
    readonly unlockAllStories: boolean;
  };
  readonly rendering: {
    readonly profile: 'low' | 'medium' | 'high' | 'auto';
    readonly targetFps: number;
    readonly minFps: number;
  };
  readonly audio: {
    readonly masterVolume: number;
  };
}

export const defaultGameConfig: GameConfig = {
  debug: {
    enabled: import.meta.env.DEV,
    showFps: false,
    showPhysics: false,
    unlockAllStories: false,
  },
  rendering: {
    profile: 'auto',
    targetFps: 60,
    minFps: 30,
  },
  audio: {
    masterVolume: 0.8,
  },
};
