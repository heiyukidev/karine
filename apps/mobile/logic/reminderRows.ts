import { has, omit, values } from 'lodash'
import type { ReminderCadence } from '@karine/task-logic/reminder'
import {
  editReminderRow,
  newReminderDraft,
  planReminderWrite,
  reminderDraftFromCadence,
  type ReminderEdit,
  type ReminderNotify,
  type ReminderRowState,
} from '@karine/task-logic/reminder-chrome'

export type ReminderRowsPorts<Row = ReminderRowState, Payload = ReminderCadence> = {
  create: (payload: Payload) => Promise<string>
  update: (reminderId: string, payload: Payload) => Promise<void>
  remove: (reminderId: string) => Promise<void>
  failed: (text: string) => void
  newKey: () => string
  onLocalChange: (local: Row[]) => void
}

export type ReminderRowWrite<Payload> =
  | { kind: 'hold' }
  | { kind: 'create'; payload: Payload }
  | { kind: 'update'; reminderId: string; payload: Payload }

type NotifyAction = { kind: 'add' | 'noop' | 'blank' }

/** How one owner's rows plan their write, apply an edit, and start blank or from Notify. */
export type ReminderRowKind<Row, Edit, Payload, Notify extends NotifyAction> = {
  plan: (row: Row) => ReminderRowWrite<Payload>
  edit: (row: Row, change: Edit) => Row
  draft: (key: string) => Row
  /** The prefilled row for a Notify `add` action. */
  notifyDraft: (key: string, action: Extract<Notify, { kind: 'add' }>) => Row
}

export const cadenceRowKind: ReminderRowKind<ReminderRowState, ReminderEdit, ReminderCadence, ReminderNotify> = {
  plan: (row) => {
    const write = planReminderWrite(row)
    if (write.kind === 'hold') return write
    return write.kind === 'create'
      ? { kind: 'create', payload: write.cadence }
      : { kind: 'update', reminderId: write.reminderId, payload: write.cadence }
  },
  edit: (row, change) => editReminderRow(row, change).row,
  draft: newReminderDraft,
  notifyDraft: (key, action) => reminderDraftFromCadence(key, action.cadence),
}

export type ReminderRows<Row = ReminderRowState, Edit = ReminderEdit, Notify extends NotifyAction = ReminderNotify> = {
  edit: (row: Row, change: Edit) => void
  /** Returns the blank row's key so the screen can open its picker. */
  addBlankRow: () => string
  /** Returns the blank row's key when Notify opened one. */
  notify: (action: Notify) => string | null
  removeRow: (row: Row) => Promise<void>
}

type RowIdentity = { key: string; reminderId: string | null }

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Unsaved and in-flight Reminder rows for one owner; mirrors web `useReminderRowSync`. */
export function createReminderRows<
  Row extends RowIdentity = ReminderRowState,
  Edit = ReminderEdit,
  Payload = ReminderCadence,
  Notify extends NotifyAction = ReminderNotify,
>(
  ports: ReminderRowsPorts<Row, Payload>,
  kind: ReminderRowKind<Row, Edit, Payload, Notify> = cadenceRowKind as unknown as ReminderRowKind<
    Row,
    Edit,
    Payload,
    Notify
  >,
): ReminderRows<Row, Edit, Notify> {
  let local: Record<string, Row> = {}
  const inFlight = new Set<string>()

  const setLocal = (next: Record<string, Row>) => {
    local = next
    ports.onLocalChange(values(local))
  }

  const dropLocal = (key: string) => setLocal(omit(local, key))

  const syncRow = async (row: Row): Promise<void> => {
    setLocal({ ...local, [row.key]: row })
    // The write already running re-syncs whatever this row holds when it settles.
    if (inFlight.has(row.key)) return
    const write = kind.plan(row)
    if (write.kind === 'hold') return
    inFlight.add(row.key)
    let reminderId: string
    try {
      if (write.kind === 'create') {
        reminderId = await ports.create(write.payload)
      } else {
        await ports.update(write.reminderId, write.payload)
        reminderId = write.reminderId
      }
    } catch (error) {
      inFlight.delete(row.key)
      if (row.reminderId !== null) dropLocal(row.key)
      ports.failed(errorText(error))
      return
    }
    inFlight.delete(row.key)
    const latest = local[row.key]
    dropLocal(row.key)
    if (latest === row) return
    if (!latest) {
      if (write.kind === 'create') await ports.remove(reminderId).catch((error) => ports.failed(errorText(error)))
      return
    }
    await syncRow({ ...latest, key: reminderId, reminderId })
  }

  const addBlankRow = (): string => {
    const draft = kind.draft(ports.newKey())
    setLocal({ ...local, [draft.key]: draft })
    return draft.key
  }

  return {
    edit: (row, change) => {
      void syncRow(kind.edit(row, change))
    },
    addBlankRow,
    notify: (action) => {
      if (action.kind === 'add')
        void syncRow(kind.notifyDraft(ports.newKey(), action as Extract<Notify, { kind: 'add' }>))
      if (action.kind === 'blank') return addBlankRow()
      return null
    },
    removeRow: async (row) => {
      const wasLocal = has(local, row.key)
      dropLocal(row.key)
      if (row.reminderId === null) return
      try {
        await ports.remove(row.reminderId)
      } catch (error) {
        if (wasLocal) setLocal({ ...local, [row.key]: row })
        ports.failed(errorText(error))
      }
    },
  }
}
