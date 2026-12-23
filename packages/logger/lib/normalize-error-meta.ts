import lodash from 'lodash'

export function normalizeMetadataError(metadata: Record<string, unknown>): void {
  const err = metadata.error
  if (err && typeof err === 'object' && 'stack' in err && typeof (err as { stack?: unknown }).stack === 'string') {
    const e = err as Record<string, unknown> & {
      name?: string
      message?: string
      stack: string
    }
    metadata.error = {
      name: e.name,
      message: e.message,
      stack: e.stack,
      ...lodash.omit(e, ['name', 'message', 'stack']),
    }
  }
}

export function stringifyMeta(meta: Record<string, unknown>): string {
  if (lodash.keys(meta).length === 0) return ''
  normalizeMetadataError(meta)
  return ` | ${JSON.stringify(meta)}`
}
