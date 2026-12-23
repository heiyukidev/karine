import { namedStatusKind } from './namedStatus'

/** Completes a Task, or one occurrence of a Series when it carries a slot. */
export const completeTask = namedStatusKind('complete', 'completeTask', (server, args) => server.completeTask(args))
