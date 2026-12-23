import { Priority } from '@karine/types'
import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { resolveCaptureCreatePolicy, toCaptureCreateInput } from '../capture'

const FIXTURE_TIMEZONE = 'Europe/Paris'
const FIXTURE_NOW = DateTime.fromObject(
  { year: 2026, month: 8, day: 5, hour: 12, minute: 0, second: 0 },
  { zone: FIXTURE_TIMEZONE },
).toMillis()

const TAG_CATALOG = [
  { _id: 'work-id', title: 'Work', teamId: 'team-house' },
  { id: 'personal-id', title: 'Personal', teamId: 'team-inbox' },
]

const parseOptions = () => ({ now: FIXTURE_NOW, timezone: FIXTURE_TIMEZONE })

function midnight(year: number, month: number, day: number): number {
  return DateTime.fromObject({ year, month, day }, { zone: FIXTURE_TIMEZONE }).startOf('day').toMillis()
}

describe('resolveCaptureCreatePolicy mobile attachment policy', () => {
  it('skips empty capture with no attachments or NLP', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: '',
        tagCatalog: TAG_CATALOG,
        parseOptions: parseOptions(),
        hasAttachments: false,
      }),
    ).toEqual({ shouldSkip: true, titleForCreate: '' })
  })

  it('uses Untitled when only attachments are staged', () => {
    const policy = resolveCaptureCreatePolicy({
      rawTitle: '',
      tagCatalog: TAG_CATALOG,
      parseOptions: parseOptions(),
      hasAttachments: true,
    })
    expect(policy.shouldSkip).toBe(false)
    expect(policy.titleForCreate).toBe('Untitled')
  })

  it('parses NLP fields from title on submit', () => {
    const policy = resolveCaptureCreatePolicy({
      rawTitle: 'tomorrow buy milk !high',
      tagCatalog: TAG_CATALOG,
      parseOptions: parseOptions(),
      hasAttachments: false,
    })
    expect(policy).toEqual({
      shouldSkip: false,
      titleForCreate: 'buy milk',
      preview: {
        priority: Priority.High,
        dueTimeMs: midnight(2026, 8, 6),
      },
    })
    expect(policy).not.toHaveProperty('priority')
    expect(policy).not.toHaveProperty('dueTimeMs')
  })
})

describe('resolveCaptureCreatePolicy web team-required policy', () => {
  it('accepts any team id, not only inbox', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Team task',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_custom',
        requireTeamId: true,
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Team task',
    })
  })

  it('does not set parentId on create fields', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Subtask !low',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_inbox',
        requireTeamId: true,
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Subtask',
      preview: { priority: Priority.Low },
    })
  })

  it('parses priority, due, recurrence, and titleForCreate', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Buy milk !medium tomorrow #Work',
        tagCatalog: TAG_CATALOG,
        parseOptions: parseOptions(),
        teamId: 'team_work',
        requireTeamId: true,
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk #Work',
      preview: {
        priority: Priority.Medium,
        dueTimeMs: midnight(2026, 8, 6),
      },
    })

    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'standup every Monday',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_work',
        requireTeamId: true,
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'standup',
      preview: {
        dueTimeMs: midnight(2026, 8, 5),
        recurrence: {
          rrule: 'FREQ=WEEKLY;BYDAY=MO',
          timezone: FIXTURE_TIMEZONE,
          isActive: true,
        },
      },
    })
  })

  it('skips when title or team id is empty', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: '   ',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_1',
        requireTeamId: true,
      }),
    ).toEqual({ shouldSkip: true, titleForCreate: '' })

    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Task',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: '',
        requireTeamId: true,
      }),
    ).toEqual({ shouldSkip: true, titleForCreate: '' })
  })

  it('applies view tag default when title has no parsed tags', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Buy milk',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_work',
        requireTeamId: true,
        viewDefaults: { tagIds: ['tag-view'] },
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk',
      tagIds: ['tag-view'],
    })
  })

  it('skips view tag default when title has parsed tags', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Buy milk #Work',
        tagCatalog: TAG_CATALOG,
        parseOptions: parseOptions(),
        teamId: 'team_work',
        requireTeamId: true,
        viewDefaults: { tagIds: ['tag-view'] },
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk #Work',
    })
  })

  it('applies view due default when title has no parsed due', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Buy milk',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_work',
        requireTeamId: true,
        viewDefaults: { dueTime: midnight(2026, 8, 5) },
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk',
      viewDueTimeMs: midnight(2026, 8, 5),
    })
  })

  it('skips view due default when title has parsed due', () => {
    expect(
      resolveCaptureCreatePolicy({
        rawTitle: 'Buy milk tomorrow',
        tagCatalog: [],
        parseOptions: parseOptions(),
        teamId: 'team_work',
        requireTeamId: true,
        viewDefaults: { dueTime: midnight(2026, 8, 5) },
      }),
    ).toEqual({
      shouldSkip: false,
      titleForCreate: 'Buy milk',
      preview: {
        dueTimeMs: midnight(2026, 8, 6),
      },
    })
  })
})

