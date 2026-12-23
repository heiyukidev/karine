import { namedStatusKind } from './namedStatus'

/** Returns an archived Task to active. The server takes the Task id only. */
export const unarchiveTask = namedStatusKind('unarchive', 'unarchiveTask', (server, args) =>
  server.unarchiveTask({ taskId: args.taskId }),
)
