import { Context, Data, Effect, Layer, Option, Schema } from 'effect'

/** Away this long or more, a resume or a cold start lands on the Inbox with Capture open. Shorter, the user stays where they were. */
export const RESUME_RESET_AFTER_MS = 15 * 60_000

const LAST_VISIT_KEY = 'karine.lastVisit'

export class VisitStoreError extends Data.TaggedError('VisitStoreError')<{ message: string }> {}

/** Where the last visit is kept between launches. */
export class VisitStore extends Context.Service<
  VisitStore,
  {
    get(key: string): Effect.Effect<string | null, VisitStoreError>
    set(key: string, value: string): Effect.Effect<void, VisitStoreError>
  }
>()('VisitStore') {}

const LastVisit = Schema.Struct({
  /** When the app last went to the background. */
  leftAt: Schema.optional(Schema.Number),
})

type LastVisit = typeof LastVisit.Type

const decodeLastVisit = Schema.decodeUnknownOption(Schema.fromJsonString(LastVisit))

const NO_VISIT: LastVisit = {}

/** The stored visit. A missing or unreadable one counts as no visit, so the app lands on the Inbox. */
const readLastVisit = Effect.gen(function* () {
  const store = yield* VisitStore
  const raw = yield* store.get(LAST_VISIT_KEY)
  return raw === null ? NO_VISIT : Option.getOrElse(decodeLastVisit(raw), () => NO_VISIT)
}).pipe(Effect.catchTag('VisitStoreError', () => Effect.succeed(NO_VISIT)))

const writeLastVisit = (visit: LastVisit) =>
  Effect.gen(function* () {
    const store = yield* VisitStore
    yield* store.set(LAST_VISIT_KEY, JSON.stringify(visit))
  })

/** `null` = never left, so a first launch counts as long away. */
export const isRecentVisit = (awayMs: number | null): boolean => awayMs !== null && awayMs < RESUME_RESET_AFTER_MS

const awayMsAt = (visit: LastVisit, launchedAt: number): number | null =>
  visit.leftAt === undefined ? null : Math.max(0, launchedAt - visit.leftAt)

/**
 * Remembers when the app was left, so a cold start within `RESUME_RESET_AFTER_MS`
 * does not reset to the Inbox with Capture open.
 */
export const createLastVisit = (storeLayer: Layer.Layer<VisitStore>, launchedAt: number) => {
  const run = <A, E>(program: Effect.Effect<A, E, VisitStore>) => Effect.runPromise(Effect.provide(program, storeLayer))
  let current: LastVisit = NO_VISIT
  // The visit as it was before this launch. Read once: later writes belong to this launch.
  const beforeLaunch = run(readLastVisit)
  const loaded = beforeLaunch.then((visit) => {
    current = { ...visit, ...current }
  })

  const remember = (patch: LastVisit) => {
    current = { ...current, ...patch }
    void loaded.then(() => run(Effect.ignore(writeLastVisit(current))))
  }

  return {
    awayBeforeLaunchMs: async (): Promise<number | null> => awayMsAt(await beforeLaunch, launchedAt),
    rememberLeft: (now: number) => remember({ leftAt: now }),
  }
}
