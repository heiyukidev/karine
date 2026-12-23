import { getUserTimezone } from '@karine/datetime'
import {
  assign,
  castArray,
  cloneDeep,
  compact,
  defaults,
  forEach,
  get,
  head,
  isEmpty,
  isNil,
  map,
  omit,
  omitBy,
  pick,
  reduce,
  trim,
} from 'lodash'

import {
  attachmentSubmitErrorMessage,
  attachmentValidationSubmitCode,
  hasStagedAttachments,
  validateStagedAttachmentCandidate,
  type StagedTaskAttachment,
} from './attachSession'
import { uploadAttachmentFile, type AttachStorageUploadFetch } from './attachStorageUpload'
import { captureTitleHasParseableFields, type ParseCaptureTitleOptions, type TagCatalogSource } from './captureNlp'
import {
  resolveCaptureCreatePolicy,
  toCaptureCreateInput,
  type CaptureCreateInput,
  type CaptureCreatePolicyResult,
  type CaptureCreateViewDefaults,
} from './captureCreatePolicy'

export { attachmentSubmitErrorMessage }
export type { StagedTaskAttachment }

export type CaptureComposeValues = {
  title: string
  teamId: string
  stagedAttachments: StagedTaskAttachment[]
}

export type CaptureSessionOptions = {
  now?: number
  timezone?: string
  tagCatalog?: TagCatalogSource[]
  viewDefaults?: CaptureCreateViewDefaults
}

export type CaptureCreatePayload = CaptureCreatePolicyResult

export type CreateSheetDefaultsInput = {
  teamId?: string
}

type CaptureOpenDefaultsInput = {
  draft: CaptureComposeValues | null
  sheetDefaults: CreateSheetDefaultsInput
  sessionActive: boolean
  sessionDefaults?: Partial<CaptureComposeValues>
  listBaselineTeamId: string
}

type CaptureOpenDefaults = {
  idleDefaults: CaptureComposeValues
  mergedDefaults: CaptureComposeValues
  resolvedDefaultTeamId: string
  warmDefaults: CaptureComposeValues
  sessionDefaults: CaptureComposeValues
}

type CaptureDismissDecision = { action: 'clear-and-reset' } | { action: 'retain-draft'; values: CaptureComposeValues }

type CaptureDismissInput = {
  skipDraft: boolean
  baseline: CaptureComposeValues | null
  currentValues: CaptureComposeValues
  meaningfulWorkOptions?: CaptureSessionOptions
}

type CaptureSheetDraftOpenInput = {
  sheetDefaults: CreateSheetDefaultsInput
  sessionActive: boolean
  sessionDefaults?: Partial<CaptureComposeValues>
  inboxTeamId?: string | null
}

type CaptureSheetDraftOpenEffect = CaptureOpenDefaults & {
  hadDraft: boolean
}

type CreatePanelOpenTransitionInput = {
  isOpen: boolean
  wasOpen: boolean
}

type CreatePanelTeamBackfillInput = {
  isOpen: boolean
  currentTeamId: string
  baselineTeamId: string
}

type CaptureOpenTransitionInput = {
  isOpen: boolean
  wasOpen: boolean
  hadDraft: boolean
  sessionDefaults: CaptureComposeValues
  currentTeamId: string
}

type CaptureOpenTransitionPlan =
  | { type: 'closed' }
  | { type: 'idle' }
  | { type: 'full-reset'; sessionDefaults: CaptureComposeValues; hadDraft: boolean }
  | { type: 'backfill'; teamId: string }
  | { type: 'noop' }

export type CaptureSheetFormPort = {
  readTeamId: () => string
  readValues: () => CaptureComposeValues
  reset: (values: CaptureComposeValues) => void
  setTeamId: (teamId: string) => void
}

export type CaptureSheetLifecycle = {
  wasOpen: boolean
  baseline: CaptureComposeValues | null
  skipDraftOnDismiss: boolean
  warmDefaults: CaptureComposeValues | null
}

export type CaptureOpenApplyInput = CaptureSheetDraftOpenInput & {
  isOpen: boolean
}

export type CaptureOpenApplyResult = {
  sheetOpened?: { hadDraft: boolean }
}

export type CaptureDismissApplyInput = {
  meaningfulWorkOptions?: CaptureSessionOptions
}

let draft: CaptureComposeValues | null = null

function getCaptureTaskDraft(): CaptureComposeValues | null {
  return draft ? cloneDeep(draft) : null
}

