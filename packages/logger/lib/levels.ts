import lodash from 'lodash'

/** Matches winston's default npm level ordering (lower number = higher priority). */
export const NPM_LOG_LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  verbose: 4,
  debug: 5,
  silly: 6,
} as const

export type NpmLogLevel = keyof typeof NPM_LOG_LEVELS

export function normalizeLogLevel(level: string): string {
  const k = level.trim().toLowerCase()
  if (k === 'silent') return 'silent'
  if (k in NPM_LOG_LEVELS) return k
  return 'info'
}

/**
 * Reads LOG_LEVEL from `process.env` when present (Node / Convex / some bundlers).
 * Falls back to `defaultLevel` (default `info`).
 */
export function resolveLogLevelFromEnv(
  explicit: string | undefined,
  defaultLevel = 'info',
  envGetter: () => string | undefined = () =>
    typeof process === 'undefined' ? undefined : (lodash.get(process, 'env.LOG_LEVEL') as string | undefined),
): string {
  if (explicit !== undefined && explicit !== '') return normalizeLogLevel(explicit)
  const fromEnv = envGetter()
  if (fromEnv !== undefined && fromEnv !== '') return normalizeLogLevel(fromEnv)
  return normalizeLogLevel(defaultLevel)
}

/** True when `messageLevel` should be emitted for the configured minimum level (winston semantics). */
export function isLogLevelEnabled(configuredLevel: string, messageLevel: NpmLogLevel): boolean {
  const c = normalizeLogLevel(configuredLevel)
  if (c === 'silent') return false
  const cNum = lodash.get(NPM_LOG_LEVELS, c) as number | undefined
  if (cNum === undefined) return NPM_LOG_LEVELS[messageLevel] <= NPM_LOG_LEVELS.info
  return NPM_LOG_LEVELS[messageLevel] <= cNum
}
