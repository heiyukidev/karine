import { trimInput } from './lib/impl'

/** Public seam: callers and tests use this, not `lib/`. */
export function example(input: string): string {
  return trimInput(input)
}
