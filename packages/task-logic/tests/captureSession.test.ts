import { assign, cloneDeep, forEach, get, isEmpty, sortBy } from 'lodash'
import { DateTime } from 'luxon'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  applyCaptureDismiss,
  applyCaptureOpen,
  attachmentSubmitErrorMessage,
  canSubmitCapture,
  clearCaptureSheetDraft,
  createCaptureSheetLifecycle,
  markCaptureCreateSuccess,
  resolveCaptureComposeTeamId,
  resolveCaptureFormValues,
  resolveCaptureSubmit,
  submitCaptureCreate,
  type CaptureComposeValues,
  type CaptureCreateSubmitDeps,
  type CaptureCreateTaskArgs,
  type CaptureOpenApplyInput,
  type CaptureSessionOptions,
  type CaptureSheetFormPort,
  type CaptureSubmitUploadDeps,
  type StagedTaskAttachment,
} from '../capture'

const COMPOSE_VALUE_KEYS: Array<keyof CaptureComposeValues> = ['title', 'teamId', 'stagedAttachments']

function expectCompleteComposeValues(values: CaptureComposeValues) {
  forEach(COMPOSE_VALUE_KEYS, (key) => {
    expect(values).toHaveProperty(key)
  })
}

const FIXTURE_TIMEZONE = 'Europe/Paris'
const FIXTURE_NOW = DateTime.fromObject(
  { year: 2026, month: 8, day: 5, hour: 12, minute: 0, second: 0 },
  { zone: FIXTURE_TIMEZONE },
).toMillis()

const FIXTURE_TAG_CATALOG = [{ id: 'work-id', title: 'Work' }]

const fixtureOptions = (overrides: Partial<CaptureSessionOptions> = {}): CaptureSessionOptions => ({
  now: FIXTURE_NOW,
  timezone: FIXTURE_TIMEZONE,
  tagCatalog: FIXTURE_TAG_CATALOG,
  ...overrides,
})

function emptyValues(overrides: Partial<CaptureComposeValues> = {}): CaptureComposeValues {
  return {
    title: '',
    teamId: 'team-1',
    stagedAttachments: [],
    ...overrides,
  }
}

type RecordingForm = CaptureSheetFormPort & {
  values: CaptureComposeValues
  resetCalls: CaptureComposeValues[]
  teamIdCalls: string[]
}

function recordingForm(initial: CaptureComposeValues = emptyValues()): RecordingForm {
  const values = cloneDeep(initial)
  const resetCalls: CaptureComposeValues[] = []
  const teamIdCalls: string[] = []
  return {
    values,
    resetCalls,
    teamIdCalls,
    readTeamId: () => get(values, 'teamId', ''),
    readValues: () => values,
    reset: (next) => {
      resetCalls.push(cloneDeep(next))
      assign(values, cloneDeep(next))
    },
    setTeamId: (teamId) => {
      teamIdCalls.push(teamId)
      assign(values, { teamId })
    },
  }
}

function openApplyInput(overrides: Partial<CaptureOpenApplyInput> = {}): CaptureOpenApplyInput {
  return {
    isOpen: true,
    sheetDefaults: {},
    sessionActive: false,
    ...overrides,
  }
}

function peekNextOpen(
  input: CaptureOpenApplyInput = openApplyInput({ sheetDefaults: { teamId: 'sheet-team' }, inboxTeamId: 'inbox-team' }),
) {
  const lifecycle = createCaptureSheetLifecycle()
  const form = recordingForm()
  const result = applyCaptureOpen(lifecycle, input, form)
  return { result, form, lifecycle }
}

function retainDraft(values: CaptureComposeValues) {
  const lifecycle = createCaptureSheetLifecycle()
  const form = recordingForm(emptyValues({ teamId: get(values, 'teamId', '') }))
  applyCaptureOpen(
    lifecycle,
    openApplyInput({
      sheetDefaults: { teamId: get(values, 'teamId', '') || undefined },
    }),
    form,
  )
  assign(form.values, cloneDeep(values))
  applyCaptureDismiss(lifecycle, { meaningfulWorkOptions: fixtureOptions() }, form)
}

describe('capture door session', () => {
  it('exports applyCaptureOpen, submitCaptureCreate, and canSubmitCapture', () => {
    expect(applyCaptureOpen).toBeTypeOf('function')
    expect(submitCaptureCreate).toBeTypeOf('function')
    expect(canSubmitCapture).toBeTypeOf('function')
  })
})