describe('toCaptureCreateInput create payload', () => {
  const createIo = (teamId: string, rawTitle: string) => ({
    teamId,
    rawTitle,
    timezone: FIXTURE_TIMEZONE,
  })

  it('returns null when policy skips', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: '',
          tagCatalog: TAG_CATALOG,
          parseOptions: parseOptions(),
        }),
        createIo('team_1', ''),
      ),
    ).toBeNull()
  })

  it('uses Untitled when only attachments are staged', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: '',
          tagCatalog: TAG_CATALOG,
          parseOptions: parseOptions(),
          hasAttachments: true,
        }),
        createIo('team_1', ''),
      ),
    ).toEqual({
      title: 'Untitled',
      teamId: 'team_1',
      timezone: FIXTURE_TIMEZONE,
    })
  })

  it('keeps #Tag tokens on title and omits tagIds when NLP parsed tags', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: 'Buy milk #Work',
          tagCatalog: TAG_CATALOG,
          parseOptions: parseOptions(),
          teamId: 'team_work',
          requireTeamId: true,
          viewDefaults: { tagIds: ['tag-view'] },
        }),
        createIo('team_work', 'Buy milk #Work'),
      ),
    ).toEqual({
      title: 'Buy milk #Work',
      teamId: 'team_work',
      timezone: FIXTURE_TIMEZONE,
    })
  })

  it('applies view tagIds only when title has no parsed tags', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: 'Buy milk',
          tagCatalog: [],
          parseOptions: parseOptions(),
          teamId: 'team_work',
          requireTeamId: true,
          viewDefaults: { tagIds: ['tag-view'] },
        }),
        createIo('team_work', 'Buy milk'),
      ),
    ).toEqual({
      title: 'Buy milk',
      teamId: 'team_work',
      timezone: FIXTURE_TIMEZONE,
      tagIds: ['tag-view'],
    })
  })

  it('applies view due when title has no parsed due', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: 'Buy milk',
          tagCatalog: [],
          parseOptions: parseOptions(),
          teamId: 'team_work',
          requireTeamId: true,
          viewDefaults: { dueTime: midnight(2026, 8, 5) },
        }),
        createIo('team_work', 'Buy milk'),
      ),
    ).toEqual({
      title: 'Buy milk',
      teamId: 'team_work',
      timezone: FIXTURE_TIMEZONE,
      dueTime: midnight(2026, 8, 5),
    })
  })

  it('sends raw title with due phrase and omits structured due', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: 'Buy milk tomorrow',
          tagCatalog: [],
          parseOptions: parseOptions(),
          teamId: 'team_work',
          requireTeamId: true,
          viewDefaults: { dueTime: midnight(2026, 8, 5) },
        }),
        createIo('team_work', 'Buy milk tomorrow'),
      ),
    ).toEqual({
      title: 'Buy milk tomorrow',
      teamId: 'team_work',
      timezone: FIXTURE_TIMEZONE,
    })
  })

  it('returns null when requireTeamId and title or team id is empty', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: '   ',
          tagCatalog: [],
          parseOptions: parseOptions(),
          teamId: 'team_1',
          requireTeamId: true,
        }),
        createIo('team_1', '   '),
      ),
    ).toBeNull()

    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: 'Task',
          tagCatalog: [],
          parseOptions: parseOptions(),
          teamId: '',
          requireTeamId: true,
        }),
        { teamId: '', rawTitle: 'Task', timezone: FIXTURE_TIMEZONE },
      ),
    ).toBeNull()
  })

  it('sends raw title plus timezone without pre-stripped NLP fields', () => {
    expect(
      toCaptureCreateInput(
        resolveCaptureCreatePolicy({
          rawTitle: 'standup every Monday !high #Work',
          tagCatalog: TAG_CATALOG,
          parseOptions: parseOptions(),
          teamId: 'team_work',
          requireTeamId: true,
        }),
        createIo('team_work', 'standup every Monday !high #Work'),
      ),
    ).toEqual({
      title: 'standup every Monday !high #Work',
      teamId: 'team_work',
      timezone: FIXTURE_TIMEZONE,
    })
  })
})
