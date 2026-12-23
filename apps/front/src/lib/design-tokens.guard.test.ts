import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { filter, flatMap, includes, map, some, split, startsWith, endsWith } from 'lodash'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Theme hex lives in @karine/design-tokens; the only hex left here is user-facing tag colour presets (tag data).
const HEX_ALLOWED = ['constants/colors.ts']

const HUES =
  'gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'

const RULES: Array<{ name: string; pattern: RegExp; skip?: string[] }> = [
  { name: 'raw palette class', pattern: new RegExp(`(?<![\\w])(?:[\\w-]+-)?(?:${HUES})-\\d{2,3}(?![\\w])`, 'g') },
  { name: 'hex literal', pattern: /#[0-9a-fA-F]{3,8}(?![\w-])/g, skip: HEX_ALLOWED },
  { name: 'rgb literal', pattern: /rgba?\(\s*\d/g, skip: HEX_ALLOWED },
  { name: 'dark: variant', pattern: /(?<![\w-])dark:[\w[]/g },
  { name: 'arbitrary z-index', pattern: /(?<![\w-])-?z-\[[^\]]*\]/g },
  { name: 'arbitrary radius', pattern: /(?<![\w-])rounded(?:-[trblse]{1,2})?-\[[^\]]*\]/g },
  // The radius scale is closed (none, sm, md, lg, full), so bare `rounded` or `rounded-3xl` compiles to nothing.
  {
    name: 'radius off the scale',
    pattern: /(?<![\w-])rounded(?:-[trblse]{1,2})?(?:-(?!(?:none|sm|md|lg|full)(?![\w-])|\[)\w+)?(?![\w[-])/g,
  },
]

const sourceFiles = (): string[] =>
  filter(
    map(readdirSync(SRC, { recursive: true }) as string[], (file) => split(file, path.sep).join('/')),
    (file) =>
      some(['.vue', '.ts', '.css'], (ext) => endsWith(file, ext)) &&
      !endsWith(file, '.test.ts') &&
      !endsWith(file, '.d.ts') &&
      !startsWith(file, 'convex/_generated'),
  )

const offenders = (): string[] =>
  flatMap(sourceFiles(), (file) => {
    const lines = split(readFileSync(path.join(SRC, file), 'utf8'), '\n')
    return flatMap(RULES, (rule) =>
      includes(rule.skip, file)
        ? []
        : flatMap(lines, (line, index) =>
            map([...line.matchAll(rule.pattern)], (match) => `${file}:${index + 1} ${rule.name}: ${match[0]}`),
          ),
    )
  })

describe('design tokens guard', () => {
  it('apps/front/src styles only through theme tokens', () => {
    expect(offenders()).toEqual([])
  })
})
