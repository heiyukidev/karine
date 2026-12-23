import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'
import { useTasksFilters } from './useTasksFilters'

const TIMEZONE = 'America/New_York'

vi.mock('@karine/datetime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@karine/datetime')>()),
  getUserTimezone: () => TIMEZONE,
}))
vi.mock('vue-router', () => ({ useRoute: () => ({ name: 'tasks-today', params: {} }) }))
vi.mock('@vueuse/router', () => ({ useRouteQuery: (_name: string, initial: string) => ref(initial) }))
vi.mock('@/logic/tasksFilterChrome', () => ({ routeFilterPreset: () => ({ datePresetKey: 'today' }) }))

const localMs = (iso: string) => DateTime.fromISO(iso, { zone: TIMEZONE }).toMillis()

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible'
}

let fakeDocument: FakeDocument

beforeEach(() => {
  vi.useFakeTimers()
  fakeDocument = new FakeDocument()
  vi.stubGlobal('document', fakeDocument)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const openTodayAt = (iso: string) => {
  vi.setSystemTime(localMs(iso))
  const scope = effectScope()
  const filters = scope.run(() => useTasksFilters())!
  return { filters, scope }
}

describe('Today left open across local midnight', () => {
  it('moves its due-date bounds to the new day at midnight', () => {
    const { filters, scope } = openTodayAt('2026-11-25T23:59:00')
    expect(filters.apiParams.value.afterDueDate).toBe(localMs('2026-11-25T00:00:00'))
    expect(filters.apiParams.value.beforeDueDate).toBe(localMs('2026-11-26T00:00:00'))

    vi.advanceTimersByTime(60_000)
    expect(filters.apiParams.value.afterDueDate).toBe(localMs('2026-11-26T00:00:00'))
    expect(filters.apiParams.value.beforeDueDate).toBe(localMs('2026-11-27T00:00:00'))
    scope.stop()
  })

  it('catches up when the tab comes back into view after its timer was held back', () => {
    const { filters, scope } = openTodayAt('2026-11-25T22:00:00')
    expect(filters.apiParams.value.afterDueDate).toBe(localMs('2026-11-25T00:00:00'))
    fakeDocument.visibilityState = 'hidden'
    fakeDocument.dispatchEvent(new Event('visibilitychange'))

    // A throttled hidden tab: the clock passes midnight while the midnight timer has not fired.
    vi.setSystemTime(localMs('2026-11-26T08:00:00'))
    expect(filters.apiParams.value.afterDueDate).toBe(localMs('2026-11-25T00:00:00'))

    fakeDocument.visibilityState = 'visible'
    fakeDocument.dispatchEvent(new Event('visibilitychange'))
    expect(filters.apiParams.value.afterDueDate).toBe(localMs('2026-11-26T00:00:00'))
    expect(filters.apiParams.value.beforeDueDate).toBe(localMs('2026-11-27T00:00:00'))
    scope.stop()
  })
})
