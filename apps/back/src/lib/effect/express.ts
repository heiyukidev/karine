import { Effect, Exit, Cause, Option } from 'effect'
import { Response } from 'express'
import { get } from 'lodash'
import { MainLive } from './layers'
import { GoogleCalendarApi } from './services/GoogleCalendarApi'
import { GoogleAuthService } from './services/GoogleAuthService'
import { ConvexService } from './services/ConvexService'
import { QStashService } from './services/QStashService'
import { GoogleBackgroundSync } from './services/GoogleBackgroundSync'
import type { MyRequest, MyRequestUser } from '../../types'
import { ValidationError } from './errors'
import logger from '../../modules/logger'

export type MainEffectRequirements =
  | GoogleCalendarApi
  | GoogleAuthService
  | ConvexService
  | QStashService
  | GoogleBackgroundSync

export type RouteErrorOverride = {
  status?: number
  field?: string
  message?: string
}

export type RouteErrorOverrides = Partial<Record<string, RouteErrorOverride>>

export type RouteHandleOptions<E> = {
  context?: Record<string, unknown>
  errorOverrides?: RouteErrorOverrides
  resolveError?: (error: E) => RouteErrorOverride | undefined
}

const tagToStatus: Record<string, number> = {
  GoogleAuthError: 401,
  GoogleNotFoundError: 404,
  GoogleRateLimitError: 429,
  ValidationError: 400,
  ConvexLookupError: 503,
  QStashPublishError: 502,
  WebhookError: 400,
  GoogleGoneError: 410,
  GoogleApiError: 502,
  ClerkApiError: 503,
}

const routeTagToField: Record<string, string> = {
  GoogleAuthError: 'user',
  GoogleNotFoundError: 'calendar',
  ValidationError: 'body',
  ConvexLookupError: 'server',
  QStashPublishError: 'server',
  WebhookError: 'webhook',
  GoogleApiError: 'server',
  ClerkApiError: 'server',
  GoogleRateLimitError: 'server',
  GoogleGoneError: 'server',
}

const resolveRouteHttpFailure = <
  E extends {
    _tag?: string
    message?: string
    reason?: string
    field?: string
  },
>(
  typedError: E,
  options?: RouteHandleOptions<E>,
): { status: number; field: string; message: string } => {
  const tag = get(typedError, '_tag', 'UnknownError') as string
  const fromResolve =
    typedError != null && typeof typedError === 'object' ? options?.resolveError?.(typedError as E) : undefined
  const fromTag = options?.errorOverrides?.[tag]
  const merged: RouteErrorOverride = { ...fromTag, ...fromResolve }

  const status =
    merged.status ??
    (() => {
      if (tag === 'ValidationError') {
        const field = get(typedError, 'field') as string | undefined
        const msg = String(get(typedError, 'message', ''))
        if (field === 'user' && msg === 'Not authenticated') {
          return 401
        }
        if (field === 'user' && msg === 'Forbidden') {
          return 403
        }
        if (field === 'targetTeamId') {
          return 403
        }
        if (field === 'googleAccount') {
          return 404
        }
        if (field === 'calendar' && msg === 'Calendar sync is not active') {
          return 400
        }
      }
      return get(tagToStatus, tag, 500) as number
    })()

  const message = (merged.message ?? get(typedError, 'message', get(typedError, 'reason', tag))) as string

  let field = merged.field
  if (!field) {
    field =
      tag === 'ValidationError'
        ? (get(typedError, 'field', 'body') as string)
        : (get(routeTagToField, tag, 'server') as string)
  }

  return { status, field, message }
}

export const extractAuthUser = (req: MyRequest): Effect.Effect<MyRequestUser, ValidationError> => {
  const user = req.user
  if (!user?.id) {
    return Effect.fail(new ValidationError({ message: 'Not authenticated', field: 'user' }))
  }
  return Effect.succeed(user)
}

export const handleEffectRoute = <
  A,
  E extends {
    _tag?: string
    message?: string
    reason?: string
    field?: string
  },
