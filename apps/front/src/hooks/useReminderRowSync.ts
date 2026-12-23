import { computed, nextTick, shallowRef } from 'vue'
import { has, omit, values } from 'lodash'
import { notify } from '@/lib/toast'
import {
  editReminderRow,
  newReminderDraft,
  planReminderWrite,
  type ReminderEdit,
  type ReminderRowState,
} from '@karine/task-logic/reminder-chrome'
import type { ReminderCadence } from '@karine/task-logic/reminder'

export type ReminderWrites<Payload = ReminderCadence> = {
  create: (payload: Payload) => Promise<string>
  update: (reminderId: string, payload: Payload) => Promise<void>
  remove: (reminderId: string) => Promise<void>
}

export type ReminderRowWrite<Payload> =
  | { kind: 'create'; payload: Payload }
  | { kind: 'update'; reminderId: string; payload: Payload }
  | { kind: 'hold' }

/** How one kind of Reminder row edits, drafts and turns into a write: Habit rows by clock, Task rows by date. */
export type ReminderRowKind<Row extends ReminderRowState, Edit, Payload> = {
  plan: (row: Row) => ReminderRowWrite<Payload>
  edit: (row: Row, change: Edit) => Row
  draft: (key: string) => Row
}

export const cadenceRowKind: ReminderRowKind<ReminderRowState, ReminderEdit, ReminderCadence> = {
  plan: (row) => {
    const write = planReminderWrite(row)
    if (write.kind === 'hold') return write
    return write.kind === 'create'
      ? { kind: 'create', payload: write.cadence }
      : { kind: 'update', reminderId: write.reminderId, payload: write.cadence }
  },
  edit: (row, change) => editReminderRow(row, change).row,
  draft: newReminderDraft,
}

/** Unsaved and in-flight Reminder rows for one owner, written through as each row becomes able to fire. */
export function useReminderRowSync<
  Row extends ReminderRowState = ReminderRowState,
  Edit = ReminderEdit,
  Payload = ReminderCadence,
>(
  { create, update, remove }: ReminderWrites<Payload>,
  kind: ReminderRowKind<Row, Edit, Payload> = cadenceRowKind as unknown as ReminderRowKind<Row, Edit, Payload>,
) {
  const local = shallowRef<Record<string, Row>>({})
  const inFlight = new Set<string>()

  const dropLocal = (key: string) => {
    local.value = omit(local.value, key)
  }

  const failed = (text: string) => notify({ title: 'Reminder not saved', text, type: 'error' })

  const syncRow = async (row: Row): Promise<void> => {
    local.value = { ...local.value, [row.key]: row }
    // The write already running re-syncs whatever this row holds when it settles.
    if (inFlight.has(row.key)) return
    const write = kind.plan(row)
    if (write.kind === 'hold') return
    inFlight.add(row.key)
    let reminderId: string
    try {
      if (write.kind === 'create') {
        reminderId = await create(write.payload)
      } else {
        await update(write.reminderId, write.payload)
        reminderId = write.reminderId
      }
    } catch (error) {
      inFlight.delete(row.key)
      if (row.reminderId !== null) dropLocal(row.key)
      failed(error instanceof Error ? error.message : String(error))
      return
    }
    inFlight.delete(row.key)
    const latest = local.value[row.key]
    dropLocal(row.key)
    if (latest === row) return
    if (!latest) {
      if (write.kind === 'create') await remove(reminderId).catch((error) => failed(String(error)))
      return
    }
    await syncRow({ ...latest, key: reminderId, reminderId })
  }

  const edit = (row: Row, change: Edit) => {
    void syncRow(kind.edit(row, change))
  }

  const focusRowTime = async (key: string) => {
    await nextTick()
    document.querySelector<HTMLInputElement>(`[data-reminder-key="${key}"] input[type="time"]`)?.focus()
  }

  const addBlankRow = () => {
    const draft = kind.draft(crypto.randomUUID())
    local.value = { ...local.value, [draft.key]: draft }
    void focusRowTime(draft.key)
  }

  const removeRow = async (row: Row) => {
    const wasLocal = has(local.value, row.key)
    dropLocal(row.key)
    if (row.reminderId === null) return
    try {
      await remove(row.reminderId)
    } catch (error) {
      if (wasLocal) local.value = { ...local.value, [row.key]: row }
      failed(error instanceof Error ? error.message : String(error))
    }
  }

  return { localRows: computed(() => values(local.value)), syncRow, edit, addBlankRow, removeRow }
}
