import { config } from 'dotenv'
config({
  path: process.env.NODE_ENV === 'production' ? undefined : '.env.local',
})

import { __port__ } from './constants'
import * as http from 'http'
import express, { RequestHandler } from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import bodyParser from 'body-parser'
import { clerkMiddleware, getAuth } from '@clerk/express'
import { v4 as uuidv4 } from 'uuid'
import { get, pick } from 'lodash'
import { MyRequest } from './types'
import { getLogContext } from './modules/request-log-context'
import { convexUsers } from './modules/convex'
import mainRouter from './routes/main.router'
import initCron from './cron'
import logger from './modules/logger'
import { identifyUser, shutdownPosthog } from './modules/posthog'

// eslint-disable-next-line @typescript-eslint/no-require-imports -- package.json at runtime
const pkg = require('../package.json')

const SERVICE = process.env.SERVICE_NAME || 'karine-api'
const ENV = process.env.NODE_ENV || 'development'
const VERSION = pkg.version || '0.0.0'

async function main() {
  initCron()

  const app = express()

  app.use(
    cors({
      origin: '*',
      preflightContinue: false,
    }),
  )

  const attachRequestContext: RequestHandler = (req, res, next) => {
    const r = req as MyRequest
    const requestId = uuidv4()
    const startTime = Date.now()

    r.ctx = { requestId, startTime }

    const emitCanonicalLog = (outcome: 'success' | 'error' | 'aborted') => {
      const durationMs = Date.now() - startTime
      const statusCode = res.statusCode

      logger.info('http_request', {
        ...getLogContext(r),
        event: 'http_request',
        request_id: requestId,
        method: r.method,
        path: r.path,
        status_code: statusCode,
        duration_ms: durationMs,
        outcome,
        user_id: get(r, 'user._id', undefined),
        org_id: get(r, 'params.orgId', undefined),
        team_id: get(r, 'params.teamId', undefined),
        user_agent: r.get('user-agent'),
        ip: r.ip,
        service: SERVICE,
        env: ENV,
        version: VERSION,
      })
    }

    let finished = false

    res.on('finish', () => {
      finished = true
      const outcome = res.statusCode >= 400 ? 'error' : 'success'
      emitCanonicalLog(outcome)
    })

    res.on('close', () => {
      if (!finished) {
        emitCanonicalLog('aborted')
      }
    })

    next()
  }

  app.use(attachRequestContext)

  app.use(cookieParser())
  app.use(
    bodyParser.json({
      verify: (req: http.IncomingMessage, _res: http.ServerResponse, buf: Buffer) => {
        ;(req as MyRequest).rawBody = buf
      },
    }),
  )
  app.use(bodyParser.urlencoded({ extended: true }))

  app.get('/', (_req, res) => {
    res.status(200).json({
      service: SERVICE,
      env: ENV,
      version: VERSION,
      status: 'ok',
    })
  })

  app.use(clerkMiddleware())

  const attachConvexUser: RequestHandler = async (req, res, next) => {
    const r = req as MyRequest
    const auth = getAuth(r)
    if (auth?.userId) {
      try {
        const result = await convexUsers.getByClerkIdStatus(auth.userId)

        if (result.status === 'unavailable') {
          res.status(503).json({ errors: [{ msg: 'Convex unavailable', code: '503' }] })
          return
        }

        if (result.status === 'ok') {
          r.user = {
            _id: result.data._id,
            id: result.data._id,
            ...pick(result.data, [
              'clerkId',
              'firstName',
              'lastName',
              'email',
              'isActive',
              'isBlocked',
              'isEmailValid',
              'isAgreeingToTermsOfService',
              'subscriptionEndAt',
              'pictureUrl',
            ]),
          } as any

          identifyUser(result.data._id, {
            email: result.data.email,
            firstName: result.data.firstName,
            lastName: result.data.lastName,
          })
        }
      } catch (err) {
        logger.error('Convex user lookup failed unexpectedly', {
          event: 'convex_user_lookup_failed',
          clerkId: auth.userId,
          error: get(err, 'message', 'unknown'),
        })
        res.status(503).json({ errors: [{ msg: 'Convex unavailable', code: '503' }] })
        return
      }
    }
    next()
  }

  app.use(attachConvexUser)

  app.use(mainRouter)

  const handleError: express.ErrorRequestHandler = (err, req, res, _next) => {
    const httpErr = err as Error & { statusCode?: number }
    const statusCode = httpErr.statusCode || 500
    const r = req as MyRequest
    const requestId = get(r, 'ctx.requestId', 'unknown')

    logger.error(httpErr.message, {
      ...getLogContext(r),
      event: 'unhandled_error',
      request_id: requestId,
      method: r.method,
      path: r.path,
      status_code: statusCode,
      error_name: httpErr.name,
      stack: httpErr.stack,
      service: SERVICE,
      env: ENV,
      version: VERSION,
    })

    if (!res.headersSent) {
      res.status(statusCode).json({
        error: statusCode >= 500 ? 'Internal Server Error' : httpErr.message,
        request_id: requestId,
      })
    }
  }

  app.use(handleError)

  app.listen(__port__ || 4000, () => {
    logger.info(`app is listening on port ${__port__ || 4000}`, {
      event: 'server_start',
      port: __port__ || 4000,
      service: SERVICE,
      env: ENV,
      version: VERSION,
    })
  })

  const gracefulShutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully`, {
      event: 'shutdown',
      signal,
      service: SERVICE,
    })
    await shutdownPosthog()
    process.exit(0)
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
  process.on('SIGINT', () => gracefulShutdown('SIGINT'))

  process.on('unhandledRejection', (reason, p) => {
    logger.error('Unhandled Rejection', {
      event: 'unhandled_rejection',
      reason: reason instanceof Error ? { message: reason.message, stack: reason.stack } : reason,
      promise: String(p),
      service: SERVICE,
    })
  })

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught Exception', {
      event: 'uncaught_exception',
      error_name: err.name,
      error_message: err.message,
      stack: err.stack,
      service: SERVICE,
    })
  })
}

main()
