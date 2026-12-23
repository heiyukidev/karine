import {
  attachmentSubmitErrorMessage,
  attachmentValidationSubmitCode,
  uploadAttachmentFile,
  validateStagedAttachmentCandidate,
  type StagedTaskAttachment,
} from '@karine/task-logic/attachments'
import { resolveCaptureComposeTeamId, type CaptureCreateInput } from '@karine/task-logic/capture'
import { findInboxTeam, type InboxTeamLike } from '@karine/task-logic/inbox'
import { Priority, TaskStatus } from '@karine/types'
import { assign, compact, find, get, isArray, isEmpty, isPlainObject, map, trim } from 'lodash'

import type { DeviceCopyRecord, LastOrg } from '../deviceCopyStore'
import type { CreatePendingWriteArgs } from '../pendingWriteCloud'
import { defined, defineKind, parsedPayload, settleCreate, type Row } from './kind'

type CreatePayload = {
  createId: string
  create: CaptureCreateInput & { attachmentStorageIds?: string[] }
  stagedAttachments: StagedTaskAttachment[]
}

const NO_TEAM_MESSAGE = 'Choose a list before saving this task.'

const parseCreate = (payload: Row | null): CreatePayload | null => {
  const create = get(payload, 'create')
  if (!isPlainObject(create)) return null
  const staged = get(payload, 'stagedAttachments')
  return {
    createId: trim(String(get(payload, 'createId') ?? '')),
    create: create as CreatePayload['create'],
    stagedAttachments: isArray(staged) ? (staged as StagedTaskAttachment[]) : [],
  }
}

function inboxTeamIdFromLists(lists: DeviceCopyRecord[] | undefined, orgId: string): string {
  if (orgId === '') return ''
  const teams = compact(
    map(lists ?? [], (record): InboxTeamLike | null => {
      try {
        const payload = JSON.parse(record.payload) as { isDeletable?: boolean; _id?: string }
        const id = trim(String(get(payload, '_id') || record.id))
        if (id === '') return null
        return { _id: id, isDeletable: get(payload, 'isDeletable'), orgId }
      } catch {
        return null
      }
    }),
  )
  return trim(findInboxTeam(teams, { orgId })?._id ?? '')
}

/** The Last org's Inbox when the capture is in that org, else the Device copy's Inbox List. */
function inboxFallback(orgId: string, lastOrg: LastOrg | null, lists: DeviceCopyRecord[] | undefined): string {
  const lastOrgInbox = lastOrg && trim(lastOrg.orgId) === orgId && orgId !== '' ? trim(lastOrg.inboxTeamId ?? '') : ''
  return resolveCaptureComposeTeamId(lastOrgInbox, inboxTeamIdFromLists(lists, orgId))
}

function taskRow(createId: string, userId: string, create: CaptureCreateInput, now: number): Row {
  return assign(
    {
      id: createId,
      _id: createId,
      title: create.title,
      teamId: create.teamId,
      ownerId: userId,
      status: TaskStatus.active,
      priority: create.priority ?? Priority.Neutral,
      createdAt: now,
    },
    create.description !== undefined ? { description: create.description } : {},
    create.tagIds !== undefined ? { tagIds: create.tagIds } : {},
    create.dueTime !== undefined ? { dueTime: create.dueTime } : {},
    create.recurrence !== undefined ? { recurrence: create.recurrence } : {},
  )
}

