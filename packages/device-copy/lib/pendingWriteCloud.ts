import type { ListKind } from '@karine/task-logic/list-kind'

/**
 * The server's side of the drain: one method per Convex mutation a Pending write sends, plus
 * online state and attachment upload. Production binds each method to one Convex mutation.
 * A kind in `kinds/` names the method it calls and builds its args from the stored row.
 */
export type TaskServer = {
  subscribeOnline: (onChange: (online: boolean) => void) => () => void
  createTask: (args: CreatePendingWriteArgs) => Promise<{ _id?: string } | null>
  updateTask: (args: EditPendingWriteArgs) => Promise<unknown>
  deleteTask: (args: DeletePendingWriteArgs) => Promise<unknown>
  completeTask: (args: NamedStatusPendingWriteArgs) => Promise<unknown>
  archiveTask: (args: NamedStatusPendingWriteArgs) => Promise<unknown>
  unarchiveTask: (args: { taskId: string }) => Promise<unknown>
  uncompleteTask: (args: NamedStatusPendingWriteArgs) => Promise<unknown>
  pauseHabit: (args: { taskId: string }) => Promise<unknown>
  reenableHabit: (args: { taskId: string }) => Promise<unknown>
  applyCatchUp: (args: CatchUpPendingWriteArgs) => Promise<unknown>
  createList: (args: ListCreatePendingWriteArgs) => Promise<{ _id?: string } | null>
  updateList: (args: ListEditPendingWriteArgs) => Promise<unknown>
  archiveList: (args: { teamId: string }) => Promise<unknown>
  unarchiveList: (args: { teamId: string }) => Promise<unknown>
  deleteList: (args: { teamId: string }) => Promise<unknown>
  createTag: (args: TagCreatePendingWriteArgs) => Promise<{ _id?: string; createId?: string } | null>
  updateTag: (args: TagEditPendingWriteArgs) => Promise<unknown>
  deleteTag: (args: { tagId: string }) => Promise<unknown>
  generateUploadUrl: () => Promise<string>
  putAttachment: (
    url: string,
    init: {
      method: 'POST'
      headers: { 'Content-Type': string }
      body: { uri: string; type: string; name: string }
    },
  ) => Promise<{ ok: boolean; json: () => Promise<unknown> }>
  registerAttachment: (args: {
    storageId: string
    contentType: string
    fileName: string
    sizeBytes: number
  }) => Promise<unknown>
}

export type CreatePendingWriteArgs = {
  title: string
  teamId: string
  createId: string
  description?: string
  tagIds?: string[]
  priority?: string
  dueTime?: number
  timezone?: string
  recurrence?: {
    rrule: string
    timezone: string
    isActive: boolean
  }
  attachmentStorageIds?: string[]
}

export type DeletePendingWriteArgs = {
  taskId: string
  deleteAllNext?: boolean
  occurrenceDueTime?: number
}

export type EditPendingScope = 'thisOccurrence' | 'following'

export type EditPendingWritePatch = {
  title?: string
  description?: string
  tagIds?: string[]
  priority?: string
  teamId?: string
  dueTime?: number | null
  recurrence?: {
    rrule: string
    timezone: string
    isActive: boolean
    exceptionOccurrences?: number[]
    endAt?: number
    previousTaskId?: string
    rootTaskId?: string
  } | null
}

export type EditPendingWriteArgs = EditPendingWritePatch & {
  taskId: string
  updateAllNext?: boolean
}

export type NamedStatusPendingWriteArgs = {
  taskId: string
  occurrenceDueTime?: number
  archiveAllNext?: boolean
}

export type ListCreatePendingWriteArgs = {
  name: string
  orgId: string
  createId: string
  pictureUrl?: string
}

export type TagCreatePendingWriteArgs = {
  title: string
  teamId: string
  createId: string
  color?: string
}

export type ListEditPendingWriteArgs = {
  teamId: string
  name?: string
  pictureUrl?: string
  kind?: ListKind
}

export type TagEditPendingWriteArgs = {
  tagId: string
  title?: string
  color?: string
  status?: string
}

/** A Review Decision Pending write. Writes queued before Review carry no `kind`: Start the day. */
export type CatchUpPendingWriteArgs = {
  orgId: string
  decision: string
  taskId: string
  timezone: string
  kind: string
  date?: string
}
