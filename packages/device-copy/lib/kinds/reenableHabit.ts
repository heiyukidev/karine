import { habitLifecycleKind } from './habitLifecycle'

/** Reenables a paused Habit. */
export const reenableHabit = habitLifecycleKind('habitReenable', 'reenableHabit', (server, args) =>
  server.reenableHabit(args),
)
