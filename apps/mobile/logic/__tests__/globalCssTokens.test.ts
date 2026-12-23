import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fromPairs, map, mapValues, pick, toUpper, trim } from 'lodash'
import { themes, type ColorToken } from '@karine/design-tokens'

const GLOBAL_CSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../global.css')

/** Mobile utility name (`--color-<name>`) → package token. Names match the web Tailwind utilities. */
const UTILITY_TOKENS: Record<string, ColorToken> = {
  app: 'bg-app',
  sidebar: 'bg-sidebar',
  card: 'bg-card',
  overlay: 'bg-overlay',
  hover: 'surface-hover',
  active: 'surface-active',
  selected: 'surface-selected',
  line: 'border',
  'line-subtle': 'border-subtle',
  primary: 'text',
  secondary: 'text-secondary',
  tertiary: 'text-tertiary',
  disabled: 'text-disabled',
  accent: 'accent',
  'accent-hover': 'accent-hover',
  'accent-text': 'accent-text',
  'accent-subtle': 'accent-subtle',
  'on-accent': 'on-accent',
  danger: 'danger',
  success: 'success',
  warning: 'warning',
  'priority-high': 'priority-high',
  'priority-medium': 'priority-medium',
  'priority-low': 'priority-low',
  'priority-none': 'priority-none',
  'focus-ring': 'focus-ring',
  scrim: 'scrim',
  'on-scrim': 'on-scrim',
  'gray-50': 'text',
  'gray-100': 'text',
  'gray-200': 'text',
  'gray-300': 'text',
  'gray-400': 'text-secondary',
  'gray-500': 'text-tertiary',
  'gray-600': 'text-disabled',
  'gray-700': 'surface-selected',
  'gray-800': 'bg-card',
  'gray-900': 'bg-app',
  'gray-950': 'bg-app',
}

const cssColors = (): Record<string, string> =>
  fromPairs(
    map([...readFileSync(GLOBAL_CSS, 'utf8').matchAll(/--color-([\w-]+):\s*([^;]+);/g)], (match) => [
      match[1],
      toUpper(trim(match[2])),
    ]),
  )

describe('global.css theme', () => {
  it('declares exactly the mapped utilities with @karine/design-tokens dark values', () => {
    expect(cssColors()).toEqual(mapValues(UTILITY_TOKENS, (token) => themes.dark[token]))
  })

  it('priority utilities equal the package priority tokens', () => {
    expect(pick(cssColors(), ['priority-high', 'priority-medium', 'priority-low', 'priority-none'])).toEqual({
      'priority-high': themes.dark['priority-high'],
      'priority-medium': themes.dark['priority-medium'],
      'priority-low': themes.dark['priority-low'],
      'priority-none': themes.dark['priority-none'],
    })
  })
})
