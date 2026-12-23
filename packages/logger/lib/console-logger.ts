import lodash from 'lodash'
import { type NpmLogLevel, isLogLevelEnabled, resolveLogLevelFromEnv } from './levels.js'
import { normalizeMetadataError, stringifyMeta } from './normalize-error-meta.js'

export type KarineLogger = {
  readonly level: string
  error: (message: string, meta?: Record<string, unknown>) => void
  warn: (message: string, meta?: Record<string, unknown>) => void
  info: (message: string, meta?: Record<string, unknown>) => void
  http: (message: string, meta?: Record<string, unknown>) => void
  verbose: (message: string, meta?: Record<string, unknown>) => void
  debug: (message: string, meta?: Record<string, unknown>) => void
  silly: (message: string, meta?: Record<string, unknown>) => void
  child: (meta: Record<string, unknown>) => KarineLogger
}

export type CreateConsoleLoggerOptions = {
  /** Minimum level to print. If omitted, uses `LOG_LEVEL` env or `defaultLevel`. */
  level?: string
  defaultLevel?: string
  defaultMeta?: Record<string, unknown>
  /** When true, one JSON object per line (good for Convex / log drains). */
  json?: boolean
}

const CONSOLE_BY_LEVEL: Record<NpmLogLevel, (msg: string, ...args: unknown[]) => void> = {
  error: (...a) => console.error(...a),
  warn: (...a) => console.warn(...a),
  info: (...a) => console.info(...a),
  http: (...a) => console.log(...a),
  verbose: (...a) => console.log(...a),
  debug: (...a) => console.debug(...a),
  silly: (...a) => console.log(...a),
}

function buildLogger(resolvedLevel: string, baseMeta: Record<string, unknown>, useJson: boolean): KarineLogger {
  const emit = (lvl: NpmLogLevel, message: string, meta?: Record<string, unknown>) => {
    if (!isLogLevelEnabled(resolvedLevel, lvl)) return
    const merged = lodash.merge({}, baseMeta, meta) as Record<string, unknown>
    const printer = CONSOLE_BY_LEVEL[lvl]

    if (useJson) {
      const payload: Record<string, unknown> = { level: lvl, message, ...merged }
      if (merged.error && typeof merged.error === 'object') {
        normalizeMetadataError(merged)
        payload.error = merged.error
      }
      printer(JSON.stringify(payload))
      return
    }

    if (lodash.keys(merged).length === 0) {
      printer(message)
      return
    }
    printer(`${message}${stringifyMeta(merged)}`)
  }

  return {
    level: resolvedLevel,
    error: (m, meta) => emit('error', m, meta),
    warn: (m, meta) => emit('warn', m, meta),
    info: (m, meta) => emit('info', m, meta),
    http: (m, meta) => emit('http', m, meta),
    verbose: (m, meta) => emit('verbose', m, meta),
    debug: (m, meta) => emit('debug', m, meta),
    silly: (m, meta) => emit('silly', m, meta),
    child(extraMeta) {
      return buildLogger(resolvedLevel, lodash.merge({}, baseMeta, extraMeta), useJson)
    },
  }
}

/**
 * Lightweight logger with winston-compatible npm levels, for Convex, RN, browsers, and tests.
 * Does not use the winston package (see `@karine/logger/winston` for Node services).
 */
export function createConsoleLogger(opts: CreateConsoleLoggerOptions = {}): KarineLogger {
  const resolvedLevel = resolveLogLevelFromEnv(opts.level, opts.defaultLevel ?? 'info')
  const baseMeta = opts.defaultMeta ?? {}
  const useJson =
    opts.json ??
    (typeof process !== 'undefined' && (process as { env?: { NODE_ENV?: string } }).env?.NODE_ENV === 'production')
  return buildLogger(resolvedLevel, baseMeta, Boolean(useJson))
}
