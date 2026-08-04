export type ApplicationState = 'booting' | 'loading' | 'running' | 'error' | 'disposed';

const VALID_TRANSITIONS: Record<ApplicationState, ApplicationState[]> = {
  booting: ['loading', 'error', 'disposed'],
  loading: ['running', 'error', 'disposed'],
  running: ['error', 'disposed'],
  error: ['booting', 'disposed'],
  disposed: ['booting'],
};

export function canTransition(from: ApplicationState, to: ApplicationState): boolean {
  const allowed = VALID_TRANSITIONS[from];
  return allowed !== undefined && allowed.includes(to);
}

export function describeState(state: ApplicationState): string {
  switch (state) {
    case 'booting':
      return 'Starting engine...';
    case 'loading':
      return 'Loading scene...';
    case 'running':
      return 'Running';
    case 'error':
      return 'Error';
    case 'disposed':
      return 'Shut down';
  }
}
