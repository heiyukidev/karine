import type { StagedTaskAttachment } from '@karine/task-logic/attachments'
import type { CaptureCreateInput } from '@karine/task-logic/capture'
import type { ListKind } from '@karine/task-logic/list-kind'
import type { CatchUpDecision, ReviewDecision, ReviewKind } from '@karine/types/catch-up'

import type { EditPendingScope, EditPendingWritePatch } from './pendingWriteCloud'

/**
 * Every change a caller can make to the Device copy. Each one commits locally at once and
 * leaves one Pending write for the drain. The union is closed: each member has one kind in
 * `kinds/`, and an outbox row whose action matches no kind settles as refused.
 */
export type WriteIntent =
  | {
      type: 'createTask'
      create: CaptureCreateInput
      stagedAttachments?: StagedTaskAttachment[]
      /** The sheet's List. Falls back to the Last org Inbox, then a Device copy Inbox. */
      baselineTeamId?: string
    }
  | { type: 'editTask'; taskId: string; patch: EditPendingWritePatch; scope?: EditPendingScope }
  | { type: 'completeTask'; taskId: string; occurrenceDueTime?: number }
  | { type: 'uncompleteTask'; taskId: string; occurrenceDueTime?: number }
  | { type: 'archiveTask'; taskId: string; occurrenceDueTime?: number; archiveAllNext?: boolean }
  | { type: 'unarchiveTask'; taskId: string }
  | { type: 'deleteTask'; taskId: string; occurrenceDueTime?: number; deleteAllNext?: boolean }
  | { type: 'createList'; name: string; pictureUrl?: string }
  | { type: 'editList'; listId: string; patch: { name?: string; pictureUrl?: string; kind?: ListKind } }
  | { type: 'archiveList'; listId: string }
  | { type: 'unarchiveList'; listId: string }
  | { type: 'deleteList'; listId: string }
  | { type: 'createTag'; teamId: string; title: string; color?: string }
  | { type: 'editTag'; tagId: string; patch: { title?: string; color?: string; status?: string } }
  | { type: 'deleteTag'; tagId: string }
  | { type: 'pauseHabit'; taskId: string }
  | { type: 'reenableHabit'; taskId: string }
  | {
      type: 'catchUp'
      taskId: string
      decision: CatchUpDecision | ReviewDecision | string
      timezone: string
      kind?: ReviewKind
      /** Local day `YYYY-MM-DD` for `pickDate`. */
      date?: string
      /** Local start-of-today ms for Today (`do`). */
      startOfTodayMs?: number
    }

export type IntentType = WriteIntent['type']

export type IntentOf<T extends IntentType> = Extract<WriteIntent, { type: T }>

/** Why a write did not commit. Nothing reached the Device copy or the outbox. */
export type WriteRefusalReason = 'forbidden' | 'scope_needed' | 'idle' | 'no-team' | 'no-org' | 'attachment-invalid'

/** `id` is the Create id for a create. A local drop (ADR-0008) is still ok. */
export type WriteResult = { ok: true; id?: string } | { ok: false; reason: WriteRefusalReason; message?: string }

/** An outbox row whose action no intent produces. It is refused, never sent. */
export type UnrecognizedWrite = { type: 'unrecognized'; action: string; targetKind: string; targetId: string }
