import { describe, expect, it, vi } from 'vitest'
import { assign, get, has } from 'lodash'
import { createTaskEditPage, loadOpenedTask, type TaskEditCtaPorts, type TaskEditCtaPresent } from '../edit'
import type { TaskEditPersistPorts } from '../persist'

const SERIES_ID = 'task_1'
const OWNER_ID = 'user_owner'

const ownerShareState = {
  isOwner: true,
  canDelegateEdit: false,
  myDoneCount: 0,
  totalDelegateCount: 0,
  myMembership: { teamId: 'team_1' },
}

const convexSeriesRow = () =>
  assign(
    {},
    {
      _id: SERIES_ID,
      title: 'Standup',
      status: 'active',
      ownerId: OWNER_ID,
      teamId: 'team_1',
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    },
  )

const persistPorts = (): TaskEditPersistPorts => ({
  mutate: vi.fn(async () => null),
  createSchedule: () => ({
    trigger: () => undefined,
    cancel: () => undefined,
  }),
})

const ctaPorts = (): TaskEditCtaPorts => {
  const present = {
    alert: vi.fn(),
    confirm: vi.fn(async () => true),
    toast: vi.fn(),
    dismiss: vi.fn(),
  } satisfies TaskEditCtaPresent
  return {
    mutateArchive: vi.fn(async () => undefined),
    mutateComplete: vi.fn(async () => undefined),
    mutateDelete: vi.fn(async () => undefined),
    mutateUnarchive: vi.fn(async () => undefined),
    mutatePause: vi.fn(async () => undefined),
    mutateReenable: vi.fn(async () => undefined),
    mutateMyDone: vi.fn(async () => undefined),
    present,
  }
}

const assembleOwnerPage = (
  overrides: {
    formRow?: object | null
    seriesHead?: object | null
    taskId?: string
  } = {},
) => {
  const loaded = loadOpenedTask(convexSeriesRow(), SERIES_ID)
  const page = createTaskEditPage({
    persist: persistPorts(),
    cta: ctaPorts(),
  })
  const formRow = has(overrides, 'formRow') ? get(overrides, 'formRow') : get(loaded, 'formRow')
  const view = page.assemble({
    formRow,
    seriesHead: has(overrides, 'seriesHead') ? get(overrides, 'seriesHead') : get(loaded, 'seriesHead'),
    shareQuery: { shareState: ownerShareState, status: 'success' },
    currentUserId: OWNER_ID,
    unarchiveScope: undefined,
    taskId: get(overrides, 'taskId') ?? SERIES_ID,
  })
  return { loaded, view }
}

describe('createTaskEditPage', () => {
  it('produces shareRole, showShare, and CTA flags from loaded formRow/seriesHead plus share query', () => {
    const { loaded, view } = assembleOwnerPage()

    expect(get(view, ['shareRole', 'isOwner'])).toBe(true)
    expect(get(view, 'showShare')).toBe(true)
    expect(get(view, ['cta', 'flags', 'headerTrailing'])).toBe('share')
    expect(get(view, ['cta', 'flags', 'showComplete'])).toBe(true)
    expect(get(view, ['cta', 'flags', 'showArchive'])).toBe(true)
    expect(get(view, ['opened', 'task'])).toBe(get(loaded, 'formRow'))
  })

  it('uses the form row for share and opened task when Series head is missing', () => {
    const loaded = loadOpenedTask(convexSeriesRow(), SERIES_ID)
    const formRow = get(loaded, 'formRow')
    const { view } = assembleOwnerPage({ formRow, seriesHead: null })

    expect(get(view, ['opened', 'task'])).toBe(formRow)
    expect(get(view, ['shareRole', 'isOwner'])).toBe(true)
    expect(get(view, 'showShare')).toBe(true)
  })

  it('keeps opened.task on the form row when Series head is distinct', () => {
    const formRow = { _id: `${SERIES_ID}_occ`, ownerId: OWNER_ID, status: 'active' }
    const seriesHead = { _id: SERIES_ID, ownerId: OWNER_ID, status: 'active' }
    const { view } = assembleOwnerPage({
      formRow,
      seriesHead,
      taskId: SERIES_ID,
    })

    expect(get(view, ['opened', 'task'])).toBe(formRow)
    expect(get(view, ['opened', 'task'])).not.toBe(seriesHead)
  })
})
