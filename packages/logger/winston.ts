import { createLogger, format, transports } from 'winston'
import lodash from 'lodash'
import { resolveLogLevelFromEnv } from './lib/levels.js'
import { normalizeMetadataError } from './lib/normalize-error-meta.js'

export type CreateWinstonLoggerOptions = {
  /** Overrides `LOG_LEVEL` / default `info`. */
  level?: string
  defaultLevel?: string
}

/**
 * Winston console logger: JSON in production, readable single-line format in development.
 * Intended for Node services (e.g. `karine.back`).
 */
export function createWinstonLogger(options: CreateWinstonLoggerOptions = {}) {
  const isProduction = typeof process !== 'undefined' && process.env?.NODE_ENV === 'production'

  const jsonFormat = format.combine(
    format.errors({ stack: true }),
    format.timestamp(),
    format.metadata({ fillExcept: ['message', 'level', 'timestamp'] }),
    format.json(),
  )

  const devFormat = format.combine(
    format.errors({ stack: true }),
    format.timestamp(),
    format.metadata({ fillExcept: ['message', 'level', 'timestamp'] }),
    format.printf(({ level, message, timestamp, metadata, stack }) => {
      let output = `${timestamp} [${level.toUpperCase()}]: ${message}`

      const meta = metadata as Record<string, unknown> | undefined
      if (meta && lodash.keys(meta).length > 0) {
        normalizeMetadataError(meta)
        output += ` | ${JSON.stringify(meta)}`
      }

      if (stack) {
        output += `\n${stack}`
      }

      return output
    }),
  )

  const level = resolveLogLevelFromEnv(options.level, options.defaultLevel ?? 'info')

  return createLogger({
    level,
    format: isProduction ? jsonFormat : devFormat,
    transports: [new transports.Console()],
  })
}
