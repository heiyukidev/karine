import { addLocalDays, atLocalTime, startOfLocalDay } from '@karine/datetime'
import { getRecurrenceDisplayText } from '@karine/recurrence/display'
import { Priority, type Priority as PriorityValue } from '@karine/types'
import { DateTime } from 'luxon'
import { assign, compact, filter, find, includes, isEqual, map, range, some, toLower, trim, uniq } from 'lodash'
import {
  dueScheduleFormFromApply,
  isDueScheduleRecurrenceSelected,
  planDueScheduleMonth,
  planDueScheduleRecurrenceChoices,
  type DueScheduleClock,
  type DueScheduleFormValues,
} from './dueScheduleChrome'
import { toDueTimeMs } from './dueScheduling'

export type TaskDue =
  | { readonly kind: 'none' }
  | { readonly kind: 'on'; readonly dueTimeMs: number; readonly repeat: string | null }

export type TaskFields = {
  readonly due: TaskDue
  readonly priority: PriorityValue
  readonly tagIds: readonly string[]
  readonly teamId: string
}

export type TickDatePage = 'calendar' | 'time' | 'repeat'
export type TickTagSurface = 'quick-add' | 'sidebar'
export type TickGuard = 'schedule' | 'googleFields'

export type TickFieldCommand =
  | { readonly type: 'setDay'; readonly dayStartMs: number }
  | { readonly type: 'setQuick'; readonly quick: 'today' | 'tomorrow' | 'plus7' | 'none' }
  | { readonly type: 'setTime'; readonly hour: number; readonly minute: number }
  | { readonly type: 'clearTime' }
  | { readonly type: 'setRecurrence'; readonly rrule: string }
  | { readonly type: 'clearRecurrence' }
  | { readonly type: 'clearDue' }
  | { readonly type: 'setPriority'; readonly priority: PriorityValue }
  | { readonly type: 'addTag'; readonly tagId: string }
  | { readonly type: 'removeTag'; readonly tagId: string }
  | { readonly type: 'toggleTag'; readonly tagId: string }
  | { readonly type: 'setTeam'; readonly teamId: string }

export type TaskFieldTouch = {
  readonly due: boolean
  readonly repeat: boolean
  readonly priority: boolean
  readonly team: boolean
}

export type TaskFieldWrite =
  | { readonly kind: 'noop' }
  | { readonly kind: 'due'; readonly due: DueScheduleFormValues }
  | {
      readonly kind: 'patch'
      readonly patch: Partial<{ priority: PriorityValue; tagIds: string[]; teamId: string }>
    }

export type TickTagRef = { readonly id: string; readonly title: string }
export type TickListRef = { readonly id: string; readonly name: string }

export type TickMenuRequest<TTag extends TickTagRef = TickTagRef, TList extends TickListRef = TickListRef> =
  | {
      readonly kind: 'date'
      readonly page: TickDatePage
      readonly anchorMs: number
      readonly fields: TaskFields
      readonly clock: DueScheduleClock
    }
  | { readonly kind: 'priority'; readonly fields: TaskFields }
  | {
      readonly kind: 'lists'
      readonly query: string
      readonly fields: TaskFields
      readonly lists: readonly TList[]
      readonly pickDismisses: boolean
    }
  | {
      readonly kind: 'tags'
      readonly query: string
      readonly surface: TickTagSurface
      readonly fields: TaskFields
      readonly tags: readonly TTag[]
    }
  | { readonly kind: 'pills'; readonly fields: TaskFields; readonly tags: readonly TTag[] }

export type TickCommandRow = {
  readonly id: string
  readonly label: string
  readonly selected: boolean
  readonly command: TickFieldCommand
  readonly dismiss: boolean
  readonly nextPage: TickDatePage | null
}

export type TickMenuView<TTag extends TickTagRef = TickTagRef> =
  | {
      readonly kind: 'date'
      readonly page: TickDatePage
      readonly heading: string
      readonly weekdays: readonly string[]
      readonly cells: readonly (TickCommandRow & {
        readonly day: number
        readonly inMonth: boolean
        readonly isToday: boolean
      })[]
      readonly quickPicks: readonly TickCommandRow[]
      readonly timeSlots: readonly (TickCommandRow & { readonly hour: number; readonly minute: number })[]
      readonly timeLabel: string
      readonly zoneLabel: string
      readonly clearTime: TickFieldCommand | null
      readonly repeatRows: readonly TickCommandRow[]
      readonly repeatLabel: string
      readonly clearDue: TickFieldCommand
      readonly previousMonthAnchorMs: number
      readonly nextMonthAnchorMs: number
      readonly todayAnchorMs: number
    }
  | { readonly kind: 'priority'; readonly flags: readonly (TickCommandRow & { readonly priority: PriorityValue })[] }
  | { readonly kind: 'lists'; readonly rows: readonly TickCommandRow[] }
  | { readonly kind: 'tags'; readonly rows: readonly TickCommandRow[] }
  | { readonly kind: 'pills'; readonly pills: readonly { readonly tag: TTag; readonly command: TickFieldCommand }[] }

