/**
 * The Task screen waits only while the server has not answered and the Device copy has no row
 * to show. A server answer of no row, or a copy row offline, ends the wait.
 */
export const isOpenedTaskLoading = (args: { baseTaskId: string | undefined; live: unknown; raw: unknown }): boolean =>
  Boolean(args.baseTaskId) && args.live === undefined && !args.raw
