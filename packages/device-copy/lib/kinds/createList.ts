import { assign, get, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { ListCreatePendingWriteArgs } from '../pendingWriteCloud'
import { NO_ORG_MESSAGE } from './catalog'
import { defined, defineKind, parsedPayload, settleCreate, stringOrUndefined } from './kind'

const decode = (write: PendingWriteRecord): ListCreatePendingWriteArgs | null => {
  const parsed = parsedPayload(write)
  if (!parsed) return null
  const createId = trim(trim(String(get(parsed, 'createId') ?? '')) || write.targetId)
  const orgId = trim(trim(String(get(parsed, 'orgId') ?? '')) || write.orgId)
  const name = trim(String(get(parsed, 'name') ?? ''))
  if (createId === '' || orgId === '' || name === '') return null
  return assign({ name, orgId, createId }, defined({ pictureUrl: stringOrUndefined(get(parsed, 'pictureUrl')) }))
}

/**
 * Offline List create (ADR-0009). The List row lands under its Create id at once and is
 * always deletable: an Inbox is never made on this path.
 */
export const createList = defineKind({
  action: 'create',
  targetKind: 'list',
  intent: 'createList',
  idRefs: [],

  commit: (ctx, intent) => {
    const name = trim(intent.name)
    if (name === '') return { ok: false, reason: 'idle' }
    if (ctx.userId === '' || ctx.orgId === '') return { ok: false, reason: 'no-org', message: NO_ORG_MESSAGE }
    const createId = ctx.newCreateId()
    const picture = intent.pictureUrl !== undefined ? { pictureUrl: intent.pictureUrl } : {}
    ctx.store.upsertDeviceCopyRecord({
      userId: ctx.userId,
      orgId: ctx.orgId,
      kind: 'list',
      loadedAt: ctx.now,
      record: {
        id: createId,
        payload: JSON.stringify(
          assign(
            {
              id: createId,
              _id: createId,
              name,
              orgId: ctx.orgId,
              isActive: true,
              isDeletable: true,
              memberIds: [ctx.userId],
              ownerIds: [ctx.userId],
              createdAt: ctx.now,
            },
            picture,
          ),
        ),
      },
    })
    ctx.put({
      id: `pending:list:${createId}`,
      targetKind: 'list',
      targetId: createId,
      action: 'create',
      payload: assign({ createId, name, orgId: ctx.orgId }, picture),
    })
    return { ok: true, id: createId }
  },

  intentOf: (write) => {
    const args = decode(write)
    return args ? defined({ type: 'createList' as const, name: args.name, pictureUrl: args.pictureUrl }) : null
  },

  decode,
  send: (server, args) => server.createList(args),
  settle: settleCreate,
})
