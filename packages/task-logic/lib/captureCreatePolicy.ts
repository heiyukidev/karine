import { Priority, type TaskInput } from '@karine/types'
import type { RecurrenceAttach } from '@karine/types/series'
import { assign, isEmpty, pick, trim } from 'lodash'
import { parseCaptureTitle, type ParseCaptureTitleOptions, type TagCatalogSource } from './captureNlp'

export type CaptureCreateViewDefaults = {
  tagIds?: string[]
  dueTime?: number
}

export type ResolveCaptureCreatePolicyInput = {
  rawTitle: string
  tagCatalog: TagCatalogSource[]
  parseOptions: ParseCaptureTitleOptions
  hasAttachments?: boolean
  teamId?: string
  requireTeamId?: boolean
  viewDefaults?: CaptureCreateViewDefaults
}

export type CaptureCreatePolicyPreview = {
  priority?: typeof Priority.High | typeof Priority.Medium | typeof Priority.Low
  /** NLP due only; not view default. */
  dueTimeMs?: number
  recurrence?: RecurrenceAttach
}

export type CaptureCreatePolicyResult = {
  shouldSkip: boolean
  titleForCreate: string
  preview?: CaptureCreatePolicyPreview
  tagIds?: string[]
  /** View-default due only; NLP due stays in preview.dueTimeMs. */
  viewDueTimeMs?: number
}

export type CaptureCreateInput = TaskInput & { timezone?: string }

export type CaptureCreateInputIo = {
  teamId: string
  rawTitle?: string
  timezone?: string
}

const skipResult = (): CaptureCreatePolicyResult => ({
  shouldSkip: true,
  titleForCreate: '',
})

const CREATE_PASSTHROUGH_KEYS = ['tagIds'] as const

export function toCaptureCreateInput(
  policy: CaptureCreatePolicyResult,
  io: CaptureCreateInputIo,
): CaptureCreateInput | null {
  if (policy.shouldSkip) {
    return null
  }

  const composeTitle = trim(io.rawTitle ?? '')
  const timezone = trim(io.timezone ?? '')

  return assign(
    {
      title: composeTitle || policy.titleForCreate,
      teamId: trim(io.teamId),
    },
    timezone !== '' ? { timezone } : {},
    pick(policy, CREATE_PASSTHROUGH_KEYS),
    policy.viewDueTimeMs !== undefined ? { dueTime: policy.viewDueTimeMs } : {},
  )
}

export function resolveCaptureCreatePolicy(input: ResolveCaptureCreatePolicyInput): CaptureCreatePolicyResult {
  const {
    rawTitle,
    tagCatalog,
    parseOptions,
    hasAttachments = false,
    teamId,
    requireTeamId = false,
    viewDefaults,
  } = input

  const trimmedTitle = trim(rawTitle)
  const trimmedTeamId = trim(teamId ?? '')
  const hasRawTitle = !isEmpty(trimmedTitle)

  if (requireTeamId) {
    if (!hasRawTitle || isEmpty(trimmedTeamId)) {
      return skipResult()
    }
  }

  const parsed = parseCaptureTitle(trimmedTitle, tagCatalog, parseOptions)

  if (!requireTeamId && !hasRawTitle && !hasAttachments && !parsed.hasStructuredFields) {
    return skipResult()
  }

  const titleForCreate = requireTeamId || hasRawTitle ? parsed.titleForCreate : parsed.cleanedTitle

  const nlpDueTimeMs = parsed.dueTimeMs
  const viewDueTimeMs =
    nlpDueTimeMs === undefined && viewDefaults?.dueTime !== undefined ? viewDefaults.dueTime : undefined

  const recurrence: RecurrenceAttach | undefined =
    parsed.recurrenceRrule && parseOptions.timezone
      ? {
          rrule: parsed.recurrenceRrule,
          timezone: parseOptions.timezone,
          isActive: true,
        }
      : undefined

  const tagIds =
    parsed.tagIds.length === 0 && viewDefaults?.tagIds !== undefined && !isEmpty(viewDefaults.tagIds)
      ? viewDefaults.tagIds
      : undefined

  const preview: CaptureCreatePolicyPreview = assign(
    {},
    parsed.priority ? { priority: parsed.priority } : {},
    nlpDueTimeMs !== undefined ? { dueTimeMs: nlpDueTimeMs } : {},
    recurrence ? { recurrence } : {},
  )

  return {
    shouldSkip: false,
    titleForCreate,
    ...(!isEmpty(preview) ? { preview } : {}),
    ...(tagIds ? { tagIds } : {}),
    ...(viewDueTimeMs !== undefined ? { viewDueTimeMs } : {}),
  }
}