function setCaptureTaskDraft(next: CaptureComposeValues | null): void {
  draft = next ? cloneDeep(next) : null
}

function resolvedTeamIdParam(value?: string | string[] | null): string {
  const resolved = trim(head(compact(castArray(value ?? ''))) ?? '')
  if (resolved === '' || (resolved.startsWith('[') && resolved.endsWith(']'))) {
    return ''
  }
  return resolved
}

function captureNlpParseOptions(now: number = Date.now()): ParseCaptureTitleOptions {
  return { now, timezone: getUserTimezone() }
}

function resolveNlpParseOptions(options: CaptureSessionOptions = {}): ParseCaptureTitleOptions {
  const parsedDefaults = captureNlpParseOptions(options.now)
  return {
    now: options.now ?? parsedDefaults.now,
    timezone: options.timezone ?? parsedDefaults.timezone,
  }
}

export function canSubmitCapture(current: CaptureComposeValues, options: CaptureSessionOptions = {}): boolean {
  if (trim(current.title)) return true
  if (hasStagedAttachments(current.stagedAttachments)) return true
  const parseOptions = resolveNlpParseOptions(options)
  return captureTitleHasParseableFields(current.title, options.tagCatalog ?? [], parseOptions)
}

export function resolveCaptureSubmit(
  rawTitle: string,
  stagedAttachments: StagedTaskAttachment[] | undefined,
  tagCatalog: TagCatalogSource[],
  options: CaptureSessionOptions = {},
): CaptureCreatePayload {
  const attachments = stagedAttachments ?? []
  return resolveCaptureCreatePolicy({
    rawTitle,
    tagCatalog,
    parseOptions: resolveNlpParseOptions(options),
    hasAttachments: !isEmpty(attachments),
    viewDefaults: options.viewDefaults,
  })
}

export type CaptureSubmitUploadDeps = {
  generateUrl: () => Promise<string>
  register: (args: { storageId: string; contentType: string; fileName: string; sizeBytes: number }) => Promise<unknown>
  fetch?: AttachStorageUploadFetch
}

export type CaptureCreateTaskArgs = CaptureCreateInput & {
  attachmentStorageIds?: string[]
}

export type CaptureCreateSubmitDeps = CaptureSubmitUploadDeps &
  CaptureSessionOptions & {
    createTask: (args: CaptureCreateTaskArgs) => Promise<unknown>
  }

export type CaptureCreateSubmitResult = { type: 'skip' } | { type: 'created' }

async function uploadCaptureSubmitAttachments(
  staged: StagedTaskAttachment[] | undefined,
  deps: CaptureSubmitUploadDeps,
): Promise<string[]> {
  const attachments = staged ?? []
  if (isEmpty(attachments)) {
    return []
  }

  forEach(attachments, (attachment, index) => {
    const validationError = validateStagedAttachmentCandidate(index, attachment)
    if (validationError) {
      throw new Error(attachmentValidationSubmitCode(validationError))
    }
  })

  const fetch = deps.fetch
  if (!fetch) {
    throw new Error('attachment_upload_failed')
  }

  try {
    return await Promise.all(
      map(attachments, async (attachment) =>
        uploadAttachmentFile(
          {
            generateUrl: deps.generateUrl,
            fetch,
            register: deps.register,
          },
          pick(attachment, ['uri', 'contentType', 'fileName', 'sizeBytes']),
        ),
      ),
    )
  } catch (error) {
    console.error('Attachment upload failed:', error)
    if (error instanceof Error && error.message.startsWith('attachment_')) {
      throw error
    }
    throw new Error('attachment_upload_failed')
  }
}

export async function submitCaptureCreate(
  values: CaptureComposeValues,
  deps: CaptureCreateSubmitDeps,
): Promise<CaptureCreateSubmitResult> {
  const rawTitle = get(values, 'title', '')
  const stagedAttachments = get(values, 'stagedAttachments') ?? []
  const tagCatalog = deps.tagCatalog ?? []
  const teamId = resolvedTeamIdParam(get(values, 'teamId', ''))
  const policy = resolveCaptureSubmit(rawTitle, stagedAttachments, tagCatalog, deps)
  const input = toCaptureCreateInput(policy, {
    teamId,
    rawTitle,
    timezone: resolveNlpParseOptions(deps).timezone,
  })

  if (!input || isEmpty(teamId)) {
    return { type: 'skip' }
  }

  const attachmentStorageIds = await uploadCaptureSubmitAttachments(stagedAttachments, deps)
  await deps.createTask(assign({}, input, !isEmpty(attachmentStorageIds) ? { attachmentStorageIds } : {}))
  return { type: 'created' }
}