type TaskFieldValues = {
  dueDate: Date
  dueTime: Date
  recurrenceRrule: string | null
  priority: PriorityValue
  tagIds: readonly string[]
  teamId: string
}

type CaptureParsedFields = {
  readonly priority?: PriorityValue
  readonly dueTimeMs?: number
  readonly recurrenceRrule?: string
  readonly tagIds?: readonly string[]
  readonly teamId?: string
}

const DUE_TOUCH_COMMANDS = ['setDay', 'setQuick', 'setTime', 'clearTime', 'clearDue'] as const

function assertNever(value: never): never {
  throw new Error(`Unknown tick command: ${JSON.stringify(value)}`)
}

function repeatOf(due: TaskDue): string | null {
  return due.kind === 'on' ? due.repeat : null
}

function onDue(dueTimeMs: number, repeat: string | null): TaskDue {
  return { kind: 'on', dueTimeMs, repeat }
}

function keptWall(due: TaskDue, timezone: string): { hour: number; minute: number } | null {
  if (due.kind !== 'on') return null
  const stamp = DateTime.fromMillis(due.dueTimeMs, { zone: timezone })
  if (stamp.hour === 0 && stamp.minute === 0) return null
  return { hour: stamp.hour, minute: stamp.minute }
}

function keepClock(dayStartMs: number, due: TaskDue, timezone: string): number {
  const wall = keptWall(due, timezone)
  if (!wall) return dayStartMs
  return atLocalTime(dayStartMs, timezone, wall)
}

function withKeptRepeat(dueTimeMs: number, due: TaskDue): TaskDue {
  return onDue(dueTimeMs, repeatOf(due))
}

function ordinal(day: number): string {
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  const mod10 = day % 10
  if (mod10 === 1) return `${day}st`
  if (mod10 === 2) return `${day}nd`
  if (mod10 === 3) return `${day}rd`
  return `${day}th`
}

function repeatPresetLabel(id: string, fallback: string, day: DateTime): string {
  if (id === 'daily') return 'Daily'
  if (id === 'weekly') return `Weekly (${day.toFormat('cccc')})`
  if (id === 'weekdays') return 'Every Weekday (Mon - Fri)'
  if (id === 'monthly') return `Monthly (${ordinal(day.day)})`
  if (id === 'yearly') return `Yearly (${ordinal(day.day)} ${day.toFormat('LLL')})`
  return fallback
}

function timeLabel(due: TaskDue, timezone: string): string {
  const wall = keptWall(due, timezone)
  if (!wall) return ''
  return `${String(wall.hour).padStart(2, '0')}:${String(wall.minute).padStart(2, '0')}`
}

function zoneLabel(clock: DueScheduleClock): string {
  const stamp = DateTime.fromMillis(clock.nowMs, { zone: clock.timezone })
  const city = (clock.timezone.split('/').pop() ?? clock.timezone).split('_').join(' ')
  const hours = stamp.offset / 60
  const gmt = Number.isInteger(hours) ? `GMT${hours >= 0 ? '+' : ''}${hours}` : `GMT${stamp.toFormat('Z')}`
  return `${city}, ${gmt}`
}

function anchorToday(clock: DueScheduleClock, repeat: string | null): TaskDue {
  return onDue(startOfLocalDay(clock.nowMs, clock.timezone), repeat)
}

export function readTaskFields(args: {
  values: TaskFieldValues
  hasDueDate: boolean
  clock: DueScheduleClock
}): TaskFields {
  const timezone = args.clock.timezone
  const dueTimeMs = toDueTimeMs({
    hasDueDate: args.hasDueDate,
    dueDate: args.values.dueDate,
    dueTime: args.values.dueTime,
    timezone,
  })
  const repeat = trim(args.values.recurrenceRrule ?? '') || null
  const due: TaskDue = dueTimeMs == null ? { kind: 'none' } : onDue(dueTimeMs, repeat)
  return {
    due,
    priority: args.values.priority,
    tagIds: map(args.values.tagIds ?? [], (id) => id),
    teamId: args.values.teamId,
  }
}

