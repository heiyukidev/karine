import { parseCaptureTitle } from '@karine/task-logic/capture'
import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { buildInboxTaskCreateInput, buildTaskCreateInputFromTitle, getPostAuthLandingPath } from './home'

const TIMEZONE = 'Europe/Paris'
const NOW = DateTime.fromObject(
  { year: 2026, month: 8, day: 5, hour: 12, minute: 0, second: 0 },
  { zone: TIMEZONE },
).toJSDate()

const TAG_CATALOG = [
  { id: 'work-id', title: 'Work' },
  { id: 'personal-id', title: 'Personal' },
]

const parseOptions = () => ({ now: NOW, timezone: TIMEZONE })

function midnight(year: number, month: number, day: number): number {
  return DateTime.fromObject({ year, month, day }, { zone: TIMEZONE }).startOf('day').toMillis()
}

describe('getPostAuthLandingPath', () => {
  it('returns home path for non-deletable team org', () => {
    expect(getPostAuthLandingPath([{ isDeletable: false, orgId: 'org_1' }])).toBe('/org/org_1/home')
  })

  it('uses nested org id when orgId is missing', () => {
    expect(getPostAuthLandingPath([{ isDeletable: false, org: { id: 'org_nested' } }])).toBe('/org/org_nested/home')
  })

  it('returns null when no non-deletable team resolves an org', () => {
    expect(getPostAuthLandingPath([{ isDeletable: true, orgId: 'org_1' }])).toBeNull()
    expect(getPostAuthLandingPath([])).toBeNull()
  })
})

describe('buildInboxTaskCreateInput', () => {
  it('trims title and returns create payload without structured fields', () => {
    expect(
      buildInboxTaskCreateInput({
        title: '  Buy milk  ',
        inboxTeamId: 'team_inbox',
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: 'Buy milk',
      teamId: 'team_inbox',
      timezone: TIMEZONE,
    })
  })

  it('sends raw NLP tokens plus timezone and leaves # tags in the title', () => {
    expect(
      buildInboxTaskCreateInput({
        title: 'Buy milk !high tomorrow #Work',
        inboxTeamId: 'team_inbox',
        tagCatalog: TAG_CATALOG,
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: 'Buy milk !high tomorrow #Work',
      teamId: 'team_inbox',
      timezone: TIMEZONE,
    })
  })

  it('returns null for empty title or missing team id', () => {
    expect(
      buildInboxTaskCreateInput({ title: '   ', inboxTeamId: 'team_inbox', parseOptions: parseOptions() }),
    ).toBeNull()
    expect(buildInboxTaskCreateInput({ title: 'Task', inboxTeamId: '', parseOptions: parseOptions() })).toBeNull()
    expect(buildInboxTaskCreateInput({ title: 'Task', parseOptions: parseOptions() })).toBeNull()
  })

  it('recognizes cross-team #leroy with user-wide tag catalog', () => {
    const userWideCatalog = [{ id: 'leroy-id', title: 'Leroy' }]
    const parsed = parseCaptureTitle('#leroy buy a chair', userWideCatalog, parseOptions())
    expect(parsed.tagIds).toEqual(['leroy-id'])
    expect(parsed.hasStructuredFields).toBe(true)

    expect(
      buildInboxTaskCreateInput({
        title: '#Leroy buy a chair',
        inboxTeamId: 'team_inbox',
        tagCatalog: userWideCatalog,
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: '#Leroy buy a chair',
      teamId: 'team_inbox',
      timezone: TIMEZONE,
    })
  })
})

describe('buildTaskCreateInputFromTitle', () => {
  it('accepts any team id, not only inbox', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Team task',
        teamId: 'team_custom',
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: 'Team task',
      teamId: 'team_custom',
      timezone: TIMEZONE,
    })
  })

  it('does not set parentId on create input', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Subtask !low',
        teamId: 'team_inbox',
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: 'Subtask !low',
      teamId: 'team_inbox',
      timezone: TIMEZONE,
    })
  })

  it('sends raw title plus timezone for priority, due, and recurrence phrases', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Buy milk !medium tomorrow #Work',
        teamId: 'team_work',
        tagCatalog: TAG_CATALOG,
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: 'Buy milk !medium tomorrow #Work',
      teamId: 'team_work',
      timezone: TIMEZONE,
    })

    expect(
      buildTaskCreateInputFromTitle({
        title: 'standup every Monday',
        teamId: 'team_work',
        parseOptions: parseOptions(),
      }),
    ).toEqual({
      title: 'standup every Monday',
      teamId: 'team_work',
      timezone: TIMEZONE,
    })
  })

  it('returns null for empty title or missing team id', () => {
    expect(buildTaskCreateInputFromTitle({ title: '   ', teamId: 'team_1', parseOptions: parseOptions() })).toBeNull()
    expect(buildTaskCreateInputFromTitle({ title: 'Task', teamId: '', parseOptions: parseOptions() })).toBeNull()
  })

  it('applies view tag default when title has no parsed tags', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Buy milk',
        teamId: 'team_work',
        parseOptions: parseOptions(),
        viewDefaults: { tagIds: ['tag-view'] },
      }),
    ).toEqual({
      title: 'Buy milk',
      teamId: 'team_work',
      timezone: TIMEZONE,
      tagIds: ['tag-view'],
    })
  })

  it('skips view tag default when title has parsed tags', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Buy milk #Work',
        teamId: 'team_work',
        tagCatalog: TAG_CATALOG,
        parseOptions: parseOptions(),
        viewDefaults: { tagIds: ['tag-view'] },
      }),
    ).toEqual({
      title: 'Buy milk #Work',
      teamId: 'team_work',
      timezone: TIMEZONE,
    })
  })

  it('applies view due default when title has no parsed due', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Buy milk',
        teamId: 'team_work',
        parseOptions: parseOptions(),
        viewDefaults: { dueTime: midnight(2026, 8, 5) },
      }),
    ).toEqual({
      title: 'Buy milk',
      teamId: 'team_work',
      timezone: TIMEZONE,
      dueTime: midnight(2026, 8, 5),
    })
  })

  it('skips view due default when title has parsed due', () => {
    expect(
      buildTaskCreateInputFromTitle({
        title: 'Buy milk tomorrow',
        teamId: 'team_work',
        parseOptions: parseOptions(),
        viewDefaults: { dueTime: midnight(2026, 8, 5) },
      }),
    ).toEqual({
      title: 'Buy milk tomorrow',
      teamId: 'team_work',
      timezone: TIMEZONE,
    })
  })
})
