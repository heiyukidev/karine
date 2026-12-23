import { describe, expect, it, vi } from 'vitest'
import { assign, get } from 'lodash'
import { occurrenceId } from '@karine/types/series'
import { createTaskEditPage, loadOpenedTask, type TaskEditCtaPorts, type TaskEditCtaPresent } from '../edit'
import type { TaskEditPersistPorts, TaskFormValues } from '../persist'

const SERIES_ID = 'task_1'
const OWNER_ID = 'user_owner'
const OCCURRENCE = 1_704_067_200_000
const OPENED_OCCURRENCE_ID = occurrenceId({
  kind: 'virtual',
  seriesRootId: SERIES_ID,
  slot: OCCURRENCE,
})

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
      title: 'Original',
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

const editedFrom = (formValues: TaskFormValues): TaskFormValues => assign({}, formValues, { title: 'Edited' })

describe('createTaskEditPage', () => {
  it('returns shareRole and Recurrence-dirty CTA flags from load output without an adapter opened bag', () => {
    const loaded = loadOpenedTask(convexSeriesRow(), OPENED_OCCURRENCE_ID)
    const page = createTaskEditPage({
      persist: persistPorts(),
      cta: ctaPorts(),
    })

    const openedApply = page.persist.opened(get(loaded, 'formRow'))
    page.persist.note({
      formValues: editedFrom(get(openedApply, 'formValues') as TaskFormValues),
      hasDueDate: false,
    })

    const view = page.assemble({
      formRow: get(loaded, 'formRow'),
      seriesHead: get(loaded, 'seriesHead'),
      shareQuery: { shareState: ownerShareState, status: 'success' },
      currentUserId: OWNER_ID,
      unarchiveScope: undefined,
      taskId: OPENED_OCCURRENCE_ID,
    })

    expect(get(view, ['shareRole', 'isOwner'])).toBe(true)
    expect(get(view, 'showShare')).toBe(true)
    expect(get(view, ['opened', 'task'])).toBe(get(loaded, 'formRow'))
    expect(get(view, ['cta', 'flags', 'headerTrailing'])).toBe('share')
    expect(get(view, ['cta', 'flags', 'showRecurrenceSave'])).toBe(false)
    expect(get(view, ['cta', 'flags', 'showComplete'])).toBe(true)
    expect(get(view, ['cta', 'flags', 'showArchive'])).toBe(true)
    expect(typeof get(view, ['cta', 'archive'])).toBe('function')
    expect(get(view, ['cta', 'archive']).length).toBe(0)
  })
})
