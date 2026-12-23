import { assign, get, omit } from 'lodash'
import { MyRequest } from '../types'

const RESERVED_LOG_FIELDS = [
  'event',
  'request_id',
  'method',
  'path',
  'status_code',
  'duration_ms',
  'outcome',
  'user_id',
  'user_agent',
  'ip',
  'service',
  'env',
  'version',
  'error_name',
  'stack',
] as const

export const setLogContext = (req: MyRequest, fields: Record<string, unknown>) => {
  if (!req.ctx) return
  const existing = req.ctx.logContext || {}
  req.ctx.logContext = assign({}, existing, omit(fields, RESERVED_LOG_FIELDS))
}

export const getLogContext = (req: MyRequest): Record<string, unknown> =>
  get(req, 'ctx.logContext', {}) as Record<string, unknown>
