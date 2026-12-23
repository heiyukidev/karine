/**
 * Quarter hours line up with local midnight in every time zone, so a day-bound list turns over on time, and a
 * reconnect inside the same quarter hour is served from Convex's query cache instead of running the query again.
 */
export const QUERY_AS_OF_STEP_MS = 15 * 60_000

/** The `asOfMs` a time-bound Convex query answers as of: `nowMs`, floored to the quarter hour. */
export const flooredQueryAsOfMs = (nowMs: number): number =>
  Math.floor(nowMs / QUERY_AS_OF_STEP_MS) * QUERY_AS_OF_STEP_MS
