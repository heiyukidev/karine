import { parseRruleFrequency, type RruleFreq } from '@karine/types/series'
import { compact, get, map, uniq } from 'lodash'
import { type Options, RRule, RRuleSet, Weekday, rrulestr } from 'rrule'

export interface ParsedRule {
  freq: RruleFreq
  interval: number
  count?: number
  until?: Date
  byDay?: string[]
  byMonth?: number[]
  byMonthDay?: number[]
  wkst?: string
}

const toRRuleString = (rule: string): string => (rule.startsWith('RRULE:') ? rule : `RRULE:${rule}`)

const toNumberArray = (value: number | number[] | null | undefined): number[] | undefined => {
  if (value == null) return undefined
  return uniq(Array.isArray(value) ? value : [value])
}

const formatByDay = (byweekday: Options['byweekday'] | undefined): string[] | undefined => {
  if (byweekday == null) return undefined
  const list = Array.isArray(byweekday) ? byweekday : [byweekday]
  const strings = map(list, (item): string | null => {
    if (typeof item === 'string') return item
    if (item instanceof Weekday) return item.toString()
    if (typeof item === 'number') return new Weekday(item).toString()
    return null
  })
  const compacted = compact(strings)
  return compacted.length ? uniq(compacted) : undefined
}

const formatWkst = (wkst: Options['wkst'] | undefined): string | undefined => {
  if (wkst == null) return undefined
  if (wkst instanceof Weekday) return wkst.toString()
  if (typeof wkst === 'number') return new Weekday(wkst).toString()
  return undefined
}

export function parseRule(rruleInput: string): ParsedRule | null {
  try {
    const frequency = parseRruleFrequency(rruleInput)
    if (!frequency) return null

    const parsed = rrulestr(toRRuleString(rruleInput), {
      dtstart: new Date(Date.UTC(2020, 0, 1)),
    })
    const rule: RRule | null = parsed instanceof RRuleSet ? (parsed.rrules()[0] ?? null) : parsed
    if (!rule) return null

    const orig = rule.origOptions

    const result: ParsedRule = {
      freq: get(frequency, 'freq'),
      interval: get(frequency, 'interval'),
    }

    if (orig.count != null) result.count = orig.count
    if (orig.until != null) result.until = orig.until

    const byDay = formatByDay(orig.byweekday)
    if (byDay) result.byDay = byDay

    const byMonth = toNumberArray(orig.bymonth)
    if (byMonth?.length) result.byMonth = byMonth

    const byMonthDay = toNumberArray(orig.bymonthday)
    if (byMonthDay?.length) result.byMonthDay = byMonthDay

    const wkst = formatWkst(orig.wkst)
    if (wkst) result.wkst = wkst

    return result
  } catch {
    return null
  }
}
