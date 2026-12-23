export type HeldAnswer<T> = { key: string; value: T }

/**
 * Keeps the last answer for `key` while a re-subscription (an `asOfMs` bump) is unanswered,
 * and drops an answer that belongs to another key.
 */
export function holdQueryAnswer<T>(
  held: HeldAnswer<T> | undefined,
  key: string,
  data: T | undefined,
): HeldAnswer<T> | undefined {
  if (data !== undefined) return { key, value: data }
  return held?.key === key ? held : undefined
}
