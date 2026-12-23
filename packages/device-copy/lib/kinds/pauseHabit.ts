import { habitLifecycleKind } from './habitLifecycle'

/** Pauses a Habit: its Series stops making occurrences until reenabled. */
export const pauseHabit = habitLifecycleKind('habitPause', 'pauseHabit', (server, args) => server.pauseHabit(args))
