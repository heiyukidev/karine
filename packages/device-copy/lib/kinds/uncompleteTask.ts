import { namedStatusKind } from './namedStatus'

/** Returns a completed Task, or one completed occurrence, to active. */
export const uncompleteTask = namedStatusKind('uncomplete', 'uncompleteTask', (server, args) =>
  server.uncompleteTask(args),
)
