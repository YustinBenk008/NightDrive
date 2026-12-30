import type { SubtitleConfig } from '@/config/audioConfig';
import type { SubtitleCue } from '@/ui/subtitles/SubtitleCue';

/**
 * Renders the active subtitle cue. Reads appearance from `SubtitleConfig`
 * (text opacity, background opacity, size scale, max width, speaker label) so
 * accessibility settings are applied live without touching the game loop.
 */
export class SubtitleView {
  private readonly container: HTMLElement;
  private readonly speakerEl: HTMLElement;
  private readonly textEl: HTMLElement;
  private currentCueKey = '';

  constructor(container: HTMLElement) {
    this.container = container;
    this.container.innerHTML = `
      <div class="subtitle-inner">
        <span class="subtitle-speaker" data-role="speaker" style="display:none;"></span>
        <span class="subtitle-text" data-role="text"></span>
      </div>
    `;
    const speaker = this.container.querySelector<HTMLElement>('[data-role="speaker"]');
    const text = this.container.querySelector<HTMLElement>('[data-role="text"]');
    if (!speaker || !text) {
      throw new Error('Missing subtitle element');
    }
    this.speakerEl = speaker;
    this.textEl = text;
    this.applyConfig({
      enabled: true,
      sizeScale: 1,
      backgroundOpacity: 0.55,
      speakerEnabled: true,
      maxWidthPx: 900,
      textOpacity: 0.95,
    });
    this.render(null);
  }

  /** Applies appearance settings to the container. */
  applyConfig(config: SubtitleConfig): void {
    this.container.style.setProperty('--subtitle-size', String(config.sizeScale));
    this.container.style.setProperty('--subtitle-bg-opacity', String(config.backgroundOpacity));
    this.container.style.setProperty('--subtitle-text-opacity', String(config.textOpacity));
    this.container.style.setProperty('--subtitle-max-width', `${config.maxWidthPx}px`);
    this.container.style.display = config.enabled ? 'flex' : 'none';
    this.speakerEl.style.display = config.speakerEnabled ? 'inline' : 'none';
  }

  /** Renders a cue (or clears the line). Re-renders only when the cue changed. */
  render(cue: SubtitleCue | null): void {
    const key = cue ? `${cue.id}|${cue.start}` : '';
    if (key === this.currentCueKey) return;
    this.currentCueKey = key;
    if (!cue) {
      this.container.style.display = 'none';
      return;
    }
    this.container.style.display = 'flex';
    this.speakerEl.textContent = cue.speaker ?? '';
    this.speakerEl.style.display = cue.speaker ? 'inline' : 'none';
    this.textEl.textContent = cue.text;
  }

  dispose(): void {
    this.currentCueKey = '';
    this.container.style.display = 'none';
    this.container.innerHTML = '';
  }
}
