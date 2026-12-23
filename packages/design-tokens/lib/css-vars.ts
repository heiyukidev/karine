import { fromPairs, join, map, mapKeys, mapValues, toPairs } from 'lodash'
import { hexChannels } from './color'
import { shadowAlpha, themes, type ThemeName } from './palette'
import { duration, easing, fontFamily, layout, webRadius, zIndex } from './scales'

export type CssVariables = Readonly<Record<string, string>>

const px = (value: number) => `${value}px`

const prefixed = (prefix: string, values: Record<string, string>) => mapKeys(values, (_v, key) => `--${prefix}-${key}`)

/** Theme-independent `--*` variables (fonts, radius, layout, motion, z layers). */
export const baseCssVariables = (): CssVariables => ({
  ...prefixed('font', fontFamily),
  ...prefixed('radius', mapValues(webRadius, px)),
  '--row-h': px(layout.rowHeight),
  '--row-h-touch': px(layout.rowHeightTouch),
  '--rail-w': px(layout.railWidth),
  '--sidebar-w': px(layout.sidebarWidth),
  '--gutter': px(layout.gutter),
  '--dur-fast': `${duration.fast}ms`,
  '--dur-base': `${duration.base}ms`,
  '--ease-out': easing.out,
  '--ease-in-out': easing.inOut,
  ...prefixed('z', mapValues(zIndex, String)),
})

/** Space-separated RGB channels (`"28 28 28"`) so Tailwind can apply `/<alpha>` modifiers. */
export const rgbChannels = (hex: string): string => {
  const channels = hexChannels(hex)
  if (!channels) throw new Error(`Not a hex colour: ${hex}`)
  return join(channels, ' ')
}

/** One theme's colour variables as RGB channels, plus its scrim-based shadows. */
export const themeCssVariables = (theme: ThemeName): CssVariables => ({
  ...fromPairs(map(toPairs(themes[theme]), ([token, hex]) => [`--${token}`, rgbChannels(hex)])),
  '--shadow-popover': `0 8px 24px rgb(var(--scrim) / ${shadowAlpha[theme].popover})`,
  '--shadow-knob': `0 1px 2px rgb(var(--scrim) / ${shadowAlpha[theme].knob})`,
})

/** Selector → variables. Dark is the default (`:root`); light must come after it to win at equal specificity. */
export const cssVariableBlocks = (): Readonly<Record<string, CssVariables>> => ({
  ':root': baseCssVariables(),
  ":root, [data-theme='dark']": themeCssVariables('dark'),
  "[data-theme='light']": themeCssVariables('light'),
})
