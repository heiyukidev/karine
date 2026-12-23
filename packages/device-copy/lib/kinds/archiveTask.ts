import { namedStatusKind } from './namedStatus'

/** Archives a Task, one occurrence, or with `archiveAllNext` the rest of its Series. */
export const archiveTask = namedStatusKind('archive', 'archiveTask', (server, args) => server.archiveTask(args))
