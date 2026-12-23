import { afterEach, describe, expect, it, vi } from 'vitest'
import { last } from 'lodash'
import { createHabitLedgerWriter, scheduleHabitLedgerRollover } from '@/logic/habitLedger'

const refusal = (code: string) => Object.assign(new Error(code), { data: code })

describe('createHabitLedgerWriter', () => {
  const setup = () => {
    const pending: Array<string[]> = []
    const presentAlert = vi.fn()
    const write = createHabitLedgerWriter({ onPendingChange: (keys) => pending.push([...keys]), presentAlert })
    return { write, pending, presentAlert }
  }

  it('drops a second tap on the same Habit while its write is in flight, but not on another Habit', async () => {
    const { write, pending } = setup()
    let finish!: () => void
    const first = write('habit_1', () => new Promise<void>((resolve) => (finish = resolve)))

    expect(await write('habit_1', async () => undefined)).toBe(false)
    expect(await write('habit_2', async () => undefined)).toBe(true)
    expect(last(pending)).toEqual(['habit_1'])

    finish()
    expect(await first).toBe(true)
    expect(last(pending)).toEqual([])
  })

  it('shows the refusal copy and frees the guard when the server refuses', async () => {
    const { write, presentAlert } = setup()

    const refused = await write('habit_1', () => Promise.reject(refusal('phase_ended')))
    const next = await write('habit_1', async () => undefined)

    expect(refused).toBe(false)
    expect(presentAlert).toHaveBeenCalledWith('Habit', 'This habit has ended. Resume it to check in.')
    expect(next).toBe(true)
  })
})

describe('scheduleHabitLedgerRollover', () => {
  afterEach(() => vi.useRealTimers())

  it('rolls the ledger forward once the period end passes', () => {
    vi.useFakeTimers({ now: 1_000 })
    const roll = vi.fn()
    scheduleHabitLedgerRollover(5_000, { now: Date.now, roll })

    vi.advanceTimersByTime(3_999)
    expect(roll).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(roll).toHaveBeenCalledWith(5_000)
  })

  it('rolls at once when the period already ended, and never after cancel', () => {
    vi.useFakeTimers({ now: 10_000 })
    const late = vi.fn()
    scheduleHabitLedgerRollover(5_000, { now: Date.now, roll: late })
    expect(late).toHaveBeenCalledWith(5_000)

    const cancelled = vi.fn()
    const cancel = scheduleHabitLedgerRollover(20_000, { now: Date.now, roll: cancelled })
    cancel()
    vi.advanceTimersByTime(20_000)
    expect(cancelled).not.toHaveBeenCalled()
  })
})
