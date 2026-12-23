import { describe, expect, it } from 'vitest'
import { every, forEach, keys, map, sortBy } from 'lodash'
import { COLOR_TOKENS, hexChannels, tagTint, themeColors, themes, withAlpha, type ThemeName } from '../index'
import { cssVariableBlocks, rgbChannels, themeCssVariables } from '../css'
import { tailwindTheme, tailwindThemeExtend, tokenVariablesPlugin } from '../tailwind'

const THEMES: ThemeName[] = ['dark', 'light']

const luminance = (hex: string): number => {
  const linear = map(hexChannels(hex), (channel) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

const contrast = (a: string, b: string): number => {
  const [dark, light] = sortBy([luminance(a), luminance(b)])
  return (light + 0.05) / (dark + 0.05)
}

describe('themes', () => {
  it('every theme defines exactly the listed tokens', () => {
    forEach(THEMES, (theme) => {
      expect(sortBy(keys(themes[theme]))).toEqual(sortBy(COLOR_TOKENS))
    })
  })

  it('every value is a 6-digit hex', () => {
    forEach(THEMES, (theme) => {
      expect(every(themes[theme], (hex) => /^#[0-9A-F]{6}$/.test(hex))).toBe(true)
    })
  })

  it.each(THEMES)('%s: text roles and accent-text meet 4.5:1 on bg-app and bg-card', (theme) => {
    const palette = themes[theme]
    forEach(['text', 'text-secondary', 'text-tertiary', 'accent-text'] as const, (fg) => {
      forEach(['bg-app', 'bg-card'] as const, (bg) => {
        expect(contrast(palette[fg], palette[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      })
    })
  })

  it.each(THEMES)('%s: on-accent meets 3:1 on accent (button labels)', (theme) => {
    expect(contrast(themes[theme]['on-accent'], themes[theme].accent)).toBeGreaterThanOrEqual(3)
  })

  it('priorities alias status colours', () => {
    forEach(THEMES, (theme) => {
      const p = themes[theme]
      expect([p['priority-high'], p['priority-medium'], p['priority-none']]).toEqual([
        p.danger,
        p.warning,
        p['text-tertiary'],
      ])
    })
  })

  it('fill, hover, and focus use the Paper accent in both themes', () => {
    forEach(['accent', 'accent-hover', 'focus-ring', 'on-accent'] as const, (token) => {
      expect(themes.dark[token]).toBe(themes.light[token])
    })
  })

  // Terracotta sits too close to danger, so low priority is slate rather than the accent.
  it('low priority is slate, not the accent', () => {
    expect(themes.dark['priority-low']).not.toBe(themes.dark.accent)
    expect(themes.light['priority-low']).not.toBe(themes.light.accent)
  })

  it('dark low priority clears 4.5:1 on the dark canvas', () => {
    forEach(['bg-app', 'bg-card'] as const, (bg) => {
      expect(contrast(themes.dark['priority-low'], themes.dark[bg]), `priority-low on ${bg}`).toBeGreaterThanOrEqual(
        4.5,
      )
    })
  })
})

describe('themeColors', () => {
  it('camelCases role names', () => {
    const dark = themeColors('dark')
    expect(dark.bgApp).toBe('#1C1C1C')
    expect(dark.textSecondary).toBe('#9B9B9B')
    expect(dark.priorityHigh).toBe(themes.dark['priority-high'])
    expect(keys(dark)).toHaveLength(COLOR_TOKENS.length)
  })
})

describe('colour helpers', () => {
  it('parses short and long hex, rejects others', () => {
    expect(hexChannels('#fff')).toEqual([255, 255, 255])
    expect(hexChannels('4772FA')).toEqual([71, 114, 250])
    expect(hexChannels('red')).toBeNull()
  })

  it('tints tags at 36% by default', () => {
    expect(tagTint('#4772FA')).toBe('rgba(71, 114, 250, 0.36)')
    expect(tagTint('#4772FA', 0.5)).toBe('rgba(71, 114, 250, 0.5)')
    expect(tagTint(null)).toBeNull()
    expect(tagTint('hsl(0 0% 50%)')).toBeNull()
    expect(withAlpha('#000', 0.55)).toBe('rgba(0, 0, 0, 0.55)')
  })
})

describe('css variables', () => {
  it('renders colours as RGB channels', () => {
    expect(rgbChannels('#1C1C1C')).toBe('28 28 28')
    expect(themeCssVariables('dark')['--bg-app']).toBe('28 28 28')
    expect(themeCssVariables('light')['--accent-text']).toBe('161 64 37')
    expect(themeCssVariables('dark')['--shadow-popover']).toBe('0 8px 24px rgb(var(--scrim) / 0.4)')
  })

  it('emits base, dark-default and light blocks in cascade order', () => {
    const blocks = cssVariableBlocks()
    expect(keys(blocks)).toEqual([':root', ":root, [data-theme='dark']", "[data-theme='light']"])
    expect(blocks[':root']).toMatchObject({
      '--radius-md': '8px',
      '--row-h': '32px',
      '--row-h-touch': '44px',
      '--dur-fast': '120ms',
      '--z-dropdown': '40',
      '--font-sans': "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
      '--font-serif': "'Instrument Serif', ui-serif, Georgia, serif",
    })
  })

  it('the Tailwind plugin emits the variable blocks; utilities read them as rgb(var())', () => {
    const plugin: Record<string, unknown>[] = []
    tokenVariablesPlugin({ addBase: (base) => plugin.push(base) })
    expect(plugin).toEqual([cssVariableBlocks()])
    expect(tailwindTheme.colors.accent).toBe('rgb(var(--accent) / <alpha-value>)')
    expect(tailwindThemeExtend.textColor.accent).toBe('rgb(var(--accent-text) / <alpha-value>)')
  })
})