export function applyTickField(fields: TaskFields, command: TickFieldCommand, clock: DueScheduleClock): TaskFields {
  const timezone = clock.timezone
  switch (command.type) {
    case 'setDay':
      return assign({}, fields, {
        due: withKeptRepeat(keepClock(command.dayStartMs, fields.due, timezone), fields.due),
      })
    case 'setQuick': {
      if (command.quick === 'none') return assign({}, fields, { due: { kind: 'none' } })
      const dayStartMs =
        command.quick === 'today'
          ? startOfLocalDay(clock.nowMs, timezone)
          : command.quick === 'tomorrow'
            ? addLocalDays(clock.nowMs, 1, timezone)
            : addLocalDays(clock.nowMs, 7, timezone)
      return assign({}, fields, { due: withKeptRepeat(keepClock(dayStartMs, fields.due, timezone), fields.due) })
    }
    case 'setTime': {
      const base = fields.due.kind === 'on' ? fields.due.dueTimeMs : startOfLocalDay(clock.nowMs, timezone)
      const dueTimeMs = atLocalTime(base, timezone, { hour: command.hour, minute: command.minute })
      return assign({}, fields, { due: withKeptRepeat(dueTimeMs, fields.due) })
    }
    case 'clearTime': {
      if (fields.due.kind !== 'on') return fields
      return assign({}, fields, {
        due: withKeptRepeat(startOfLocalDay(fields.due.dueTimeMs, timezone), fields.due),
      })
    }
    case 'setRecurrence': {
      if (fields.due.kind === 'none') return assign({}, fields, { due: anchorToday(clock, command.rrule) })
      return assign({}, fields, { due: onDue(fields.due.dueTimeMs, command.rrule) })
    }
    case 'clearRecurrence': {
      if (fields.due.kind !== 'on') return fields
      return assign({}, fields, { due: onDue(fields.due.dueTimeMs, null) })
    }
    case 'clearDue':
      return assign({}, fields, { due: { kind: 'none' } })
    case 'setPriority':
      return assign({}, fields, { priority: command.priority })
    case 'addTag':
      return assign({}, fields, { tagIds: uniq([...fields.tagIds, command.tagId]) })
    case 'removeTag':
      return assign({}, fields, { tagIds: filter(fields.tagIds, (id) => id !== command.tagId) })
    case 'toggleTag':
      return includes(fields.tagIds, command.tagId)
        ? applyTickField(fields, { type: 'removeTag', tagId: command.tagId }, clock)
        : applyTickField(fields, { type: 'addTag', tagId: command.tagId }, clock)
    case 'setTeam':
      return assign({}, fields, { teamId: command.teamId })
    default:
      return assertNever(command)
  }
}

export function tickCommandGuard(command: TickFieldCommand): TickGuard {
  switch (command.type) {
    case 'setDay':
    case 'setQuick':
    case 'setTime':
    case 'clearTime':
    case 'setRecurrence':
    case 'clearRecurrence':
    case 'clearDue':
      return 'schedule'
    case 'setPriority':
    case 'addTag':
    case 'removeTag':
    case 'toggleTag':
    case 'setTeam':
      return 'googleFields'
    default:
      return assertNever(command)
  }
}

export function planTaskFieldWrite(args: {
  snapshot: { values: TaskFieldValues; hasDueDate: boolean }
  command: TickFieldCommand
  clock: DueScheduleClock
}): TaskFieldWrite {
  const before = readTaskFields({
    values: args.snapshot.values,
    hasDueDate: args.snapshot.hasDueDate,
    clock: args.clock,
  })
  const after = applyTickField(before, args.command, args.clock)
  if (isEqual(before, after)) return { kind: 'noop' }
  if (!isEqual(before.due, after.due)) {
    return {
      kind: 'due',
      due: dueScheduleFormFromApply({
        dueTimeMs: after.due.kind === 'on' ? after.due.dueTimeMs : null,
        recurrenceRrule: after.due.kind === 'on' ? after.due.repeat : null,
        clock: args.clock,
      }),
    }
  }
  const patch: Partial<{ priority: PriorityValue; tagIds: string[]; teamId: string }> = {}
  if (before.priority !== after.priority) patch.priority = after.priority
  if (!isEqual(before.tagIds, after.tagIds)) patch.tagIds = map(after.tagIds, (id) => id)
  if (before.teamId !== after.teamId) patch.teamId = after.teamId
  return { kind: 'patch', patch }
}

