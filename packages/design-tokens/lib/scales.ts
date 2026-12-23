/** Shared corners; mobile reads these directly and mirrors them in `apps/mobile/global.css`. */
export const radius = { sm: 4, md: 6, lg: 10, full: 9999 } as const

/** Web corners (Paper): softer fields and cards. Only the web `--radius-*` variables use these. */
export const webRadius = { ...radius, md: 8, lg: 14 } as const

export const fontFamily = {
  sans: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  /** Display headings only: Instrument Serif ships one weight, so pair it with `font-normal`. */
  serif: "'Instrument Serif', ui-serif, Georgia, serif",
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
} as const

/** Sizes and line heights in px; keys follow the Tailwind step each one equals. */
export const fontSize = {
  xs: { size: 12, lineHeight: 16 },
  sm: { size: 14, lineHeight: 20 },
  base: { size: 16, lineHeight: 24 },
  xl: { size: 20, lineHeight: 28 },
} as const

export const fontWeight = { regular: 400, medium: 500, semibold: 600 } as const

/** Milliseconds. */
export const duration = { fast: 120, base: 200 } as const

export const easing = {
  out: 'cubic-bezier(0.16, 1, 0.3, 1)',
  inOut: 'cubic-bezier(0.87, 0, 0.13, 1)',
} as const

/** Dropdowns sit above the drawer because sidebar menus open from inside it. */
export const zIndex = {
  sticky: 20,
  drawer: 30,
  dropdown: 40,
  viewer: 50,
  modal: 60,
  confirm: 70,
  toast: 80,
} as const

/** Px. `rowHeight` is desktop pointer rows; `rowHeightTouch` is the touch target. */
export const layout = {
  rowHeight: 32,
  rowHeightTouch: 44,
  railWidth: 50,
  sidebarWidth: 240,
  gutter: 16,
} as const

export const TAG_TINT_ALPHA = 0.36
