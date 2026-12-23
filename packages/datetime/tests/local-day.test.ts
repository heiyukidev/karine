import { DateTime } from 'luxon'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchLocalDay } from '../local-day'

const TIMEZONE = 'America/New_York'
const localMs = (iso: string) => DateTime.fromISO(iso, { zone: TIMEZONE }).toMillis()

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

const watchFrom = (iso: string) => {
  vi.setSystemTime(localMs(iso))
  const dayStarts: number[] = []
  let wake = () => {}
  const stop = watchLocalDay({
    timezone: TIMEZONE,
    onDayStart: (dayStartMs) => dayStarts.push(dayStartMs),
    subscribeWake: (fire) => {
      wake = fire
      return () => {
        wake = () => {}
      }
    },
  })
  return { dayStarts, wake: () => wake(), stop }
}

describe('watchLocalDay', () => {
  it('turns over at local midnight, and again the next midnight', () => {
    const { dayStarts, stop } = watchFrom('2026-11-25T23:59:00')
    vi.advanceTimersByTime(59_999)
    expect(dayStarts).toEqual([])
    vi.advanceTimersByTime(1)
    expect(dayStarts).toEqual([localMs('2026-11-26T00:00:00')])
    vi.advanceTimersByTime(24 * 60 * 60_000)
    expect(dayStarts).toEqual([localMs('2026-11-26T00:00:00'), localMs('2026-11-27T00:00:00')])
    stop()
  })

  it('turns over on a wake when the midnight timer was held back', () => {
    const { dayStarts, wake, stop } = watchFrom('2026-11-25T22:00:00')
    vi.setSystemTime(localMs('2026-11-26T08:00:00'))
    expect(dayStarts).toEqual([])
    wake()
    expect(dayStarts).toEqual([localMs('2026-11-26T00:00:00')])
    wake()
    expect(dayStarts).toHaveLength(1)
    stop()
  })

  it('stops watching once unsubscribed', () => {
    const { dayStarts, wake, stop } = watchFrom('2026-11-25T23:59:00')
    stop()
    vi.advanceTimersByTime(120_000)
    wake()
    expect(dayStarts).toEqual([])
  })
})
