import { camelCase, every, map, mapKeys, round, size, trim } from 'lodash'
import { TAG_TINT_ALPHA } from './scales'
import { themes, type ColorToken, type ThemeName } from './palette'

/** `[r, g, b]` for `#rgb` / `#rrggbb`, or null when the input is not a hex colour. */
export const hexChannels = (color: string): [number, number, number] | null => {
  const hex = trim(color).replace(/^#/, '')
  const full = size(hex) === 3 ? map(hex.split(''), (digit) => digit + digit).join('') : hex
  if (!/^[0-9a-f]{6}$/i.test(full)) return null
  const channels = map([0, 2, 4], (start) => Number.parseInt(full.slice(start, start + 2), 16))
  return every(channels, Number.isFinite) ? (channels as [number, number, number]) : null
}

/** `rgba(r, g, b, alpha)` for a hex colour, or null when the input is not a hex colour. */
export const withAlpha = (color: string, alpha: number): string | null => {
  const channels = hexChannels(color)
  return channels ? `rgba(${channels.join(', ')}, ${round(alpha, 4)})` : null
}

/** Tag chip fill: the tag colour at {@link TAG_TINT_ALPHA}; null for non-hex input so callers choose a fallback. */
export const tagTint = (color: string | null | undefined, alpha: number = TAG_TINT_ALPHA): string | null =>
  withAlpha(color ?? '', alpha)

export type CamelColorToken<T extends string> = T extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<CamelColorToken<Tail>>}`
  : T

export type ThemeColors = Readonly<{ [K in ColorToken as CamelColorToken<K>]: string }>

/** The theme palette keyed by camelCase role names (`bg-app` → `bgApp`) for JS/RN consumers. */
export const themeColors = (theme: ThemeName): ThemeColors =>
  mapKeys(themes[theme], (_value, key) => camelCase(key)) as unknown as ThemeColors