function emptyCaptureFormValues(): CaptureComposeValues {
  return {
    title: '',
    teamId: '',
    stagedAttachments: [],
  }
}

export function resolveCaptureFormValues(overlay?: Partial<CaptureComposeValues>): CaptureComposeValues {
  return defaults(assign({}, overlay), emptyCaptureFormValues())
}

function firstResolvedTeamId(...candidates: Array<string | undefined | null>): string {
  return reduce(candidates, (resolved: string, candidate) => resolved || resolvedTeamIdParam(candidate), '')
}

export function resolveCaptureComposeTeamId(...candidates: Array<string | undefined | null>): string {
  return firstResolvedTeamId(...candidates)
}

function overlayWithoutUnresolvedTeamId(overlay?: Partial<CaptureComposeValues> | null): Partial<CaptureComposeValues> {
  if (!overlay) {
    return {}
  }
  const teamId = resolvedTeamIdParam(get(overlay, 'teamId'))
  if (teamId) {
    return assign({}, overlay, { teamId })
  }
  return omit(overlay, 'teamId')
}

function sheetDefaultsPartial(sheetDefaults: CreateSheetDefaultsInput): Partial<CaptureComposeValues> {
  return omitBy(
    { teamId: firstResolvedTeamId(sheetDefaults.teamId) || undefined },
    isNil,
  ) as Partial<CaptureComposeValues>
}

function shouldFullResetOnOpen(input: CreatePanelOpenTransitionInput): boolean {
  return input.isOpen && !input.wasOpen
}

function resolveCreatePanelTeamBackfill(input: CreatePanelTeamBackfillInput): string | null {
  if (!input.isOpen) {
    return null
  }
  const currentTeamId = firstResolvedTeamId(input.currentTeamId)
  const baselineTeamId = firstResolvedTeamId(input.baselineTeamId)
  if (isEmpty(currentTeamId) && !isEmpty(baselineTeamId)) {
    return baselineTeamId
  }
  return null
}

function planCaptureOpenTransition(input: CaptureOpenTransitionInput): CaptureOpenTransitionPlan {
  if (!input.isOpen) {
    return { type: input.wasOpen ? 'closed' : 'idle' }
  }

  if (shouldFullResetOnOpen({ isOpen: input.isOpen, wasOpen: input.wasOpen })) {
    return {
      type: 'full-reset',
      sessionDefaults: input.sessionDefaults,
      hadDraft: input.hadDraft,
    }
  }

  const teamId = resolveCreatePanelTeamBackfill({
    isOpen: input.isOpen,
    currentTeamId: input.currentTeamId,
    baselineTeamId: get(input.sessionDefaults, 'teamId', ''),
  })
  if (teamId) {
    return { type: 'backfill', teamId }
  }
  return { type: 'noop' }
}

function resolveCreateListBaselineTeamId(options: {
  sheetTeamId?: string
  sessionTeamId?: string
  inboxTeamId?: string | null
}): string {
  return firstResolvedTeamId(options.sheetTeamId, options.sessionTeamId, options.inboxTeamId)
}

function computeCaptureOpenDefaults(input: CaptureOpenDefaultsInput): CaptureOpenDefaults {
  const complete = (overlay: Partial<CaptureComposeValues>) => resolveCaptureFormValues(overlay)

  const draftValues = overlayWithoutUnresolvedTeamId(input.draft)
  const fromSheet = sheetDefaultsPartial(input.sheetDefaults)
  const sessionOverlay = overlayWithoutUnresolvedTeamId(input.sessionDefaults)

  const idlePartial = assign({}, draftValues, fromSheet)
  const mergedPartial = input.sessionActive ? assign({}, draftValues, fromSheet, sessionOverlay) : idlePartial

  const resolvedDefaultTeamId = firstResolvedTeamId(get(mergedPartial, 'teamId'), input.listBaselineTeamId)
  const idleDefaults = complete(idlePartial)
  const mergedDefaults = input.sessionActive ? complete(mergedPartial) : idleDefaults

  const warmDefaults = complete(
    assign({}, idlePartial, {
      title: get(idlePartial, 'title', ''),
      teamId: firstResolvedTeamId(get(idlePartial, 'teamId'), input.listBaselineTeamId),
      stagedAttachments: get(idlePartial, 'stagedAttachments', []),
    }),
  )

  const sessionDefaults = complete(
    assign({}, mergedPartial, {
      title: get(mergedPartial, 'title', ''),
      teamId: firstResolvedTeamId(get(mergedPartial, 'teamId'), resolvedDefaultTeamId, input.listBaselineTeamId),
      stagedAttachments: get(mergedPartial, 'stagedAttachments', []),
    }),
  )

  return {
    idleDefaults,
    mergedDefaults,
    resolvedDefaultTeamId,
    warmDefaults,
    sessionDefaults,
  }
}

