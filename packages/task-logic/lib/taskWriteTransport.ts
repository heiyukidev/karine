import { get } from 'lodash'
import type { CaptureCreateInput } from './captureCreatePolicy'
import type { EditSaveMutationArgs, EditSaveResponse } from './task-edit-persist/impl'

/**
 * Held / shared-local commit stays closed until both are true:
 * Convex create remembers a Create id, and the shared pending-write package can run in the browser.
 * sharedPendingWritePackage remains false so sharedLocalCommit stays unconstructible.
 */
export const webWriteHeldGates = {
  convexCreateId: true,
  sharedPendingWritePackage: false,
} as const

export const webWriteHeldReady = webWriteHeldGates.convexCreateId && webWriteHeldGates.sharedPendingWritePackage

export const WEB_WRITE_HELD_BLOCKED = 'Web stays online-direct until Convex Create-id and the shared package are ready.'

export class WebWriteHeldBlocked extends Error {
  constructor() {
    super(WEB_WRITE_HELD_BLOCKED)
    this.name = 'WebWriteHeldBlocked'
  }
}

export type OnlineCreate = (input: CaptureCreateInput) => Promise<unknown>

export type OnlineUpdate = (args: EditSaveMutationArgs) => Promise<EditSaveResponse | null>

export type BrowserWriteJournalEntry = { kind: 'create' | 'edit'; id: string }

/** Optional browser note of a write that already settled on the server. Not a list read. */
export type BrowserWriteJournal = {
  record: (entry: BrowserWriteJournalEntry) => Promise<void> | void
}

export type SharedLocalCommitPort = {
  commit: (input: CaptureCreateInput) => Promise<{ id: string }>
}

type OnlineConvexBackend = {
  kind: 'onlineConvex'
  create: OnlineCreate
  update: OnlineUpdate
  journal?: BrowserWriteJournal
}

type SharedLocalCommitBackend = {
  kind: 'sharedLocalCommit'
  commit: SharedLocalCommitPort
}

export type TaskWriteBackend =
  | OnlineConvexBackend
  | (typeof webWriteHeldReady extends true ? SharedLocalCommitBackend : never)

type HeldBackendClosed = Extract<TaskWriteBackend, { kind: 'sharedLocalCommit' }> extends never ? true : never
const heldBackendClosed: HeldBackendClosed = true
void heldBackendClosed

export type TaskWriteTransport = {
  createTitleOnly: (input: CaptureCreateInput) => Promise<{ id: string }>
  persistEdit: OnlineUpdate
}

type LiveHost = {
  mode: 'live'
  create: OnlineCreate
  update: OnlineUpdate
  journal?: BrowserWriteJournal
}

const taskIdFromRow = (row: unknown): string => {
  const id = get(row, 'id') || get(row, '_id')
  return typeof id === 'string' ? id : ''
}

const recordJournal = async (
  journal: BrowserWriteJournal | undefined,
  entry: BrowserWriteJournalEntry,
): Promise<void> => {
  if (!journal) return
  await journal.record(entry)
}

const createTaskWriteLane = (host: LiveHost): TaskWriteTransport => ({
  createTitleOnly: async (input) => {
    const created = await host.create(input)
    const id = taskIdFromRow(created)
    if (id === '') throw new Error('Create did not return a task id')
    await recordJournal(host.journal, { kind: 'create', id })
    return { id }
  },
  persistEdit: async (args) => {
    const updated = await host.update(args)
    const taskId = get(args, 'taskId')
    if (typeof taskId === 'string' && taskId !== '') {
      await recordJournal(host.journal, { kind: 'edit', id: taskId })
    }
    return updated
  },
})

export const createTaskWriteTransport = (backend: TaskWriteBackend): TaskWriteTransport => {
  const kind = get(backend, 'kind') as string
  if (kind !== 'onlineConvex') throw new WebWriteHeldBlocked()
  return createTaskWriteLane({
    mode: 'live',
    create: backend.create,
    update: backend.update,
    journal: backend.journal,
  })
}