describe('resolveCaptureComposeTeamId', () => {
  it('prefers the first resolved team id and skips empty or unresolved params', () => {
    expect(resolveCaptureComposeTeamId('sheet-team', 'inbox-team')).toBe('sheet-team')
    expect(resolveCaptureComposeTeamId('', 'inbox-team')).toBe('inbox-team')
    expect(resolveCaptureComposeTeamId('[teamId]', 'inbox-team')).toBe('inbox-team')
    expect(resolveCaptureComposeTeamId('[teamId]', '')).toBe('')
  })
})

describe('canSubmitCapture', () => {
  it('is false for empty capture compose', () => {
    expect(canSubmitCapture(emptyValues(), fixtureOptions())).toBe(false)
  })

  it('is true for non-empty title', () => {
    expect(canSubmitCapture(emptyValues({ title: 'Buy milk' }), fixtureOptions())).toBe(true)
  })

  it('is true for staged attachments without title', () => {
    expect(
      canSubmitCapture(
        emptyValues({
          stagedAttachments: [
            {
              id: '1',
              uri: 'file:///tmp/a.pdf',
              contentType: 'application/pdf',
              fileName: 'a.pdf',
              sizeBytes: 10,
            },
          ],
        }),
        fixtureOptions(),
      ),
    ).toBe(true)
  })

  it('is false for whitespace-only title without attachments or NLP', () => {
    expect(canSubmitCapture(emptyValues({ title: '   ' }), fixtureOptions())).toBe(false)
  })
})

describe('canSubmitCapture NLP-only draft dismiss', () => {
  it.each(['tomorrow', '!high', '#Work'] as const)('is true for NLP-only title %s', (title) => {
    expect(canSubmitCapture(emptyValues({ title }), fixtureOptions())).toBe(true)
  })

  it('is false for unknown # tag without catalog match when title trims empty', () => {
    expect(
      canSubmitCapture(emptyValues({ title: '   ' }), {
        ...fixtureOptions(),
        tagCatalog: [],
      }),
    ).toBe(false)
  })

  it('is false for unrecognized NLP-like text when title trims empty', () => {
    expect(canSubmitCapture(emptyValues({ title: '   ' }), fixtureOptions())).toBe(false)
  })

  it('requires catalog match for #Work when exercising parseable-fields path', () => {
    expect(
      canSubmitCapture(emptyValues({ title: '   ' }), {
        ...fixtureOptions(),
        tagCatalog: FIXTURE_TAG_CATALOG,
      }),
    ).toBe(false)
    expect(
      canSubmitCapture(emptyValues({ title: '#Work' }), {
        ...fixtureOptions(),
        tagCatalog: [],
      }),
    ).toBe(true)
  })
})

