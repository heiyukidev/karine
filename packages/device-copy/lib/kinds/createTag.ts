import { DEFAULT_TAG_COLOR } from '@karine/task-logic/title-tags'
import { assign, get, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { TagCreatePendingWriteArgs } from '../pendingWriteCloud'
import { NO_ORG_MESSAGE } from './catalog'
import { defined, defineKind, parsedPayload, stringOrUndefined, type Settlement } from './kind'

const NO_TEAM_MESSAGE = 'Choose a list before saving this tag.'

const decode = (write: PendingWriteRecord): TagCreatePendingWriteArgs | null => {
  const parsed = parsedPayload(write)
  if (!parsed) return null
  const createId = trim(trim(String(get(parsed, 'createId') ?? '')) || write.targetId)
  const teamId = trim(String(get(parsed, 'teamId') ?? ''))
  const title = trim(String(get(parsed, 'title') ?? ''))
  if (createId === '' || teamId === '' || title === '') return null
  return assign({ title, teamId, createId }, defined({ color: stringOrUndefined(get(parsed, 'color')) }))
}

/** The server's Tag, found by its Create id or, when another device made it first, by title (ADR-0011). */
const settle = (answer: unknown, args: TagCreatePendingWriteArgs): Settlement => {
  const serverId = trim(String(get(answer, '_id') ?? ''))
  if (serverId === '') return 'refused'
  const returnedCreateId = trim(String(get(answer, 'createId') ?? ''))
  return {
    status: 'accepted',
    serverId,
    acceptKind: returnedCreateId === args.createId ? 'createId' : 'titleMatch',
  }
}

/** Offline Tag create on one List. The Tag row lands under its Create id at once. */
export const createTag = defineKind({
  action: 'create',
  targetKind: 'tag',
  intent: 'createTag',
  idRefs: ['teamId'],

  commit: (ctx, intent) => {
    const title = trim(intent.title)
    const teamId = trim(intent.teamId)
    if (title === '') return { ok: false, reason: 'idle' }
    if (teamId === '') return { ok: false, reason: 'no-team', message: NO_TEAM_MESSAGE }
    if (ctx.userId === '' || ctx.orgId === '') return { ok: false, reason: 'no-org', message: NO_ORG_MESSAGE }
    const createId = ctx.newCreateId()
    const color = trim(intent.color ?? '') || DEFAULT_TAG_COLOR
    ctx.store.upsertDeviceCopyRecord({
      userId: ctx.userId,
      orgId: ctx.orgId,
      kind: 'tag',
      loadedAt: ctx.now,
      record: {
        id: createId,
        payload: JSON.stringify({
          id: createId,
          _id: createId,
          title,
          color,
          status: 'active',
          ownerId: ctx.userId,
          teamId,
          createdAt: ctx.now,
        }),
      },
    })
    ctx.put({
      id: `pending:tag:${createId}`,
      targetKind: 'tag',
      targetId: createId,
      action: 'create',
      payload: { createId, title, teamId, color },
    })
    return { ok: true, id: createId }
  },

  intentOf: (write) => {
    const args = decode(write)
    return args
      ? defined({ type: 'createTag' as const, teamId: args.teamId, title: args.title, color: args.color })
      : null
  },

  decode,
  send: (server, args) => server.createTag(args),
  settle,
})
