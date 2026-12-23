import { describe, expect, it, vi } from 'vitest'
import { assign, find, get, has } from 'lodash'
import { ExternalTaskSourceKind } from '@karine/types'
import {
  createTaskEditCta,
  createTaskEditPage,
  deriveShareStateQueryStatus,
  isGoogleLockedTask,
  resolveShareStateQueryView,
  type ShareStateQueryStatus,
  type TaskEditCtaPorts,
  type TaskEditCtaPresent,
  type TaskEditShareRole,
  type TaskEditShareState,
} from '../edit'
import type { TaskEditPersistPorts } from '../persist'

const ownerShareState = {
  isOwner: true,
  canDelegateEdit: false,
  myDoneCount: 0,
  totalDelegateCount: 0,
  myMembership: { teamId: 'team_1' },
}

const delegateShareState = {
  isOwner: false,
  canDelegateEdit: true,
  myDoneCount: 0,
  totalDelegateCount: 1,
  myMembership: { teamId: 'team_1' },
}

const ownerRole: TaskEditShareRole = {
  isOwner: true,
  isDelegate: false,
  isShareChromeAvailable: true,
  isShareStatePending: false,
}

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

const assembleSharePage = (
  overrides: Partial<{
    shareStateStatus: ShareStateQueryStatus
    shareState: TaskEditShareState
    task?: { ownerId?: string | null; externalSource?: { kind?: typeof ExternalTaskSourceKind.GoogleEvent } } | null
    currentUserId?: string | null
  }> = {},
) => {
  const page = createTaskEditPage({
    persist: persistPorts(),
    cta: ctaPorts(),
  })
  const task = has(overrides, 'task') ? get(overrides, 'task') : { ownerId: 'user_owner' }
  return page.assemble({
    formRow: task,
    seriesHead: task,
    shareQuery: {
      shareState: has(overrides, 'shareState') ? get(overrides, 'shareState') : ownerShareState,
      status: get(overrides, 'shareStateStatus') ?? 'success',
    },
    currentUserId: has(overrides, 'currentUserId') ? get(overrides, 'currentUserId') : 'user_owner',
    unarchiveScope: undefined,
    taskId: 'task_1',
  })
}

describe('share-state query view', () => {
  it('treats query errors as settled instead of perpetual loading', () => {
    expect(
      deriveShareStateQueryStatus({
        taskId: 'task_1',
        skipped: false,
        hasError: true,
        hasData: false,
      }),
    ).toBe('error')

    const missingFunctionError = new Error("Could not find public function for 'taskSharing:getShareStateForTask'.")
    expect(
      resolveShareStateQueryView({
        taskId: 'task_1',
        skipped: false,
        data: undefined,
        error: missingFunctionError,
      }),
    ).toEqual({
      shareState: null,
      status: 'error',
      isLoading: false,
      error: missingFunctionError,
    })
  })
})

describe('isGoogleLockedTask', () => {
  it('is true only when External Task Source kind is Google Event', () => {
    expect(isGoogleLockedTask({ externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } })).toBe(true)
    expect(isGoogleLockedTask({ externalSource: {} })).toBe(false)
    expect(isGoogleLockedTask({ ownerId: 'user_owner' })).toBe(false)
    expect(isGoogleLockedTask(null)).toBe(false)
    expect(isGoogleLockedTask()).toBe(false)
  })
})

describe('createTaskEditPage share', () => {
  it('returns shareRole and showShare without Recurrence-dirty', () => {
    const { shareRole, showShare } = assembleSharePage()
    expect(shareRole).toEqual({
      isOwner: true,
      isDelegate: false,
      isShareChromeAvailable: true,
      isShareStatePending: false,
    })
    expect(showShare).toBe(true)
  })

  it('hides Share for an owner Google-locked task', () => {
    const { showShare } = assembleSharePage({
      task: { ownerId: 'user_owner', externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } },
    })

    expect(showShare).toBe(false)
  })

  it('shows Share for an owner non-Google task', () => {
    const { showShare } = assembleSharePage()

    expect(showShare).toBe(true)
  })

  it('hides owner share while share state is pending', () => {
    const { shareRole, showShare } = assembleSharePage({
      shareStateStatus: 'pending',
      shareState: null,
    })

    expect(shareRole).toEqual({
      isOwner: false,
      isDelegate: false,
      isShareChromeAvailable: false,
      isShareStatePending: true,
    })
    expect(showShare).toBe(false)
  })

  it('keeps owner share on share-state error when task owner matches current user', () => {
    const { shareRole, showShare } = assembleSharePage({
      shareStateStatus: 'error',
      shareState: null,
    })

    expect(shareRole).toEqual({
      isOwner: true,
      isDelegate: false,
      isShareChromeAvailable: false,
      isShareStatePending: false,
    })
    expect(showShare).toBe(true)
  })

  it('hides owner share on share-state error for non-owners', () => {
    const { shareRole, showShare } = assembleSharePage({
      shareStateStatus: 'error',
      shareState: null,
      currentUserId: 'user_delegate',
    })

    expect(shareRole).toEqual({
      isOwner: false,
      isDelegate: false,
      isShareChromeAvailable: false,
      isShareStatePending: false,
    })
    expect(showShare).toBe(false)
  })

  it('assembles delegate share role from share state', () => {
    const { shareRole, showShare } = assembleSharePage({
      shareState: delegateShareState,
      currentUserId: 'user_delegate',
    })

    expect(shareRole).toEqual({
      isOwner: false,
      isDelegate: true,
      isShareChromeAvailable: true,
      isShareStatePending: false,
    })
    expect(showShare).toBe(false)
  })
})

const assembleChromeCta = (
  openedOverrides: {
    shareState?: TaskEditShareState
    task?: object | null
  } = {},
  isRecurrenceDirty = false,
) =>
  createTaskEditCta(ctaPorts()).assemble({
    taskId: 'task_1',
    shareRole: ownerRole,
    opened: assign(
      {},
      {
        task: null,
        shareState: ownerShareState,
        unarchiveScope: undefined,
      },
      openedOverrides,
    ),
    isRecurrenceDirty,
  })

describe('createTaskEditCta chrome toolbar', () => {
  it('projects headerActions onto a toolbar group in flag order', () => {
    const assembled = assembleChromeCta({
      shareState: assign({}, ownerShareState, { myDoneCount: 1, totalDelegateCount: 2 }),
      task: { status: 'active' },
    })

    expect(find(get(assembled, ['renderPlan', 'groups']), { id: 'toolbar' })).toEqual({
      id: 'toolbar',
      rows: [
        { kind: 'delegateCounts', marked: 1, total: 2 },
        { kind: 'complete' },
        { kind: 'archive' },
        { kind: 'delete' },
      ],
    })
  })

  it('omits the toolbar group when no headerActions are present', () => {
    const assembled = assembleChromeCta({}, true)

    expect(find(get(assembled, ['renderPlan', 'groups']), { id: 'toolbar' })).toBeUndefined()
  })
})
