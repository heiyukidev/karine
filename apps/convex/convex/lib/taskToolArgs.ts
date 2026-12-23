import { fromPairs, includes, isPlainObject, map, omitBy, toPairs } from 'lodash'
import { z, type ZodTypeAny } from 'zod'
import { getCatalogEntry, jsonSchemaPropertyToZod } from './taskToolCatalog'

type TaskIdArgs = { taskId?: string }
type TagIdArgs = { tagId?: string }
type TeamIdArgs = { teamId?: string }
type OrgIdArgs = { orgId?: string }
type HabitPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly'

export type UpdateRecurrenceArg = {
  rrule: string
  timezone: string
  isActive: boolean
  exceptionOccurrences?: number[]
  exceptionDates?: number[]
  endAt?: number
  previousTaskId?: string
  rootTaskId?: string
}

/**
 * The args of each executed task tool, as the catalog's schema checks them. Every field is optional here: which
 * ones a tool needs depends on the tool, so the
 * executor says what is missing. The catalog's JSON schema is the source; this type is its static face.
 */
export type TaskToolArgs = {
  list_tasks: TeamIdArgs & {
    status?: string
    priority?: string
    tagIds?: string[]
    afterDueDate?: number
    beforeDueDate?: number
    title?: string
  }
  get_task: TaskIdArgs
  create_task: TeamIdArgs & {
    title?: string
    description?: string
    priority?: string
    tagIds?: string[]
    dueTime?: number
    timezone?: string
    /** `isActive` isn't in the schema: a new Recurrence starts active, and the executor refuses `false`. */
    recurrence?: { rrule: string; timezone: string; isActive?: boolean }
    attachmentStorageIds?: string[]
  }
  update_task: TaskIdArgs &
    TeamIdArgs & {
      title?: string
      description?: string
      priority?: string
      status?: string
      tagIds?: string[]
      /** null clears it. */
      dueTime?: number | null
      /** null clears it. */
      endTime?: number | null
      /** null removes the Recurrence. */
      recurrence?: UpdateRecurrenceArg | null
      updateAllNext?: boolean
    }
  complete_task: TaskIdArgs
  delete_task: TaskIdArgs
  uncomplete_task: TaskIdArgs
  skip_occurrence: TaskIdArgs
  unarchive_task: TaskIdArgs
  hard_delete_task: TaskIdArgs
  pause_series: TaskIdArgs
  reenable_series: TaskIdArgs
  apply_catch_up_decision: TaskIdArgs & OrgIdArgs & { decision?: string; timezone?: string }
  list_review_cards: OrgIdArgs & { kind?: string; timezone?: string; taskIds?: string[] }
  apply_review_decision: TaskIdArgs &
    OrgIdArgs & {
      kind?: string
      decision?: string
      listId?: string
      habitId?: string
      target?: number
      timezone?: string
      date?: string
    }
  list_habits: OrgIdArgs
  edit_habit: { habitId?: string; title?: string; target?: number; period?: HabitPeriod; interval?: number }
  list_tags: TeamIdArgs
  create_tag: TeamIdArgs & { title?: string; color?: string }
  update_tag: TagIdArgs & { title?: string; color?: string; status?: string }
  archive_tag: TagIdArgs
  delete_tag: TagIdArgs
  share_task: TaskIdArgs & { contactId?: string }
  unshare_task: TaskIdArgs & { contactId?: string }
  place_task: TaskIdArgs & TeamIdArgs
  toggle_my_done: TaskIdArgs & { myDone?: boolean }
  add_task_attachments: TaskIdArgs & { storageIds?: string[] }
  remove_task_attachment: TaskIdArgs & { attachmentId?: string }
  list_teams: OrgIdArgs
  update_team: TeamIdArgs & { name?: string }
  archive_team: TeamIdArgs
  unarchive_team: TeamIdArgs
  delete_team: TeamIdArgs
  create_team: OrgIdArgs & { name?: string }
  move_tasks: TeamIdArgs & { taskIds?: string[] }
  update_tasks: TeamIdArgs & { taskIds?: string[]; addTagIds?: string[]; removeTagIds?: string[] }
}

export type TaskToolName = keyof TaskToolArgs

export type ParsedTaskToolArgs<N extends TaskToolName> =
  | { ok: true; args: TaskToolArgs[N] }
  | { ok: false; message: string }

/** A null here means "clear it"; anywhere else a null is read as left out. */
const CLEARABLE_FIELDS: Partial<Record<TaskToolName, string[]>> = {
  update_task: ['dueTime', 'endTime', 'recurrence'],
}

const parsers = new Map<string, ZodTypeAny>()

const parserFor = (name: TaskToolName): ZodTypeAny => {
  const cached = parsers.get(name)
  if (cached) return cached
  const entry = getCatalogEntry(name)
  const properties = entry?.properties ?? {}
  const clearable = CLEARABLE_FIELDS[name] ?? []
  const parser = z.looseObject(
    fromPairs(
      map(toPairs(properties), ([key, property]) => {
        const schema = jsonSchemaPropertyToZod(property, { loose: true })
        return [key, includes(clearable, key) ? schema.nullable().optional() : schema.optional()]
      }),
    ),
  )
  parsers.set(name, parser)
  return parser
}

/** ": dueTime must be a number" — the first thing wrong, in words a model can act on. */
const issueText = (issue: z.core.$ZodIssue | undefined): string => {
  if (issue === undefined) return ''
  const field = issue.path.join('.')
  if (field === '') return ''
  if (issue.code === 'invalid_value') return `: ${field} must be one of ${issue.values.join(', ')}`
  if (issue.code === 'invalid_type')
    return `: ${field} must be ${issue.expected === 'array' ? 'a list' : `a ${issue.expected}`}`
  return `: ${field} is invalid`
}

/**
 * Checks a task tool's args against the catalog's schema, the same one MCP clients are
 * given. Keys the schema doesn't name pass through untouched; a null is read as left out unless it clears a field.
 */
export const parseTaskToolArgs = <N extends TaskToolName>(name: N, raw: unknown): ParsedTaskToolArgs<N> => {
  const clearable = CLEARABLE_FIELDS[name] ?? []
  const sent = isPlainObject(raw) ? (raw as Record<string, unknown>) : {}
  const present = omitBy(sent, (value, key) => value === null && !includes(clearable, key))
  const parsed = parserFor(name).safeParse(present)
  if (!parsed.success) {
    return { ok: false, message: `Invalid ${name} arguments${issueText(parsed.error.issues[0])}` }
  }
  return { ok: true, args: parsed.data as TaskToolArgs[N] }
}
