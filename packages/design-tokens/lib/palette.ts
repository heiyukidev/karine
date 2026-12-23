export const COLOR_TOKENS = [
  'bg-app',
  'bg-sidebar',
  'bg-card',
  'bg-overlay',
  'surface-hover',
  'surface-active',
  'surface-selected',
  'border',
  'border-subtle',
  'text',
  'text-secondary',
  'text-tertiary',
  'text-disabled',
  'accent',
  'accent-hover',
  'accent-text',
  'accent-subtle',
  'on-accent',
  'danger',
  'success',
  'warning',
  'priority-high',
  'priority-medium',
  'priority-low',
  'priority-none',
  'focus-ring',
  'scrim',
  'on-scrim',
] as const

export type ColorToken = (typeof COLOR_TOKENS)[number]

export type ThemeName = 'dark' | 'light'

export type ThemePalette = Readonly<Record<ColorToken, string>>

const dark: ThemePalette = {
  'bg-app': '#1C1C1C',
  'bg-sidebar': '#202020',
  'bg-card': '#222222',
  'bg-overlay': '#2C2C2C',
  'surface-hover': '#272727',
  'surface-active': '#2E2E2E',
  'surface-selected': '#363636',
  border: '#323232',
  'border-subtle': '#2A2A2A',
  text: '#E8E8E8',
  'text-secondary': '#9B9B9B',
  'text-tertiary': '#898989',
  'text-disabled': '#555555',
  accent: '#C4512D',
  'accent-hover': '#A14025',
  // Light's `#A14025` is 2.5:1 on this canvas, so this is that hue lifted to 4.5:1.
  'accent-text': '#D5694A',
  'accent-subtle': '#30221E',
  'on-accent': '#FFFFFF',
  danger: '#EF5350',
  success: '#34C759',
  warning: '#F5A623',
  'priority-high': '#EF5350',
  'priority-medium': '#F5A623',
  // Slate, not terracotta: the accent sits too close to danger.
  // Light's `#4F6D8F` is 3.2:1 on this canvas, so this is that hue lifted to 4.5:1.
  'priority-low': '#6C8BAE',
  'priority-none': '#898989',
  'focus-ring': '#E0603A',
  scrim: '#000000',
  'on-scrim': '#FFFFFF',
}

/** Paper: the warm cream and terracotta of the karine.invalid landing page. */
const light: ThemePalette = {
  'bg-app': '#F7F5F0',
  'bg-sidebar': '#F1EEE7',
  'bg-card': '#FFFFFF',
  'bg-overlay': '#FFFFFF',
  'surface-hover': '#EBE7DE',
  'surface-active': '#E5E1D8',
  'surface-selected': '#E5E1D8',
  border: '#E5E1D8',
  'border-subtle': '#EDE9E1',
  text: '#1A1A1A',
  'text-secondary': '#5C5852',
  'text-tertiary': '#6B6760',
  'text-disabled': '#A9A294',
  accent: '#C4512D',
  'accent-hover': '#A14025',
  'accent-text': '#A14025',
  'accent-subtle': '#FBE6DA',
  'on-accent': '#FFFFFF',
  danger: '#B3261E',
  success: '#2F7D4F',
  warning: '#9A5B00',
  'priority-high': '#B3261E',
  'priority-medium': '#9A5B00',
  'priority-low': '#4F6D8F',
  'priority-none': '#6B6760',
  'focus-ring': '#E0603A',
  scrim: '#1A1A1A',
  'on-scrim': '#FFFFFF',
}

export const themes: Readonly<Record<ThemeName, ThemePalette>> = { dark, light }

/** Alpha of the `scrim` colour in each theme's popover / knob shadow. */
export const shadowAlpha: Readonly<Record<ThemeName, { popover: number; knob: number }>> = {
  dark: { popover: 0.4, knob: 0.3 },
  light: { popover: 0.12, knob: 0.2 },
}