>(
  effect: Effect.Effect<A, E, MainEffectRequirements>,
  res: Response,
  options?: RouteHandleOptions<E>,
): Promise<void> => {
  const provided = Effect.provide(effect, MainLive)
  const context = options?.context

  return Effect.runPromiseExit(provided).then(
    Exit.match({
      onSuccess: (result) => {
        if (res.headersSent) return
        if (result !== undefined && result !== null) {
          res.status(200).json(result)
        } else {
          res.status(204).end()
        }
      },
      onFailure: (cause) => {
        const maybeError = Cause.findErrorOption(cause)

        if (Option.isSome(maybeError)) {
          const typedError = maybeError.value
          const tag = get(typedError, '_tag', 'UnknownError') as string
          const { status, field, message } = resolveRouteHttpFailure(typedError, options)

          logger.error(`Effect route handler error [${tag}]`, {
            tag,
            status,
            message,
            field,
            ...context,
            error: typedError,
          })

          if (!res.headersSent) {
            res.status(status).json({ errors: [{ field, message }] })
          }
        } else {
          const defect = Cause.squash(cause)
          logger.error('Unexpected Effect route defect', {
            ...context,
            error: defect,
          })

          if (!res.headersSent) {
            res.status(500).json({
              errors: [{ field: 'server', message: 'Internal server error' }],
            })
          }
        }
      },
    }),
  )
}

export const handleEffectRouteAlwaysOk = <E extends { _tag?: string; message?: string }>(
  effect: Effect.Effect<void, E, MainEffectRequirements>,
  res: Response,
  context?: Record<string, unknown>,
): Promise<void> => {
  const provided = Effect.provide(effect, MainLive)

  return Effect.runPromiseExit(provided).then(
    Exit.match({
      onSuccess: () => {
        if (!res.headersSent) {
          res.status(200).send('ok')
        }
      },
      onFailure: (cause) => {
        const maybeError = Cause.findErrorOption(cause)

        if (Option.isSome(maybeError)) {
          const typedError = maybeError.value
          logger.error('Effect route (always ok) typed failure', {
            ...context,
            error: typedError,
          })
        } else {
          logger.error('Effect route (always ok) defect', {
            ...context,
            error: Cause.squash(cause),
          })
        }

        if (!res.headersSent) {
          res.status(200).send('ok')
        }
      },
    }),
  )
}

export const handleEffectRedirect = (
  effect: Effect.Effect<string, never, MainEffectRequirements>,
  res: Response,
  options?: { context?: Record<string, unknown>; defectFallbackUrl: string },
): Promise<void> => {
  const provided = Effect.provide(effect, MainLive)
  const context = options?.context
  const defectFallbackUrl = options?.defectFallbackUrl ?? '/'

  return Effect.runPromiseExit(provided).then(
    Exit.match({
      onSuccess: (url) => {
        if (!res.headersSent) {
          res.redirect(url)
        }
      },
      onFailure: (cause) => {
        const defect = Cause.squash(cause)
        logger.error('Effect redirect defect', {
          ...context,
          error: defect,
        })

        if (!res.headersSent) {
          res.redirect(defectFallbackUrl)
        }
      },
    }),
  )
}

export const handleEffect = <A, E extends { _tag?: string; message?: string; reason?: string }>(
  effect: Effect.Effect<A, E, MainEffectRequirements>,
  res: Response,
  context?: Record<string, unknown>,
): void => {
  const provided = Effect.provide(effect, MainLive)

  Effect.runPromiseExit(provided).then(
    Exit.match({
      onSuccess: (result) => {
        if (res.headersSent) return
        if (result !== undefined && result !== null) {
          res.json(result)
        } else {
          res.status(204).end()
        }
      },
      onFailure: (cause) => {
        const maybeError = Cause.findErrorOption(cause)

        if (Option.isSome(maybeError)) {
          const typedError = maybeError.value
          const tag = get(typedError, '_tag', 'UnknownError') as string
          const status = get(tagToStatus, tag, 500)
          const message = get(typedError, 'message', get(typedError, 'reason', tag)) as string

          logger.error(`Effect handler error [${tag}]`, {
            tag,
            status,
            message,
            ...context,
            error: typedError,
          })

          if (!res.headersSent) {
            res.status(status).json({ error: tag, message })
          }
        } else {
          const defect = Cause.squash(cause)
          logger.error('Unexpected Effect defect', {
            ...context,
            error: defect,
          })

          if (!res.headersSent) {
            res.status(500).json({
              error: 'InternalError',
              message: 'Unexpected server error',
            })
          }
        }
      },
    }),
  )
}