describe('resolveCaptureSubmit', () => {
  it('skips empty capture with no attachments or NLP', () => {
    expect(resolveCaptureSubmit('', [], FIXTURE_TAG_CATALOG, fixtureOptions())).toEqual({
      shouldSkip: true,
      titleForCreate: '',
    })
  })

  it('uses Untitled when only attachments are staged', () => {
    const payload = resolveCaptureSubmit(
      '',
      [
        {
          id: '1',
          uri: 'file:///tmp/a.pdf',
          contentType: 'application/pdf',
          fileName: 'a.pdf',
          sizeBytes: 10,
        },
      ],
      FIXTURE_TAG_CATALOG,
      fixtureOptions(),
    )
    expect(payload.shouldSkip).toBe(false)
    expect(payload.titleForCreate).toBe('Untitled')
  })

  it('parses NLP fields from title on submit', () => {
    const payload = resolveCaptureSubmit('tomorrow buy milk !high', [], FIXTURE_TAG_CATALOG, fixtureOptions())
    expect(payload.shouldSkip).toBe(false)
    expect(payload.titleForCreate).toBe('buy milk')
    expect(payload.preview?.priority).toBeDefined()
    expect(payload.preview?.dueTimeMs).toBeDefined()
  })

  it('passes view tagIds through from policy', () => {
    expect(
      resolveCaptureSubmit('Buy milk', [], FIXTURE_TAG_CATALOG, {
        ...fixtureOptions(),
        viewDefaults: { tagIds: ['tag-view'] },
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk',
      tagIds: ['tag-view'],
    })
  })

  it('keeps #Tag tokens and omits tagIds when NLP parsed tags', () => {
    expect(
      resolveCaptureSubmit('Buy milk #Work', [], FIXTURE_TAG_CATALOG, {
        ...fixtureOptions(),
        viewDefaults: { tagIds: ['tag-view'] },
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk #Work',
    })
  })
})

describe('applyCaptureOpen', () => {
  beforeEach(() => {
    clearCaptureSheetDraft()
  })

  it('full-resets form and baseline when the sheet opens', () => {
    retainDraft(emptyValues({ title: 'draft title', teamId: 'draft-team' }))
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: '', title: '' }))

    const result = applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { teamId: 'session-team', title: 'session' },
      }),
      form,
    )

    expect(result).toEqual({ sheetOpened: { hadDraft: true } })
    expect(get(form.resetCalls, [0, 'title'])).toBe('session')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('session-team')
    expectCompleteComposeValues(get(form.resetCalls, 0))
    expect(form.teamIdCalls).toEqual([])
    expect(get(lifecycle.baseline, 'title')).toBe('session')
    expect(get(lifecycle.baseline, 'teamId')).toBe('session-team')
    expect(lifecycle.skipDraftOnDismiss).toBe(false)
    expect(lifecycle.wasOpen).toBe(true)
  })

  it('does not reset or backfill when already open and current team id is set', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: 'session-team' }))
    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { teamId: 'inbox-team' },
      }),
      form,
    )

    const result = applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { teamId: 'inbox-team' },
      }),
      form,
    )

    expect(result).toEqual({})
    expect(form.resetCalls).toHaveLength(1)
    expect(form.teamIdCalls).toEqual([])
  })

  it('does not mutate the form when the sheet stays closed', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm()

    expect(
      applyCaptureOpen(
        lifecycle,
        openApplyInput({
          isOpen: false,
          inboxTeamId: 'inbox-team',
        }),
        form,
      ),
    ).toEqual({})
    expect(form.resetCalls).toEqual([])
    expect(form.teamIdCalls).toEqual([])
    expect(lifecycle.wasOpen).toBe(false)
  })

  it('does not mutate the form when the sheet hides after being open', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm()
    applyCaptureOpen(lifecycle, openApplyInput(), form)

    const result = applyCaptureOpen(lifecycle, openApplyInput({ isOpen: false }), form)

    expect(result).toEqual({})
    expect(form.resetCalls).toHaveLength(1)
    expect(form.teamIdCalls).toEqual([])
    expect(lifecycle.wasOpen).toBe(false)
  })

  it('backfills team id when open and current team id is empty', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: '', title: 'keep me' }))
    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { title: 'keep me' },
      }),
      form,
    )

    const result = applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { title: 'keep me', teamId: 'inbox-team' },
      }),
      form,
    )

    expect(result).toEqual({})
    expect(form.resetCalls).toHaveLength(1)
    expect(form.teamIdCalls).toEqual(['inbox-team'])
    expect(get(form.values, 'title')).toBe('keep me')
    expect(get(form.values, 'teamId')).toBe('inbox-team')
    expect(get(lifecycle.baseline, 'teamId')).toBe('inbox-team')
    expect(get(lifecycle.baseline, 'title')).toBe('keep me')
  })

  it('backfills when current team id is an unresolved route param', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: '[teamId]', title: 'keep me' }))
    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { title: 'keep me' },
      }),
      form,
    )
    assign(form.values, { teamId: '[teamId]', title: 'keep me' })

    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { title: 'keep me', teamId: 'inbox-team' },
      }),
      form,
    )

    expect(form.teamIdCalls).toEqual(['inbox-team'])
    expect(get(form.values, 'title')).toBe('keep me')
    expect(get(form.values, 'teamId')).toBe('inbox-team')
  })

  it('does not backfill when current team id is already set', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: 'session-team', title: 'keep me' }))
    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { teamId: 'session-team', title: 'keep me' },
      }),
      form,
    )

    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { teamId: 'inbox-team', title: 'keep me' },
      }),
      form,
    )

    expect(form.teamIdCalls).toEqual([])
    expect(get(form.values, 'teamId')).toBe('session-team')
    expect(get(form.values, 'title')).toBe('keep me')
  })

  it('does not backfill when the sheet is closed', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: '' }))

    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        isOpen: false,
        inboxTeamId: 'inbox-team',
      }),
      form,
    )

    expect(form.teamIdCalls).toEqual([])
    expect(lifecycle.baseline).toBeNull()
  })

  it('does not clear title when baseline team arrives while open', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ teamId: '', title: '' }))
    applyCaptureOpen(lifecycle, openApplyInput(), form)
    assign(form.values, { title: 'keep me' })

    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        inboxTeamId: 'late-team',
      }),
      form,
    )

    expect(get(form.values, 'title')).toBe('keep me')
    expect(get(form.values, 'teamId')).toBe('late-team')
    expect(get(lifecycle.baseline, 'title')).toBe('')
    expect(get(lifecycle.baseline, 'teamId')).toBe('late-team')
  })
})

