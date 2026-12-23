import { trim } from 'lodash'
import { TAG_TINT_ALPHA, tagTint as packageTagTint } from '@karine/design-tokens'

export { TAG_TINT_ALPHA }

export const tagTint = (color: string | null | undefined, alpha: number = TAG_TINT_ALPHA): string => {
  const value = trim(color ?? '')
  if (!value) return `rgb(var(--text-tertiary) / ${alpha})`
  return packageTagTint(value, alpha) ?? `color-mix(in srgb, ${value} ${Math.round(alpha * 100)}%, transparent)`
}
