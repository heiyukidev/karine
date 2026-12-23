import { Effect, Layer } from 'effect'
import { describe, expect, it } from 'vitest'
import { createLastVisit, VisitStore, VisitStoreError } from '../lastVisit'

const LAUNCHED_AT = 1_000_000_000

const memoryStore = (initial?: object) => {
  const values = new Map<string, string>()
  if (initial) {
    values.set('karine.lastVisit', JSON.stringify(initial))
  }
  const store = Layer.succeed(VisitStore, {
    get: (key) => Effect.sync(() => values.get(key) ?? null),
    set: (key, value) =>
      Effect.sync(() => {
        values.set(key, value)
      }),
  })
  return { store, read: () => JSON.parse(values.get('karine.lastVisit') ?? '{}') }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const failingStore = Layer.succeed(VisitStore, {
  get: () => Effect.fail(new VisitStoreError({ message: 'storage unavailable' })),
  set: () => Effect.fail(new VisitStoreError({ message: 'storage unavailable' })),
})

describe('createLastVisit', () => {
  it('counts an unreadable store as a first launch', async () => {
    const visit = createLastVisit(failingStore, LAUNCHED_AT)

    visit.rememberLeft(LAUNCHED_AT)
    expect(await visit.awayBeforeLaunchMs()).toBeNull()
  })

  it('counts a corrupt stored visit as a first launch', async () => {
    const corrupt = Layer.succeed(VisitStore, {
      get: () => Effect.succeed('{not json'),
      set: () => Effect.void,
    })

    expect(await createLastVisit(corrupt, LAUNCHED_AT).awayBeforeLaunchMs()).toBeNull()
  })

  it('has no time away on a first launch', async () => {
    const visit = createLastVisit(memoryStore().store, LAUNCHED_AT)

    expect(await visit.awayBeforeLaunchMs()).toBeNull()
  })

  it('measures time away from when the app was last left', async () => {
    const leftAt = LAUNCHED_AT - 60_000
    const visit = createLastVisit(memoryStore({ leftAt }).store, LAUNCHED_AT)

    expect(await visit.awayBeforeLaunchMs()).toBe(60_000)
  })

  it('keeps the visit before this launch while this launch writes a new one', async () => {
    const leftAt = LAUNCHED_AT - 1_000
    const { store, read } = memoryStore({ leftAt })
    const visit = createLastVisit(store, LAUNCHED_AT)

    visit.rememberLeft(LAUNCHED_AT + 5_000)
    await flush()

    expect(await visit.awayBeforeLaunchMs()).toBe(1_000)
    expect(read()).toEqual({ leftAt: LAUNCHED_AT + 5_000 })
  })
})