/** A Capture. Its Create id row lands on the copy at once; the server's id replaces it on accept. */
export const createTask = defineKind({
  action: 'create',
  targetKind: 'task',
  intent: 'createTask',
  idRefs: ['create.teamId', 'create.tagIds[]', 'baselineTeamId'],

  commit: (ctx, intent) => {
    const stagedAttachments = intent.stagedAttachments ?? []
    const title = trim(get(intent.create, 'title', ''))
    if (title === '' && isEmpty(stagedAttachments)) return { ok: false, reason: 'idle' }
    const invalid = find(
      map(stagedAttachments, (attachment, index) => validateStagedAttachmentCandidate(index, attachment)),
      (error) => error != null,
    )
    if (invalid) {
      return {
        ok: false,
        reason: 'attachment-invalid',
        message: attachmentSubmitErrorMessage(new Error(attachmentValidationSubmitCode(invalid))),
      }
    }
    const { store, userId, orgId } = ctx
    const copy = userId !== '' && orgId !== '' ? store.getDeviceCopy({ userId, orgId }) : null
    const lastOrg = userId !== '' ? store.getLastOrg({ userId }) : null
    const teamId = resolveCaptureComposeTeamId(
      get(intent.create, 'teamId'),
      intent.baselineTeamId,
      inboxFallback(orgId, lastOrg, copy?.lists),
    )
    if (teamId === '' || userId === '' || orgId === '') {
      return { ok: false, reason: 'no-team', message: NO_TEAM_MESSAGE }
    }
    const createId = ctx.newCreateId()
    const create = assign({}, intent.create, { title, teamId })
    store.upsertDeviceCopyTask({
      userId,
      orgId,
      loadedAt: ctx.now,
      record: { id: createId, payload: JSON.stringify(taskRow(createId, userId, create, ctx.now)) },
    })
    store.enqueuePendingWrite({
      id: `pending:${createId}`,
      userId,
      orgId,
      targetKind: 'task',
      targetId: createId,
      action: 'create',
      payload: JSON.stringify({ createId, create, stagedAttachments }),
      createdAt: ctx.now,
      status: 'pending',
    })
    return { ok: true, id: createId }
  },

  intentOf: (write) => {
    const parsed = parseCreate(parsedPayload(write))
    if (!parsed) return null
    const staged = get(parsedPayload(write), 'stagedAttachments')
    return defined({
      type: 'createTask' as const,
      create: parsed.create,
      stagedAttachments: isArray(staged) && staged.length > 0 ? (staged as StagedTaskAttachment[]) : undefined,
    })
  },

  decode: (write): CreatePendingWriteArgs | null => {
    const parsed = parseCreate(parsedPayload(write))
    if (!parsed) return null
    const createId = trim(parsed.createId || write.targetId)
    const teamId = trim(get(parsed.create, 'teamId', ''))
    if (createId === '' || teamId === '') return null
    const attachmentStorageIds = parsed.create.attachmentStorageIds
    return assign(
      { title: get(parsed.create, 'title', ''), teamId, createId },
      defined({
        description: parsed.create.description,
        tagIds: parsed.create.tagIds,
        priority: parsed.create.priority,
        dueTime: parsed.create.dueTime,
        timezone: get(parsed.create, 'timezone') as string | undefined,
        recurrence: parsed.create.recurrence,
        attachmentStorageIds:
          isArray(attachmentStorageIds) && attachmentStorageIds.length > 0 ? attachmentStorageIds : undefined,
      }),
    )
  },
  send: (server, args) => server.createTask(args),
  settle: settleCreate,

  /** Staged files upload before the create, and their storage ids replace them in the payload. */
  prepare: async (write, server) => {
    const parsed = parseCreate(parsedPayload(write))
    if (!parsed) throw new Error('Pending create payload is unreadable')
    if (parsed.stagedAttachments.length === 0) return write
    const ports = {
      generateUrl: () => server.generateUploadUrl(),
      fetch: server.putAttachment,
      register: server.registerAttachment,
    }
    const uploadedIds = await Promise.all(map(parsed.stagedAttachments, (file) => uploadAttachmentFile(ports, file)))
    const already = parsed.create.attachmentStorageIds ?? []
    const next = assign({}, parsed, {
      stagedAttachments: [],
      create: assign({}, parsed.create, { attachmentStorageIds: [...already, ...uploadedIds] }),
    })
    return assign({}, write, { payload: JSON.stringify(next) })
  },
})
