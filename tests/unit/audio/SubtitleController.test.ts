import { describe, expect, it, vi } from 'vitest';
import { AudioConfig } from '@/audio/AudioConfig';
import { SubtitleController } from '@/ui/subtitles/SubtitleController';
import type { SubtitlePresenter } from '@/ui/subtitles/SubtitleController';
import type { SubtitleCue } from '@/ui/subtitles/SubtitleCue';

const cue: SubtitleCue = {
  id: 'cue-1',
  text: 'El motor ronronea.',
  speaker: 'Tú',
  start: 0,
  duration: 3,
  priority: 1,
};

describe('SubtitleController', () => {
  it('renders the active cue when subtitles are enabled', () => {
    const config = new AudioConfig({ subtitle: { ...configDefaults() } });
    const render = vi.fn<(cue: SubtitleCue | null) => void>();
    const presenter: SubtitlePresenter = { render };
    const controller = new SubtitleController(config, presenter);

    const bundle = controller.present(cue);
    expect(bundle.activeCue).toBe(cue);
    expect(render).toHaveBeenCalledWith(cue);
    expect(controller.getActiveCue()).toBe(cue);
  });

  it('hides the cue when subtitles are disabled', () => {
    const config = new AudioConfig({ subtitle: { ...configDefaults(), enabled: false } });
    const render = vi.fn<(cue: SubtitleCue | null) => void>();
    const controller = new SubtitleController(config, { render });

    const bundle = controller.present(cue);
    expect(bundle.activeCue).toBeNull();
    expect(render).toHaveBeenCalledWith(null);
    expect(controller.getActiveCue()).toBeNull();
  });

  it('hides when no cue is active', () => {
    const config = new AudioConfig({ subtitle: { ...configDefaults() } });
    const render = vi.fn<(cue: SubtitleCue | null) => void>();
    const controller = new SubtitleController(config, { render });

    controller.present(null);
    expect(render).toHaveBeenCalledWith(null);
  });
});

function configDefaults(): {
  enabled: boolean;
  sizeScale: number;
  backgroundOpacity: number;
  speakerEnabled: boolean;
  maxWidthPx: number;
  textOpacity: number;
} {
  return {
    enabled: true,
    sizeScale: 1,
    backgroundOpacity: 0.55,
    speakerEnabled: true,
    maxWidthPx: 900,
    textOpacity: 0.95,
  };
}
