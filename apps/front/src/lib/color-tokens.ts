import { themeColors, withAlpha, type ThemeName } from '@karine/design-tokens'

/** Theme hex values for JS consumers that cannot read CSS variables (Clerk appearance). */
export const colorTokensFor = (theme: ThemeName) => {
  const colors = themeColors(theme)
  return { ...colors, scrim: withAlpha(colors.scrim, 0.4) as string } as const
}

export const colorTokens = colorTokensFor('light')
