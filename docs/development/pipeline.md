# Development Pipeline

## Environment

- Node.js >= 26 (via mise)
- pnpm as package manager
- TypeScript strict mode

## Code Quality Gates

```
pnpm typecheck     # No type errors
pnpm lint          # No linting errors
pnpm test          # All tests passing
pnpm build         # Production build succeeds
```

## Testing Strategy

- **Unit tests**: Vitest for pure logic (math, config, physics math, narrative logic)
- **Integration tests**: Vitest with jsdom for persistence, app state
- **E2E tests**: Playwright for UI flow, canvas rendering

## CI (Future)

GitHub Actions workflow will run typecheck, lint, test, and e2e on merge.