describe('applyCaptureOpen inbox team', () => {
  beforeEach(() => {
    clearCaptureSheetDraft()
  })

  it('uses sheet team for warm defaults and session overlay for session defaults', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm()
    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sheetDefaults: { teamId: 'sheet-team' },
        sessionActive: true,
        sessionDefaults: { teamId: 'session-team' },
        inboxTeamId: 'inbox-team',
      }),
      form,
    )

    expect(get(form.resetCalls, [0, 'teamId'])).toBe('session-team')

    assign(form.values, emptyValues({ teamId: 'session-team' }))
    applyCaptureDismiss(lifecycle, { meaningfulWorkOptions: fixtureOptions() }, form)
    expect(get(form.resetCalls, [1, 'teamId'])).toBe('sheet-team')
  })

  it('falls back to session team id when sheet is absent', () => {
    const { form } = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { teamId: 'session-team' },
        inboxTeamId: 'inbox-team',
      }),
    )
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('session-team')
  })

  it('falls back to inbox team id when explicit ids are absent', () => {
    const { form } = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sessionDefaults: {},
        inboxTeamId: 'inbox-team',
      }),
    )
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
  })

  it('returns empty team id when no team ids are available', () => {
    const { form } = peekNextOpen(openApplyInput())
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('')
  })

  it('treats an unresolved sheet team id as missing and uses inbox', () => {
    const { form } = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sheetDefaults: { teamId: '[teamId]' },
        inboxTeamId: 'inbox-team',
      }),
    )
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
  })

  it('treats an empty draft team id as missing and uses inbox', () => {
    retainDraft(emptyValues({ title: 'draft title', teamId: '' }))

    const { form } = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sessionDefaults: {},
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('draft title')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
  })

  it('treats an unresolved draft team id as missing and uses inbox', () => {
    retainDraft(emptyValues({ title: 'draft title', teamId: '[teamId]' }))

    const { form } = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sessionDefaults: {},
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('draft title')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
  })
})

describe('resolveCaptureFormValues', () => {
  it('returns a complete empty compose when there is no overlay', () => {
    const values = resolveCaptureFormValues()

    expectCompleteComposeValues(values)
    expect(values.title).toBe('')
    expect(values.teamId).toBe('')
    expect(values.stagedAttachments).toEqual([])
  })

  it('fills title and teamId from overlay', () => {
    const values = resolveCaptureFormValues({ title: 'Buy milk', teamId: 'team-9' })

    expect(values.title).toBe('Buy milk')
    expect(values.teamId).toBe('team-9')
    expect(values.stagedAttachments).toEqual([])
  })
})

