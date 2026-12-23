import { assign, cloneDeep, get } from 'lodash'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'

export type DueDateDraftValues = {
  dueDate: Date
  dueTime: Date
  recurrenceRrule: string | null
  hasDueDate: boolean
}

export type DueDateDraftTarget = {
  read: () => DueDateDraftValues
  apply: (next: DueDateDraftValues) => void
}

export type DueDateDraft = {
  staged: DueDateDraftValues
  setDueDate: (dueDate: Date) => void
  setDueTime: (dueTime: Date) => void
  setRecurrenceRrule: (recurrenceRrule: string | null) => void
  clearDue: () => void
  commit: () => void
  discard: () => void
}

export type DueDateSession = {
  draft: DueDateDraft | null
}

export type DueDateDraftClock = {
  now?: number
  timezone?: string
}

function resolveNowMs(now?: number): number {
  return now ?? Date.now()
}

function resolveTimezone(timezone?: string): string {
  return timezone ?? getUserTimezone()
}

function toDraftDate(ms: number): Date {
  return new Date(ms)
}

function dayLevelDueDate(nowMs: number, timezone: string): Date {
  return toDraftDate(startOfLocalDay(nowMs, timezone))
}

function seedTodayDayLevel(now?: number, timezone?: string): DueDateDraftValues {
  const nowMs = resolveNowMs(now)
  const zone = resolveTimezone(timezone)
  return {
    dueDate: toDraftDate(nowMs),
    dueTime: dayLevelDueDate(nowMs, zone),
    recurrenceRrule: null,
    hasDueDate: true,
  }
}

function clearedDue(now?: number, timezone?: string): DueDateDraftValues {
  const midnight = dayLevelDueDate(resolveNowMs(now), resolveTimezone(timezone))
  return {
    dueDate: midnight,
    dueTime: midnight,
    recurrenceRrule: null,
    hasDueDate: false,
  }
}

function committedValues(staged: DueDateDraftValues, clock?: DueDateDraftClock): DueDateDraftValues {
  if (!staged.hasDueDate) return clearedDue(get(clock, 'now'), get(clock, 'timezone'))
  return cloneDeep(staged)
}

function beginDueDateDraft(target: DueDateDraftTarget, options?: DueDateDraftClock): DueDateDraft {
  const now = get(options, 'now')
  const timezone = get(options, 'timezone')
  const snapshot = cloneDeep(target.read())
  const staged = snapshot.hasDueDate ? cloneDeep(snapshot) : seedTodayDayLevel(now, timezone)
  let pendingSnapshot: DueDateDraftValues | null = snapshot

  return {
    staged,
    setDueDate: (dueDate) => {
      assign(staged, { dueDate: cloneDeep(dueDate), hasDueDate: true })
    },
    setDueTime: (dueTime) => {
      assign(staged, { dueTime: cloneDeep(dueTime), hasDueDate: true })
    },
    setRecurrenceRrule: (recurrenceRrule) => {
      assign(staged, { recurrenceRrule, hasDueDate: true })
    },
    clearDue: () => {
      assign(staged, { hasDueDate: false, recurrenceRrule: null })
    },
    commit: () => {
      target.apply(committedValues(staged, options))
      pendingSnapshot = null
    },
    discard: () => {
      if (!pendingSnapshot) return
      target.apply(cloneDeep(pendingSnapshot))
      pendingSnapshot = null
    },
  }
}

export function createDueDateSession(): DueDateSession {
  return { draft: null }
}

export function applyDueDateOpen(
  session: DueDateSession,
  target: DueDateDraftTarget,
  options?: DueDateDraftClock,
): DueDateDraft {
  if (session.draft) return session.draft
  const draft = beginDueDateDraft(target, options)
  assign(session, { draft })
  return draft
}

export function applyDueDateDismiss(session: DueDateSession): void {
  session.draft?.discard()
  assign(session, { draft: null })
}

export function applyDueDateCommit(session: DueDateSession): void {
  session.draft?.commit()
}