export function touchFor(touched: TaskFieldTouch, command: TickFieldCommand, fields: TaskFields): TaskFieldTouch {
  if (command.type === 'setRecurrence') {
    return assign({}, touched, {
      repeat: true,
      due: fields.due.kind === 'none' ? true : touched.due,
    })
  }
  if (command.type === 'clearRecurrence') return assign({}, touched, { repeat: true })
  if (includes(DUE_TOUCH_COMMANDS, command.type)) return assign({}, touched, { due: true })
  if (command.type === 'setPriority') return assign({}, touched, { priority: true })
  if (command.type === 'setTeam') return assign({}, touched, { team: true })
  return touched
}

export function resolveCaptureDraftFields(args: {
  menu: TaskFields
  touched: TaskFieldTouch
  parsed: CaptureParsedFields
  clock: DueScheduleClock
}): TaskFields {
  const menuRepeat = repeatOf(args.menu.due)
  let due: TaskDue
  if (args.touched.due) {
    due = args.menu.due
  } else if (args.parsed.dueTimeMs != null) {
    due = onDue(args.parsed.dueTimeMs, null)
  } else {
    due = args.menu.due
  }

  if (args.touched.repeat) {
    if (due.kind === 'on') due = onDue(due.dueTimeMs, menuRepeat)
    else if (menuRepeat) due = anchorToday(args.clock, menuRepeat)
    else due = { kind: 'none' }
  } else if (menuRepeat == null) {
    const parsedRepeat = args.parsed.recurrenceRrule ?? null
    if (parsedRepeat && due.kind === 'on') due = onDue(due.dueTimeMs, parsedRepeat)
    else if (parsedRepeat && !args.touched.due) due = anchorToday(args.clock, parsedRepeat)
  } else if (due.kind === 'on') {
    due = onDue(due.dueTimeMs, menuRepeat)
  } else if (menuRepeat) {
    due = anchorToday(args.clock, menuRepeat)
  }

  return {
    due,
    priority: args.touched.priority ? args.menu.priority : (args.parsed.priority ?? args.menu.priority),
    tagIds: uniq([...(args.menu.tagIds ?? []), ...(args.parsed.tagIds ?? [])]),
    teamId: args.touched.team ? args.menu.teamId : (args.parsed.teamId ?? args.menu.teamId),
  }
}

function row(args: {
  id: string
  label: string
  selected: boolean
  command: TickFieldCommand
  dismiss?: boolean
  nextPage?: TickDatePage | null
}): TickCommandRow {
  return {
    id: args.id,
    label: args.label,
    selected: args.selected,
    command: args.command,
    dismiss: args.dismiss ?? false,
    nextPage: args.nextPage ?? null,
  }
}

