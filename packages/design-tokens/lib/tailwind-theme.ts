import { cssVariableBlocks } from './css-vars'
import type { ColorToken } from './palette'

const rgbVar = (token: ColorToken) => `rgb(var(--${token}) / <alpha-value>)`

const priorityColors = {
  'priority-high': rgbVar('priority-high'),
  'priority-medium': rgbVar('priority-medium'),
  'priority-low': rgbVar('priority-low'),
  'priority-none': rgbVar('priority-none'),
}

const statusColors = {
  danger: rgbVar('danger'),
  success: rgbVar('success'),
  warning: rgbVar('warning'),
}

/** Tailwind 3 theme fragments for the web app. Closed sets: anything not listed does not compile. */
export const tailwindTheme = {
  colors: {
    transparent: 'transparent',
    current: 'currentColor',
    inherit: 'inherit',
    accent: rgbVar('accent'),
    ...statusColors,
    ...priorityColors,
    fg: rgbVar('text'),
    'fg-secondary': rgbVar('text-secondary'),
    'fg-tertiary': rgbVar('text-tertiary'),
    'fg-disabled': rgbVar('text-disabled'),
    line: rgbVar('border'),
    'line-subtle': rgbVar('border-subtle'),
  },
  borderRadius: {
    none: '0px',
    sm: 'var(--radius-sm)',
    md: 'var(--radius-md)',
    lg: 'var(--radius-lg)',
    full: 'var(--radius-full)',
  },
  zIndex: {
    0: '0',
    auto: 'auto',
    sticky: 'var(--z-sticky)',
    drawer: 'var(--z-drawer)',
    dropdown: 'var(--z-dropdown)',
    viewer: 'var(--z-viewer)',
    modal: 'var(--z-modal)',
    confirm: 'var(--z-confirm)',
    toast: 'var(--z-toast)',
  },
}

/** Goes under `theme.extend`: role-named utilities per property. */
export const tailwindThemeExtend = {
  backgroundColor: {
    app: rgbVar('bg-app'),
    sidebar: rgbVar('bg-sidebar'),
    card: rgbVar('bg-card'),
    overlay: rgbVar('bg-overlay'),
    hover: rgbVar('surface-hover'),
    active: rgbVar('surface-active'),
    selected: rgbVar('surface-selected'),
    accent: rgbVar('accent'),
    'accent-hover': rgbVar('accent-hover'),
    'accent-subtle': rgbVar('accent-subtle'),
    'on-accent': rgbVar('on-accent'),
    ...statusColors,
    scrim: rgbVar('scrim'),
  },
  textColor: {
    primary: rgbVar('text'),
    secondary: rgbVar('text-secondary'),
    tertiary: rgbVar('text-tertiary'),
    disabled: rgbVar('text-disabled'),
    accent: rgbVar('accent-text'),
    'on-accent': rgbVar('on-accent'),
    'on-scrim': rgbVar('on-scrim'),
    ...statusColors,
    ...priorityColors,
  },
  borderColor: {
    DEFAULT: rgbVar('border'),
    subtle: rgbVar('border-subtle'),
    accent: rgbVar('accent'),
    ...statusColors,
    ...priorityColors,
  },
  ringColor: {
    DEFAULT: rgbVar('focus-ring'),
    focus: rgbVar('focus-ring'),
    accent: rgbVar('accent'),
  },
  ringOffsetColor: {
    app: rgbVar('bg-app'),
  },
  fontFamily: {
    sans: 'var(--font-sans)',
    serif: 'var(--font-serif)',
    mono: 'var(--font-mono)',
  },
  boxShadow: {
    popover: 'var(--shadow-popover)',
    knob: 'var(--shadow-knob)',
  },
  transitionDuration: {
    fast: 'var(--dur-fast)',
    base: 'var(--dur-base)',
  },
  transitionTimingFunction: {
    out: 'var(--ease-out)',
    'in-out': 'var(--ease-in-out)',
  },
}

/** Tailwind plugin that emits every token variable block into `@layer base`. */
export const tokenVariablesPlugin = ({ addBase }: { addBase: (base: Record<string, unknown>) => void }): void => {
  addBase(cssVariableBlocks())
}
