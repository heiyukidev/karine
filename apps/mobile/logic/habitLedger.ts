import { HABIT_LEDGER_ALERT_TITLE, habitLedgerErrorMessage } from '@karine/task-logic/habits-chrome'

const MAX_TIMER_MS = 2 ** 31 - 1

export type HabitLedgerWriterPorts = {
  onPendingChange: (keys: ReadonlySet<string>) => void
  presentAlert: (title: string, message: string) => void
}

/** One write in flight per key (a Habit, or create); a refused write shows its refusal copy. Resolves true on success. */
export function createHabitLedgerWriter(ports: HabitLedgerWriterPorts) {
  const pending = new Set<string>()
  const publish = () => ports.onPendingChange(new Set(pending))
  return async (key: string, write: () => Promise<unknown>): Promise<boolean> => {
    if (pending.has(key)) return false
    pending.add(key)
    publish()
    try {
      await write()
      return true
    } catch (error) {
      ports.presentAlert(HABIT_LEDGER_ALERT_TITLE, habitLedgerErrorMessage(error))
      return false
    } finally {
      pending.delete(key)
      publish()
    }
  }
}

export type HabitLedgerRolloverPorts = {
  now: () => number
  roll: (asOfMs: number) => void
}

/** Calls `roll(atMs)` once `atMs` passes, so a subscribed ledger re-queries into the next period. Returns cancel. */
export function scheduleHabitLedgerRollover(atMs: number, ports: HabitLedgerRolloverPorts): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const tick = () => {
    const waitMs = atMs - ports.now()
    if (waitMs <= 0) {
      ports.roll(atMs)
      return
    }
    timer = setTimeout(tick, Math.min(waitMs, MAX_TIMER_MS))
  }
  tick()
  return () => clearTimeout(timer)
}