function planDate(request: Extract<TickMenuRequest, { kind: 'date' }>): Extract<TickMenuView, { kind: 'date' }> {
  const clock = request.clock
  const timezone = clock.timezone
  const due = request.fields.due
  const month = planDueScheduleMonth({ anchorMs: request.anchorMs, clock })
  const selectedDay = due.kind === 'on' ? startOfLocalDay(due.dueTimeMs, timezone) : null
  const label = timeLabel(due, timezone)
  const quickDay = (quick: 'today' | 'tomorrow' | 'plus7'): number =>
    quick === 'today'
      ? startOfLocalDay(clock.nowMs, timezone)
      : quick === 'tomorrow'
        ? addLocalDays(clock.nowMs, 1, timezone)
        : addLocalDays(clock.nowMs, 7, timezone)
  const quickPicks = map(
    [
      { id: 'today', label: 'Today', quick: 'today' as const },
      { id: 'tomorrow', label: 'Tomorrow', quick: 'tomorrow' as const },
      { id: 'plus7', label: 'Next week', quick: 'plus7' as const },
      { id: 'none', label: 'No date', quick: 'none' as const },
    ],
    (quick) =>
      row({
        id: quick.id,
        label: quick.label,
        selected:
          quick.quick === 'none'
            ? due.kind === 'none'
            : selectedDay != null && selectedDay === quickDay(quick.quick) && label === '',
        command: { type: 'setQuick', quick: quick.quick },
      }),
  )
  const dayMs = startOfLocalDay(due.kind === 'on' ? due.dueTimeMs : clock.nowMs, timezone)
  const day = DateTime.fromMillis(dayMs, { zone: timezone })
  const currentRepeat = repeatOf(due)
  const repeatRows = compact(
    map(planDueScheduleRecurrenceChoices({ dueTimeMs: due.kind === 'on' ? due.dueTimeMs : null, clock }), (choice) => {
      if (!choice.recurrenceRrule) return null
      const selected = isDueScheduleRecurrenceSelected(choice, currentRepeat)
      return row({
        id: choice.id,
        label: repeatPresetLabel(choice.id, choice.label, day),
        selected,
        command: selected ? { type: 'clearRecurrence' } : { type: 'setRecurrence', rrule: choice.recurrenceRrule },
        nextPage: 'calendar',
      })
    }),
  )
  if (currentRepeat && !some(repeatRows, (choice) => choice.selected)) {
    repeatRows.push(
      row({
        id: 'custom',
        label: getRecurrenceDisplayText({ rrule: currentRepeat, timezone, isActive: true }) || 'Custom',
        selected: true,
        command: { type: 'clearRecurrence' },
        nextPage: 'calendar',
      }),
    )
  }
  const wall = keptWall(due, timezone)
  return {
    kind: 'date',
    page: request.page,
    heading: DateTime.fromMillis(request.anchorMs, { zone: timezone }).toFormat('LLLL yyyy'),
    weekdays: month.weekdays,
    cells: map(month.cells, (cell) =>
      assign(
        {},
        row({
          id: String(cell.dayStartMs),
          label: String(cell.day),
          selected: selectedDay === cell.dayStartMs,
          command: { type: 'setDay', dayStartMs: cell.dayStartMs },
        }),
        { day: cell.day, inMonth: cell.inMonth, isToday: cell.isToday },
      ),
    ),
    quickPicks,
    timeSlots: map(range(48), (index) => {
      const hour = Math.floor(index / 2)
      const minute = index % 2 === 0 ? 0 : 30
      const slotLabel = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      return assign(
        {},
        row({
          id: slotLabel,
          label: slotLabel,
          selected: wall != null && wall.hour === hour && wall.minute === minute,
          command: { type: 'setTime', hour, minute },
          nextPage: 'calendar',
        }),
        { hour, minute },
      )
    }),
    timeLabel: label,
    zoneLabel: zoneLabel(clock),
    clearTime: wall ? { type: 'clearTime' } : null,
    repeatRows,
    repeatLabel: find(repeatRows, (choice) => choice.selected)?.label ?? '',
    clearDue: { type: 'clearDue' },
    previousMonthAnchorMs: month.previousMonthAnchorMs,
    nextMonthAnchorMs: month.nextMonthAnchorMs,
    todayAnchorMs: clock.nowMs,
  }
}

function planPriority(fields: TaskFields): Extract<TickMenuView, { kind: 'priority' }> {
  const flags = map(
    [
      { id: 'high', label: 'High', priority: Priority.High },
      { id: 'medium', label: 'Medium', priority: Priority.Medium },
      { id: 'low', label: 'Low', priority: Priority.Low },
      { id: 'none', label: 'None', priority: Priority.Neutral },
    ],
    (flag) =>
      assign(
        {},
        row({
          id: flag.id,
          label: flag.label,
          selected: fields.priority === flag.priority,
          command: { type: 'setPriority', priority: flag.priority },
        }),
        { priority: flag.priority },
      ),
  )
  return { kind: 'priority', flags }
}

export function planTickMenu<TTag extends TickTagRef, TList extends TickListRef>(
  request: TickMenuRequest<TTag, TList>,
): TickMenuView<TTag> {
  if (request.kind === 'date') return planDate(request)
  if (request.kind === 'priority') return planPriority(request.fields)
  if (request.kind === 'lists') {
    const query = toLower(trim(request.query))
    return {
      kind: 'lists',
      rows: map(
        filter(request.lists, (list) => includes(toLower(list.name), query)),
        (list) =>
          row({
            id: list.id,
            label: list.name,
            selected: list.id === request.fields.teamId,
            command: { type: 'setTeam', teamId: list.id },
            dismiss: request.pickDismisses,
          }),
      ),
    }
  }
  if (request.kind === 'tags') {
    const query = toLower(trim(request.query))
    const matched = filter(request.tags, (tag) => includes(toLower(tag.title), query))
    const visible =
      request.surface === 'sidebar' ? filter(matched, (tag) => !includes(request.fields.tagIds, tag.id)) : matched
    return {
      kind: 'tags',
      rows: map(visible, (tag) => {
        const selected = includes(request.fields.tagIds, tag.id)
        return row({
          id: tag.id,
          label: tag.title,
          selected,
          command:
            request.surface === 'sidebar' ? { type: 'addTag', tagId: tag.id } : { type: 'toggleTag', tagId: tag.id },
        })
      }),
    }
  }
  return {
    kind: 'pills',
    pills: map(
      filter(request.tags, (tag) => includes(request.fields.tagIds, tag.id)),
      (tag) => ({ tag, command: { type: 'removeTag' as const, tagId: tag.id } }),
    ),
  }
}
