import { describe, it, expect } from 'vitest';
import { describeState, canTransition } from '@/app/ApplicationState';
import type { ApplicationState } from '@/app/ApplicationState';

describe('ApplicationState', () => {
  describe('canTransition', () => {
    it('should allow booting -> loading', () => {
      expect(canTransition('booting', 'loading')).toBe(true);
    });

    it('should allow booting -> error', () => {
      expect(canTransition('booting', 'error')).toBe(true);
    });

    it('should allow booting -> disposed (dispose before init completes)', () => {
      expect(canTransition('booting', 'disposed')).toBe(true);
    });

    it('should allow loading -> disposed (dispose after partial init)', () => {
      expect(canTransition('loading', 'disposed')).toBe(true);
    });

    it('should allow loading -> running', () => {
      expect(canTransition('loading', 'running')).toBe(true);
    });

    it('should allow loading -> error', () => {
      expect(canTransition('loading', 'error')).toBe(true);
    });

    it('should allow running -> error', () => {
      expect(canTransition('running', 'error')).toBe(true);
    });

    it('should allow running -> disposed', () => {
      expect(canTransition('running', 'disposed')).toBe(true);
    });

    it('should disallow loading -> booting', () => {
      expect(canTransition('loading', 'booting')).toBe(false);
    });

    it('should disallow running -> loading', () => {
      expect(canTransition('running', 'loading')).toBe(false);
    });

    it('should disallow disposed -> loading', () => {
      expect(canTransition('disposed', 'loading')).toBe(false);
    });
  });

  describe('describeState', () => {
    it('should return string for each state', () => {
      const states: ApplicationState[] = ['booting', 'loading', 'running', 'error', 'disposed'];
      for (const state of states) {
        const desc = describeState(state);
        expect(typeof desc).toBe('string');
        expect(desc.length).toBeGreaterThan(0);
      }
    });
  });
});
