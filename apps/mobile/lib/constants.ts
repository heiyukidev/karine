import { themes, type ThemeName } from '@karine/design-tokens'

const navTheme = (theme: ThemeName) => ({
  background: themes[theme]['bg-app'],
  border: themes[theme].border,
  card: themes[theme]['bg-card'],
  notification: themes[theme].danger,
  primary: themes[theme].accent,
  text: themes[theme].text,
})

export const NAV_THEME = {
  light: navTheme('light'),
  dark: navTheme('dark'),
}

export const ICON_SIZE_XS = 12
export const ICON_SIZE_SM = 16
export const ICON_SIZE = 20
export const ICON_SIZE_LG = 24
