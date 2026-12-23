/**
 * Pure Google Event identity — strip instance suffixes from calendar event IDs.
 * Shared by HTTP Google sync adapters and Convex Google Task sync.
 * String/regex only; no HTTP I/O, no Convex db.
 */

/** Instance-style Google event IDs end in `_YYYYMMDD` or `_YYYYMMDDTHHMMSSZ`. */
const INSTANCE_SUFFIX_PATTERN = /^(.+)_(\d{8}(T\d{6}Z)?)$/

/**
 * Strip the instance timestamp suffix from an instance-style event ID,
 * returning the series master's ID. IDs without a timestamp suffix are
 * returned unchanged (underscores in the base ID are preserved).
 */
export const getOriginalEventId = (eventId: string): string => {
  const match = eventId.match(INSTANCE_SUFFIX_PATTERN)
  return match ? match[1] : eventId
}
