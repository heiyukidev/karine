/**
 * The time a query answers as of. Convex never serves a query that read `Date.now()` from its query cache, so
 * every reconnect would run it again. A client passes a coarse `asOfMs` from a clock it owns instead, and the
 * query reads the server clock only for a client that sends none.
 */
export const queryAsOfMs = (asOfMs: number | undefined): number =>
  asOfMs !== undefined && Number.isFinite(asOfMs) ? asOfMs : Date.now()