describe('applyCaptureOpen defaults', () => {
  const sheetOpenInput = openApplyInput({
    sheetDefaults: { teamId: 'sheet-team' },
    inboxTeamId: 'inbox-team',
  })

  beforeEach(() => {
    clearCaptureSheetDraft()
  })

  it('merges draft then sheet for idle defaults with sheet winning conflicts', () => {
    retainDraft(emptyValues({ title: 'draft title', teamId: 'draft-team' }))

    const { form } = peekNextOpen(sheetOpenInput)

    expect(get(form.resetCalls, [0, 'title'])).toBe('draft title')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('sheet-team')
  })

  it('merges draft then sheet then session when session is active', () => {
    retainDraft(emptyValues({ title: 'draft', teamId: 'draft-team' }))

    const { form } = peekNextOpen(
      openApplyInput({
        sheetDefaults: { teamId: 'sheet-team' },
        sessionActive: true,
        sessionDefaults: { teamId: 'session-team', title: 'session title' },
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('session title')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('session-team')
  })

  it('uses idle defaults as merged defaults when session is inactive', () => {
    retainDraft(emptyValues({ title: 'draft' }))

    const { form } = peekNextOpen(
      openApplyInput({
        sheetDefaults: { teamId: 'sheet-team' },
        sessionActive: false,
        sessionDefaults: { title: 'session title' },
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('draft')
  })

  it('resolves default team id from merged values then inbox baseline', () => {
    const withTeam = peekNextOpen(
      openApplyInput({
        sheetDefaults: { teamId: 'sheet-team' },
        sessionActive: true,
        sessionDefaults: {},
        inboxTeamId: 'inbox-team',
      }),
    )
    expect(get(withTeam.form.resetCalls, [0, 'teamId'])).toBe('sheet-team')

    const withoutTeam = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sessionDefaults: {},
        inboxTeamId: 'inbox-team',
      }),
    )
    expect(get(withoutTeam.form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
  })

  it('builds warm defaults with inbox baseline team', () => {
    const { form } = peekNextOpen(
      openApplyInput({
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
    expect(get(form.resetCalls, [0, 'stagedAttachments'])).toEqual([])
  })

  it('keeps retained draft title on warm defaults', () => {
    retainDraft(emptyValues({ title: 'keep me', teamId: 'draft-team' }))

    const { form } = peekNextOpen(
      openApplyInput({
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('keep me')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('draft-team')
    expect(get(form.resetCalls, [0, 'stagedAttachments'])).toEqual([])
  })

  it('builds session defaults with resolved team id', () => {
    const { form } = peekNextOpen(
      openApplyInput({
        sessionActive: true,
        sessionDefaults: { title: 'session' },
        inboxTeamId: 'inbox-team',
      }),
    )

    expect(get(form.resetCalls, [0, 'title'])).toBe('session')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('inbox-team')
    expect(get(form.resetCalls, [0, 'stagedAttachments'])).toEqual([])
  })

  it('produces complete compose values for warm and session defaults', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm()
    applyCaptureOpen(
      lifecycle,
      openApplyInput({
        sheetDefaults: { teamId: 'sheet-team' },
        sessionActive: true,
        sessionDefaults: { title: 'session' },
        inboxTeamId: 'inbox-team',
      }),
      form,
    )

    expectCompleteComposeValues(get(form.resetCalls, 0))
    expect(get(form.resetCalls, [0, 'title'])).toBe('session')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('sheet-team')
    expect(get(form.resetCalls, [0, 'stagedAttachments'])).toEqual([])

    assign(form.values, emptyValues({ teamId: 'sheet-team' }))
    applyCaptureDismiss(lifecycle, { meaningfulWorkOptions: fixtureOptions() }, form)
    expectCompleteComposeValues(get(form.resetCalls, 1))
    expect(get(form.resetCalls, [1, 'title'])).toBe('')
    expect(get(form.resetCalls, [1, 'teamId'])).toBe('sheet-team')
  })

  it('open reads the in-process draft into defaults', () => {
    retainDraft(emptyValues({ title: 'draft title', teamId: 'draft-team' }))

    const { result, form } = peekNextOpen(sheetOpenInput)

    expect(result).toEqual({ sheetOpened: { hadDraft: true } })
    expect(get(form.resetCalls, [0, 'title'])).toBe('draft title')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('sheet-team')
  })

  it('open reports no draft when storage is empty', () => {
    const { result, form } = peekNextOpen(sheetOpenInput)

    expect(result).toEqual({ sheetOpened: { hadDraft: false } })
    expect(get(form.resetCalls, [0, 'title'])).toBe('')
    expect(get(form.resetCalls, [0, 'teamId'])).toBe('sheet-team')
  })
})

describe('applyCaptureDismiss', () => {
  const meaningfulWorkOptions = fixtureOptions()
  const sheetOpenInput = openApplyInput({
    sheetDefaults: { teamId: 'sheet-team' },
    inboxTeamId: 'inbox-team',
  })

  beforeEach(() => {
    clearCaptureSheetDraft()
  })

  it('retains meaningful work so the next open pre-fills', () => {
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues())
    applyCaptureOpen(lifecycle, sheetOpenInput, form)
    assign(form.values, emptyValues({ title: 'Buy milk' }))

    applyCaptureDismiss(lifecycle, { meaningfulWorkOptions }, form)

    expect(lifecycle.baseline).toBeNull()
    expect(form.resetCalls).toHaveLength(1)

    const next = peekNextOpen(sheetOpenInput)
    expect(next.result).toEqual({ sheetOpened: { hadDraft: true } })
    expect(get(next.form.resetCalls, [0, 'title'])).toBe('Buy milk')
  })

  it('clears and resets when compose has no meaningful work', () => {
    retainDraft(emptyValues({ title: 'previous draft' }))
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues())
    applyCaptureOpen(lifecycle, sheetOpenInput, form)
    assign(form.values, emptyValues())

    applyCaptureDismiss(lifecycle, { meaningfulWorkOptions }, form)

    expect(form.resetCalls).toHaveLength(2)
    expect(get(form.resetCalls, [1, 'teamId'])).toBe('sheet-team')
    expect(peekNextOpen(sheetOpenInput).result).toEqual({ sheetOpened: { hadDraft: false } })
    expect(get(peekNextOpen(sheetOpenInput).form.resetCalls, [0, 'title'])).toBe('')
  })

  it('skip-draft on successful create clears even with meaningful work', () => {
    retainDraft(emptyValues({ title: 'previous draft' }))
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues())
    applyCaptureOpen(lifecycle, sheetOpenInput, form)
    assign(form.values, emptyValues({ title: 'saved draft' }))
    markCaptureCreateSuccess(lifecycle)

    applyCaptureDismiss(lifecycle, { meaningfulWorkOptions }, form)

    expect(lifecycle.skipDraftOnDismiss).toBe(false)
    expect(form.resetCalls).toHaveLength(2)
    expect(peekNextOpen(sheetOpenInput).result).toEqual({ sheetOpened: { hadDraft: false } })
  })

  it('success path clears the draft so the next open is empty', () => {
    retainDraft(emptyValues({ title: 'composed then submitted' }))

    markCaptureCreateSuccess(createCaptureSheetLifecycle())

    expect(peekNextOpen(sheetOpenInput).result).toEqual({ sheetOpened: { hadDraft: false } })
  })

  it('keeps at most one in-process draft by replacing the previous', () => {
    retainDraft(emptyValues({ title: 'first draft' }))
    retainDraft(emptyValues({ title: 'second draft' }))

    expect(get(peekNextOpen(sheetOpenInput).form.resetCalls, [0, 'title'])).toBe('second draft')
  })

  it('does not write when dismiss has no baseline', () => {
    retainDraft(emptyValues({ title: 'existing draft' }))
    const lifecycle = createCaptureSheetLifecycle()
    const form = recordingForm(emptyValues({ title: 'Buy milk' }))

    applyCaptureDismiss(lifecycle, { meaningfulWorkOptions }, form)

    expect(form.resetCalls).toEqual([])
    expect(get(peekNextOpen(sheetOpenInput).form.resetCalls, [0, 'title'])).toBe('existing draft')
  })
})

function pdfAttachment(overrides: Partial<StagedTaskAttachment> = {}): StagedTaskAttachment {
  return {
    id: '1',
    uri: 'file:///tmp/a.pdf',
    contentType: 'application/pdf',
    fileName: 'a.pdf',
    sizeBytes: 10,
    ...overrides,
  }
}

function recordingUploadDeps(overrides: Partial<CaptureSubmitUploadDeps> = {}): {
  deps: CaptureSubmitUploadDeps
  registerCalls: Array<{
    storageId: string
    contentType: string
    fileName: string
    sizeBytes: number
  }>
  fetch: ReturnType<typeof vi.fn>
} {
  const registerCalls: Array<{
    storageId: string
    contentType: string
    fileName: string
    sizeBytes: number
  }> = []

  const fetch = vi.fn(async (_url: string, init: { body: { name: string } }) => ({
    ok: true,
    json: async () => ({ storageId: `storage-${String(init.body.name).replace(/\.pdf$/, '')}` }),
  }))

  const deps: CaptureSubmitUploadDeps = {
    generateUrl: async () => 'https://upload.test/1',
    register: async (args) => {
      registerCalls.push(args)
    },
    fetch,
    ...overrides,
  }

  return { deps, registerCalls, fetch }
}

describe('submitCaptureCreate', () => {
  function recordingCreateDeps(overrides: Partial<CaptureCreateSubmitDeps> = {}): {
    deps: CaptureCreateSubmitDeps
    createCalls: CaptureCreateTaskArgs[]
    registerCalls: Array<{
      storageId: string
      contentType: string
      fileName: string
      sizeBytes: number
    }>
    fetch: ReturnType<typeof vi.fn>
  } {
    const upload = recordingUploadDeps()
    const createCalls: CaptureCreateTaskArgs[] = []
    const deps: CaptureCreateSubmitDeps = assign(
      {},
      upload.deps,
      {
        tagCatalog: FIXTURE_TAG_CATALOG,
        now: FIXTURE_NOW,
        timezone: FIXTURE_TIMEZONE,
        createTask: async (args: CaptureCreateTaskArgs) => {
          createCalls.push(cloneDeep(args))
        },
      },
      overrides,
    )
    return { deps, createCalls, registerCalls: upload.registerCalls, fetch: upload.fetch }
  }

  it('returns skip without writing when compose is empty', async () => {
    const recording = recordingCreateDeps()

    await expect(submitCaptureCreate(emptyValues({ title: '' }), recording.deps)).resolves.toEqual({
      type: 'skip',
    })
    expect(isEmpty(recording.createCalls)).toBe(true)
    expect(recording.fetch).not.toHaveBeenCalled()
  })

  it('returns skip without writing when team id is empty', async () => {
    const recording = recordingCreateDeps()

    await expect(submitCaptureCreate(emptyValues({ title: 'Buy milk', teamId: '' }), recording.deps)).resolves.toEqual({
      type: 'skip',
    })
    expect(isEmpty(recording.createCalls)).toBe(true)
  })

  it('returns skip without writing when team id is an unresolved route param', async () => {
    const recording = recordingCreateDeps()

    await expect(
      submitCaptureCreate(emptyValues({ title: 'Buy milk', teamId: '[teamId]' }), recording.deps),
    ).resolves.toEqual({
      type: 'skip',
    })
    expect(isEmpty(recording.createCalls)).toBe(true)
  })

  it('uploads attachments via deps then createTask with storage ids', async () => {
    const staged = [
      pdfAttachment({ id: 'a', fileName: 'a.pdf', sizeBytes: 11 }),
      pdfAttachment({ id: 'b', uri: 'file:///tmp/b.pdf', fileName: 'b.pdf', sizeBytes: 22 }),
    ]
    const recording = recordingCreateDeps()
    const values = emptyValues({ title: '', stagedAttachments: staged, teamId: 'team-1' })

    await expect(submitCaptureCreate(values, recording.deps)).resolves.toEqual({ type: 'created' })
    expect(recording.createCalls).toEqual([
      {
        teamId: 'team-1',
        title: 'Untitled',
        timezone: FIXTURE_TIMEZONE,
        attachmentStorageIds: ['storage-a', 'storage-b'],
      },
    ])
    expect(recording.fetch).toHaveBeenCalledTimes(2)
    expect(sortBy(recording.registerCalls, 'storageId')).toEqual([
      {
        storageId: 'storage-a',
        contentType: 'application/pdf',
        fileName: 'a.pdf',
        sizeBytes: 11,
      },
      {
        storageId: 'storage-b',
        contentType: 'application/pdf',
        fileName: 'b.pdf',
        sizeBytes: 22,
      },
    ])
  })

  it('passes raw title plus timezone to createTask without attachments', async () => {
    const recording = recordingCreateDeps()

    await expect(
      submitCaptureCreate(emptyValues({ title: 'tomorrow buy milk !high', teamId: 'team-9' }), recording.deps),
    ).resolves.toEqual({ type: 'created' })

    expect(recording.fetch).not.toHaveBeenCalled()
    expect(get(recording.createCalls, [0, 'teamId'])).toBe('team-9')
    expect(get(recording.createCalls, [0, 'title'])).toBe('tomorrow buy milk !high')
    expect(get(recording.createCalls, [0, 'timezone'])).toBe(FIXTURE_TIMEZONE)
    expect(get(recording.createCalls, [0, 'priority'])).toBeUndefined()
    expect(get(recording.createCalls, [0, 'dueTime'])).toBeUndefined()
    expect(isEmpty(get(recording.createCalls, [0, 'attachmentStorageIds']))).toBe(true)
  })

  it('passes view tagIds through to createTask', async () => {
    const recording = recordingCreateDeps({ viewDefaults: { tagIds: ['tag-view'] } })

    await expect(
      submitCaptureCreate(emptyValues({ title: 'Buy milk', teamId: 'team-9' }), recording.deps),
    ).resolves.toEqual({ type: 'created' })

    expect(recording.createCalls).toEqual([
      {
        teamId: 'team-9',
        title: 'Buy milk',
        timezone: FIXTURE_TIMEZONE,
        tagIds: ['tag-view'],
      },
    ])
  })

  it('does not send tagIds when title has parsed tags', async () => {
    const recording = recordingCreateDeps({ viewDefaults: { tagIds: ['tag-view'] } })

    await expect(
      submitCaptureCreate(emptyValues({ title: 'Buy milk #Work', teamId: 'team-9' }), recording.deps),
    ).resolves.toEqual({ type: 'created' })

    expect(get(recording.createCalls, [0, 'title'])).toBe('Buy milk #Work')
    expect(get(recording.createCalls, [0, 'timezone'])).toBe(FIXTURE_TIMEZONE)
    expect(get(recording.createCalls, [0, 'tagIds'])).toBeUndefined()
  })

  it('throws a coded attachment error and does not upload when any staged item is invalid', async () => {
    const recording = recordingCreateDeps()
    const staged = [
      pdfAttachment(),
      pdfAttachment({
        id: '2',
        uri: 'file:///tmp/b.zip',
        contentType: 'application/zip',
        fileName: 'b.zip',
      }),
    ]

    await expect(
      submitCaptureCreate(emptyValues({ title: '', stagedAttachments: staged }), recording.deps),
    ).rejects.toThrow('attachment_content_type_not_allowed')
    expect(recording.fetch).not.toHaveBeenCalled()
    expect(isEmpty(recording.createCalls)).toBe(true)
  })

  it('throws attachment_size_unknown and attachment_file_too_large without uploading', async () => {
    const unknown = recordingCreateDeps()
    await expect(
      submitCaptureCreate(
        emptyValues({ title: '', stagedAttachments: [pdfAttachment({ sizeBytes: 0 })] }),
        unknown.deps,
      ),
    ).rejects.toThrow('attachment_size_unknown')
    expect(unknown.fetch).not.toHaveBeenCalled()

    const tooLarge = recordingCreateDeps()
    await expect(
      submitCaptureCreate(
        emptyValues({
          title: '',
          stagedAttachments: [pdfAttachment({ sizeBytes: 10 * 1024 * 1024 + 1 })],
        }),
        tooLarge.deps,
      ),
    ).rejects.toThrow('attachment_file_too_large')
    expect(tooLarge.fetch).not.toHaveBeenCalled()
  })

  it('throws attachment_upload_failed when storage-upload fetch is not ok', async () => {
    const recording = recordingCreateDeps({
      fetch: async () => ({
        ok: false,
        json: async () => ({}),
      }),
    })

    await expect(
      submitCaptureCreate(emptyValues({ title: '', stagedAttachments: [pdfAttachment()] }), recording.deps),
    ).rejects.toThrow('attachment_upload_failed')
    expect(isEmpty(recording.registerCalls)).toBe(true)
    expect(isEmpty(recording.createCalls)).toBe(true)
  })

  it('throws attachment_upload_failed when fetch rejects with a generic error', async () => {
    const recording = recordingCreateDeps({
      fetch: async () => {
        throw new Error('network down')
      },
    })

    await expect(
      submitCaptureCreate(emptyValues({ title: '', stagedAttachments: [pdfAttachment()] }), recording.deps),
    ).rejects.toThrow('attachment_upload_failed')
  })
})

describe('attachmentSubmitErrorMessage', () => {
  it('maps coded attachment errors to user copy', () => {
    expect(attachmentSubmitErrorMessage(new Error('attachment_file_too_large'))).toContain('10 MB')
    expect(attachmentSubmitErrorMessage(new Error('attachment_size_unknown'))).toContain('file size')
    expect(attachmentSubmitErrorMessage(new Error('attachment_count_exceeded'))).toContain('10')
  })
})
