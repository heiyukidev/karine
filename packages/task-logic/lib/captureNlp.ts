import { addLocalDays, startOfLocalDay } from '@karine/datetime'
import { Priority } from '@karine/types'
import { compact, concat, filter, map, some, sortBy, toLower, trim, uniq } from 'lodash'
import { DateTime } from 'luxon'
import { CORE_DUE_PHRASES, DUE_WEEKDAYS } from './duePhrases'
import {
  deriveTagsFromTitle,
  parseHashTokenSpans,
  resolveUniqueTagForTokenBody,
  tagCatalogForNlp,
  type TagCatalogSource,
} from './titleTags'

export type { TagCatalogSource }

type CapturePriority = typeof Priority.High | typeof Priority.Medium | typeof Priority.Low

export type ParseCaptureTitleOptions = {
  now: Date | number
  timezone?: string
}

export type ParseCaptureTitleResult = {
  cleanedTitle: string
  /** Title with `#` catalog tokens retained for server-side tag derivation on create. */
  titleForCreate: string
  priority?: CapturePriority
  dueTimeMs?: number
  recurrenceRrule?: string
  tagIds: string[]
  hasStructuredFields: boolean
}

type Span = { start: number; end: number }

const UNTITLED = 'Untitled'

const PRIORITY_PATTERNS: Array<{ pattern: RegExp; priority: CapturePriority }> = [
  { pattern: /!high\b/i, priority: Priority.High },
  { pattern: /!medium\b/i, priority: Priority.Medium },
  { pattern: /!low\b/i, priority: Priority.Low },
]

function resolveNow(options: ParseCaptureTitleOptions): DateTime {
  const millis = options.now instanceof Date ? options.now.getTime() : options.now
  return DateTime.fromMillis(millis, { zone: options.timezone })
}

function isWordBoundary(title: string, start: number, end: number): boolean {
  const beforeOk = start === 0 || !/\w/.test(title[start - 1]!)
  const afterOk = end >= title.length || !/\w/.test(title[end]!)
  return beforeOk && afterOk
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end
}

function spanOverlapsAny(span: Span, excluded: Span[]): boolean {
  return some(excluded, (other) => overlaps(span, other))
}

function findLeftmostLongestPhrase(title: string, phrases: readonly string[], excluded: Span[] = []): Span | null {
  const lower = toLower(title)
  const sorted = sortBy(phrases, (phrase) => -phrase.length)
  for (let i = 0; i < title.length; i++) {
    for (const phrase of sorted) {
      const phraseLower = toLower(phrase)
      if (!lower.startsWith(phraseLower, i)) continue
      const end = i + phrase.length
      const span = { start: i, end }
      if (!isWordBoundary(title, i, end)) continue
      if (spanOverlapsAny(span, excluded)) continue
      return span
    }
  }
  return null
}

function findPrioritySpan(title: string): { span: Span; priority: CapturePriority } | null {
  let best: { span: Span; priority: CapturePriority } | null = null
  for (const { pattern, priority } of PRIORITY_PATTERNS) {
    const match = pattern.exec(title)
    if (!match || match.index === undefined) continue
    const span = { start: match.index, end: match.index + match[0].length }
    if (!best || span.start < best.span.start) {
      best = { span, priority }
    }
  }
  return best
}

function weekdayPhrases(prefix: string): string[] {
  return map([...DUE_WEEKDAYS], (day) => `${prefix}${day.name}`)
}

function recurrencePhrases(): string[] {
  return concat(weekdayPhrases('every '), ['every day', 'every week', 'every month', 'daily', 'weekly', 'monthly'])
}