function decideCaptureDismiss(params: CaptureDismissInput): CaptureDismissDecision | null {
  if (params.skipDraft) {
    return { action: 'clear-and-reset' }
  }
  if (!params.baseline) {
    return null
  }
  if (canSubmitCapture(params.currentValues, params.meaningfulWorkOptions ?? {})) {
    return {
      action: 'retain-draft',
      values: cloneDeep(params.currentValues),
    }
  }
  return { action: 'clear-and-reset' }
}

function openCaptureSheetDraft(input: CaptureSheetDraftOpenInput): CaptureSheetDraftOpenEffect {
  const storedDraft = getCaptureTaskDraft()
  const listBaselineTeamId = resolveCreateListBaselineTeamId({
    sheetTeamId: input.sheetDefaults.teamId,
    sessionTeamId: get(input.sessionDefaults, 'teamId'),
    inboxTeamId: input.inboxTeamId,
  })
  return assign(
    {},
    computeCaptureOpenDefaults(
      assign({}, input, {
        draft: storedDraft,
        listBaselineTeamId,
      }),
    ),
    {
      hadDraft: storedDraft !== null,
    },
  )
}

function dismissCaptureSheetDraft(params: CaptureDismissInput): CaptureDismissDecision | null {
  const decision = decideCaptureDismiss(params)
  if (decision?.action === 'clear-and-reset') {
    draft = null
  } else if (decision?.action === 'retain-draft') {
    setCaptureTaskDraft(decision.values)
  }
  return decision
}

export function clearCaptureSheetDraft(): void {
  draft = null
}

export function createCaptureSheetLifecycle(): CaptureSheetLifecycle {
  return {
    wasOpen: false,
    baseline: null,
    skipDraftOnDismiss: false,
    warmDefaults: null,
  }
}

export function applyCaptureOpen(
  lifecycle: CaptureSheetLifecycle,
  input: CaptureOpenApplyInput,
  form: CaptureSheetFormPort,
): CaptureOpenApplyResult {
  const opened = openCaptureSheetDraft(
    pick(input, ['sheetDefaults', 'sessionActive', 'sessionDefaults', 'inboxTeamId']),
  )
  assign(lifecycle, { warmDefaults: opened.warmDefaults })

  const plan = planCaptureOpenTransition({
    isOpen: input.isOpen,
    wasOpen: lifecycle.wasOpen,
    hadDraft: opened.hadDraft,
    sessionDefaults: opened.sessionDefaults,
    currentTeamId: form.readTeamId(),
  })
  assign(lifecycle, { wasOpen: input.isOpen })

  if (plan.type === 'full-reset') {
    assign(lifecycle, {
      skipDraftOnDismiss: false,
      baseline: cloneDeep(plan.sessionDefaults),
    })
    form.reset(plan.sessionDefaults)
    return { sheetOpened: { hadDraft: plan.hadDraft } }
  }

  if (plan.type === 'backfill') {
    form.setTeamId(plan.teamId)
    if (lifecycle.baseline && isEmpty(firstResolvedTeamId(get(lifecycle.baseline, 'teamId')))) {
      assign(lifecycle.baseline, { teamId: plan.teamId })
    }
  }

  return {}
}

export function applyCaptureDismiss(
  lifecycle: CaptureSheetLifecycle,
  input: CaptureDismissApplyInput,
  form: CaptureSheetFormPort,
): void {
  const decision = dismissCaptureSheetDraft({
    skipDraft: lifecycle.skipDraftOnDismiss,
    baseline: lifecycle.baseline,
    currentValues: form.readValues(),
    meaningfulWorkOptions: input.meaningfulWorkOptions,
  })
  assign(lifecycle, { skipDraftOnDismiss: false, baseline: null })
  if (decision?.action === 'clear-and-reset') {
    form.reset(lifecycle.warmDefaults ?? resolveCaptureFormValues())
  }
}

export function markCaptureCreateSuccess(lifecycle: CaptureSheetLifecycle): void {
  assign(lifecycle, { skipDraftOnDismiss: true })
  clearCaptureSheetDraft()
}