function findNumericDateSpan(
  title: string,
  timezone: string,
  excluded: Span[] = [],
): { span: Span; dueTimeMs: number } | null {
  const patterns: Array<{ regex: RegExp; parse: (match: RegExpMatchArray, zone: string) => DateTime | null }> = [
    {
      regex: /\b(\d{4})-(\d{2})-(\d{2})\b/,
      parse: (match, zone) => {
        const year = Number(match[1])
        const month = Number(match[2])
        const day = Number(match[3])
        const dt = DateTime.fromObject({ year, month, day }, { zone })
        return dt.isValid ? dt : null
      },
    },
    {
      regex: /\b(\d{2})-(\d{2})-(\d{4})\b/,
      parse: (match, zone) => {
        const day = Number(match[1])
        const month = Number(match[2])
        const year = Number(match[3])
        const dt = DateTime.fromObject({ year, month, day }, { zone })
        return dt.isValid ? dt : null
      },
    },
  ]

  let best: { span: Span; dueTimeMs: number } | null = null
  for (const { regex, parse } of patterns) {
    const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`
    const globalRegex = new RegExp(regex.source, flags)
    let match: RegExpExecArray | null
    while ((match = globalRegex.exec(title)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (!isWordBoundary(title, start, end)) continue
      const dt = parse(match, timezone)
      if (!dt) continue
      const dueTimeMs = startOfLocalDay(dt.toMillis(), timezone)
      const candidate = { span: { start, end }, dueTimeMs }
      if (spanOverlapsAny(candidate.span, excluded)) continue
      if (!best || candidate.span.start < best.span.start) {
        best = candidate
      }
    }
  }
  return best
}

function resolveDueFromPhrase(phrase: string, now: DateTime, timezone: string): number | undefined {
  const lower = toLower(trim(phrase))
  const nowMs = now.toMillis()
  const todayStartMs = startOfLocalDay(nowMs, timezone)
  const todayStart = DateTime.fromMillis(todayStartMs, { zone: timezone })

  if (lower === 'today') {
    return todayStartMs
  }
  if (lower === 'tomorrow') {
    return addLocalDays(nowMs, 1, timezone)
  }
  if (lower === 'next week') {
    return addLocalDays(nowMs, 7, timezone)
  }

  for (const day of DUE_WEEKDAYS) {
    if (lower === `next ${day.name}`) {
      let target = todayStart.set({ weekday: day.luxonWeekday })
      if (target <= todayStart) {
        target = target.plus({ weeks: 1 })
      }
      return startOfLocalDay(target.toMillis(), timezone)
    }
    if (lower === day.name) {
      let target = todayStart.set({ weekday: day.luxonWeekday })
      if (target < todayStart) {
        target = target.plus({ weeks: 1 })
      }
      return startOfLocalDay(target.toMillis(), timezone)
    }
  }

  return undefined
}

function resolveRecurrenceFromPhrase(phrase: string): string | undefined {
  const lower = toLower(trim(phrase))
  if (lower === 'every day' || lower === 'daily') return 'FREQ=DAILY'
  if (lower === 'every week' || lower === 'weekly') return 'FREQ=WEEKLY'
  if (lower === 'every month' || lower === 'monthly') return 'FREQ=MONTHLY'
  for (const day of DUE_WEEKDAYS) {
    if (lower === `every ${day.name}`) {
      return `FREQ=WEEKLY;BYDAY=${day.rrule}`
    }
  }
  return undefined
}

function phraseAtSpan(title: string, span: Span): string {
  return title.slice(span.start, span.end)
}

function removeSpans(title: string, spans: Span[]): string {
  const uniqueSpans = uniq(spans.map((span) => `${span.start}:${span.end}`)).map((key) => {
    const [start, end] = key.split(':').map(Number)
    return { start: start!, end: end! }
  })
  const sorted = sortBy(uniqueSpans, (span) => -span.start)
  let result = title
  for (const span of sorted) {
    result = result.slice(0, span.start) + result.slice(span.end)
  }
  return trim(result.replace(/\s+/g, ' '))
}

function findDueMatch(
  title: string,
  timezone: string,
  now: DateTime,
  excluded: Span[] = [],
): { span: Span; dueTimeMs: number } | null {
  const phraseSpan = findLeftmostLongestPhrase(title, CORE_DUE_PHRASES, excluded)
  if (phraseSpan) {
    const phrase = phraseAtSpan(title, phraseSpan)
    const dueTimeMs = resolveDueFromPhrase(phrase, now, timezone)
    if (dueTimeMs !== undefined) {
      return { span: phraseSpan, dueTimeMs }
    }
  }

  const numeric = findNumericDateSpan(title, timezone, excluded)
  if (numeric) {
    return numeric
  }

  return null
}

function findRecurrenceMatch(title: string): { span: Span; recurrenceRrule: string } | null {
  const phraseSpan = findLeftmostLongestPhrase(title, recurrencePhrases())
  if (!phraseSpan) return null
  const phrase = phraseAtSpan(title, phraseSpan)
  const recurrenceRrule = resolveRecurrenceFromPhrase(phrase)
  if (!recurrenceRrule) return null
  return { span: phraseSpan, recurrenceRrule }
}

export function parseCaptureTitle(
  rawTitle: string,
  tagCatalog: TagCatalogSource[],
  options: ParseCaptureTitleOptions,
): ParseCaptureTitleResult {
  const title = rawTitle ?? ''
  const timezone = trim(options.timezone ?? '')
  const hasTimezone = timezone !== ''
  const now = hasTimezone ? resolveNow({ now: options.now, timezone }) : null

  const priorityMatch = findPrioritySpan(title)
  const recurrenceMatch = hasTimezone ? findRecurrenceMatch(title) : null
  const excludedSpans = recurrenceMatch ? [recurrenceMatch.span] : []
  const dueMatch = hasTimezone && now ? findDueMatch(title, timezone, now, excludedSpans) : null

  const spansToStrip = filter(
    [priorityMatch?.span, dueMatch?.span, recurrenceMatch?.span],
    (span): span is Span => span != null,
  )

  const nlpStripped = removeSpans(title, spansToStrip)
  const { cleanedTitle: tagStrippedTitle, tagIds } = deriveTagsFromTitle(nlpStripped, tagCatalogForNlp(tagCatalog))

  const cleanedTitle = tagStrippedTitle ? tagStrippedTitle : UNTITLED
  let titleForCreate = nlpStripped || UNTITLED
  if (cleanedTitle === UNTITLED && tagIds.length > 0 && nlpStripped) {
    titleForCreate = trim(`${UNTITLED} ${nlpStripped}`)
  }

  let dueTimeMs = dueMatch?.dueTimeMs
  const recurrenceRrule = recurrenceMatch?.recurrenceRrule

  if (recurrenceRrule && dueTimeMs === undefined && hasTimezone && now) {
    dueTimeMs = startOfLocalDay(now.toMillis(), timezone)
  }

  const hasStructuredFields =
    priorityMatch != null || dueTimeMs !== undefined || recurrenceRrule !== undefined || tagIds.length > 0

  return {
    cleanedTitle,
    titleForCreate,
    ...(priorityMatch ? { priority: priorityMatch.priority } : {}),
    ...(dueTimeMs !== undefined ? { dueTimeMs } : {}),
    ...(recurrenceRrule ? { recurrenceRrule } : {}),
    tagIds,
    hasStructuredFields,
  }
}

export type AddTaskListSource = { id: string; name: string }

export type AddTaskTitleMark = {
  start: number
  end: number
  kind: 'tag' | 'priority' | 'list' | 'due' | 'recurrence'
  priority?: CapturePriority
}

export type AddTaskTitlePlan = {
  marks: AddTaskTitleMark[]
  remainder: string
  priority?: CapturePriority
  dueTimeMs?: number
  recurrenceRrule?: string
  tagIds: string[]
  teamId?: string
}

function findListMark(
  title: string,
  lists: AddTaskListSource[],
  excluded: Span[],
): { span: Span; teamId: string } | null {
  let best: { span: Span; teamId: string } | null = null
  for (let i = 0; i < title.length; i++) {
    const trigger = title[i]
    if (trigger !== '~' && trigger !== '^') continue
    if (i > 0 && /\w/.test(title[i - 1]!)) continue
    let end = i + 1
    while (end < title.length && !/\s/.test(title[end]!)) end++
    const body = title.slice(i + 1, end)
    if (!body) continue
    const span = { start: i, end }
    if (spanOverlapsAny(span, excluded)) continue
    const matches = filter(lists, (list) => toLower(list.name) === toLower(body))
    if (matches.length !== 1) continue
    if (!best || span.start < best.span.start) best = { span, teamId: matches[0]!.id }
  }
  return best
}

export function planAddTaskTitleMarks(args: {
  title: string
  tags: TagCatalogSource[]
  lists: AddTaskListSource[]
  nowMs: number
  timezone: string
}): AddTaskTitlePlan {
  const title = args.title ?? ''
  const timezone = trim(args.timezone)
  const now = timezone ? resolveNow({ now: args.nowMs, timezone }) : null
  const listMatch = findListMark(title, args.lists, [])
  const excluded = listMatch ? [listMatch.span] : []
  const priorityMatch = findPrioritySpan(title)
  if (priorityMatch && !spanOverlapsAny(priorityMatch.span, excluded)) excluded.push(priorityMatch.span)
  const recurrenceMatch = now ? findRecurrenceMatch(title) : null
  if (recurrenceMatch && !spanOverlapsAny(recurrenceMatch.span, excluded)) excluded.push(recurrenceMatch.span)
  const dueMatch = now ? findDueMatch(title, timezone, now, excluded) : null
  if (dueMatch) excluded.push(dueMatch.span)

  const catalog = tagCatalogForNlp(args.tags)
  const tagMarks = compact(
    map(parseHashTokenSpans(title), (span) => {
      const hit = resolveUniqueTagForTokenBody(span.body, catalog)
      if (!hit) return null
      const markSpan = { start: span.start, end: span.end }
      if (spanOverlapsAny(markSpan, excluded)) return null
      return { start: span.start, end: span.end, tagId: hit.id }
    }),
  )

  const marks = sortBy(
    compact([
      listMatch ? { start: listMatch.span.start, end: listMatch.span.end, kind: 'list' as const } : null,
      priorityMatch && !spanOverlapsAny(priorityMatch.span, listMatch ? [listMatch.span] : [])
        ? {
            start: priorityMatch.span.start,
            end: priorityMatch.span.end,
            kind: 'priority' as const,
            priority: priorityMatch.priority,
          }
        : null,
      recurrenceMatch && excluded.some((span) => span === recurrenceMatch.span)
        ? { start: recurrenceMatch.span.start, end: recurrenceMatch.span.end, kind: 'recurrence' as const }
        : null,
      dueMatch ? { start: dueMatch.span.start, end: dueMatch.span.end, kind: 'due' as const } : null,
      ...map(tagMarks, (mark) => ({ start: mark.start, end: mark.end, kind: 'tag' as const })),
    ]),
    (mark) => mark.start,
  )

  return {
    marks,
    remainder: removeSpans(
      title,
      map(marks, (mark) => ({ start: mark.start, end: mark.end })),
    ),
    ...(priorityMatch && marks.some((mark) => mark.kind === 'priority') ? { priority: priorityMatch.priority } : {}),
    ...(dueMatch ? { dueTimeMs: dueMatch.dueTimeMs } : {}),
    ...(recurrenceMatch && marks.some((mark) => mark.kind === 'recurrence')
      ? { recurrenceRrule: recurrenceMatch.recurrenceRrule }
      : {}),
    tagIds: map(tagMarks, (mark) => mark!.tagId),
    ...(listMatch ? { teamId: listMatch.teamId } : {}),
  }
}

export function captureTitleHasParseableFields(
  rawTitle: string,
  tagCatalog: TagCatalogSource[],
  options: ParseCaptureTitleOptions,
): boolean {
  return parseCaptureTitle(rawTitle, tagCatalog, options).hasStructuredFields
}
