import { describe, expect, it } from 'vitest'
import { assign, find, map, sortBy } from 'lodash'
import { DateTime } from 'luxon'
import { CATCH_UP_DECISION } from '@karine/types/catch-up'
import {
  buildCatchUpActionAccessibilityProps,
  buildCatchUpDueStatusLabels,
  CATCH_UP_CARD_ACTIONS,
  CATCH_UP_STACK_ORG_UNAVAILABLE_ERROR,
  CATCH_UP_STACK_WRITE_ALERT_TITLE,
  CATCH_UP_STACK_WRITE_ERROR,
  catchUpCardActionByLabel,
  catchUpStackView,
  createCatchUpStackSession,
  filterCatchUpTasksByHandledIds,
  type CatchUpStackTask,
  type HideCatchUpStackInput,
} from '../catch-up-chrome'

const task = (id: string): CatchUpStackTask => ({
  _id: id,
})

const NOW = DateTime.fromISO('2026-08-18T15:30:00', { zone: 'local' })

const millisForDaysAgo = (days: number): number => NOW.startOf('day').minus({ days }).toMillis()

describe('catch-up-chrome tracer', () => {
  it('advances view.current on hide and latches exhaust after the last card settles', () => {
    const session = createCatchUpStackSession()
    const tasks = [{ _id: 'a' }, { _id: 'b' }]
    session.hide({ orgId: 'org1', taskId: 'a', decision: CATCH_UP_DECISION.do, timezone: 'UTC' })
    expect(catchUpStackView(tasks, 'org1', session.getSnapshot()).current?._id).toBe('b')

    session.settle({ ok: true })
    session.hide({ orgId: 'org1', taskId: 'b', decision: CATCH_UP_DECISION.do, timezone: 'UTC' })
    session.settle({ ok: true })
    expect(session.exhaust(tasks).shouldCallOnExhausted).toBe(true)
    expect(session.exhaust(tasks).shouldCallOnExhausted).toBe(false)
  })
})

describe('buildCatchUpDueStatusLabels', () => {
  it('returns Starts today for dueToday variant', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(0),
        variant: 'dueToday',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Starts today')
  })

  it('adds the local start time for a Task that starts at a set time today', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: NOW.set({ hour: 18, minute: 0 }).toMillis(),
        variant: 'dueToday',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Starts today 18:00')
  })

  it('shows the start time in the given timezone, not UTC', () => {
    const zone = 'America/New_York'
    const now = DateTime.fromISO('2026-08-18T09:00:00', { zone })
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: now.set({ hour: 7, minute: 5 }).toMillis(),
        variant: 'dueToday',
        index: 1,
        total: 1,
        nowMs: now.toMillis(),
        timezone: zone,
      }).statusLabel,
    ).toBe('Starts today 07:05')
  })

  it('keeps Late without a time for a timed Task that started days ago', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: NOW.minus({ days: 2 }).set({ hour: 18, minute: 0 }).toMillis(),
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Late 2d')
  })

  it('returns Late when variant is overdue and dueTime is missing', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: undefined,
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Late')
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: null,
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Late')
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: Number.NaN,
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Late')
  })

  it('returns Late 1d for a task that started yesterday', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(1),
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Late 1d')
  })

  it('returns Late Nd for tasks that started multiple days ago', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(5),
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).statusLabel,
    ).toBe('Late 5d')
  })

  it('returns Starts today for dueToday section title', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(0),
        variant: 'dueToday',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).sectionTitle,
    ).toBe('Starts today')
  })

  it('returns Late for overdue section title', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(1),
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).sectionTitle,
    ).toBe('Late')
  })

  it('formats starting today progress copy', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(0),
        variant: 'dueToday',
        index: 2,
        total: 5,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).progressLabel,
    ).toBe('2 of 5 starting today')
  })

  it('formats late progress copy', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(1),
        variant: 'overdue',
        index: 1,
        total: 3,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }).progressLabel,
    ).toBe('1 of 3 late tasks')
  })

  it('returns empty labels when input is null', () => {
    expect(buildCatchUpDueStatusLabels(null)).toEqual({
      statusLabel: '',
      sectionTitle: '',
      progressLabel: '',
    })
  })

  it('counts late calendar days in the given timezone', () => {
    const nowMs = Date.UTC(2026, 0, 16, 2, 0, 0)
    const dueTime = Date.UTC(2026, 0, 14, 5, 0, 0)

    expect(
      buildCatchUpDueStatusLabels({
        dueTime,
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs,
        timezone: 'UTC',
      }).statusLabel,
    ).toBe('Late 2d')
    expect(
      buildCatchUpDueStatusLabels({
        dueTime,
        variant: 'overdue',
        index: 1,
        total: 1,
        nowMs,
        timezone: 'America/New_York',
      }).statusLabel,
    ).toBe('Late 1d')
  })

  it('builds full starting today labels', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(0),
        variant: 'dueToday',
        index: 1,
        total: 4,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }),
    ).toEqual({
      statusLabel: 'Starts today',
      sectionTitle: 'Starts today',
      progressLabel: '1 of 4 starting today',
    })
  })

  it('builds full Late labels without valid dueTime', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: undefined,
        variant: 'overdue',
        index: 2,
        total: 7,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }),
    ).toEqual({
      statusLabel: 'Late',
      sectionTitle: 'Late',
      progressLabel: '2 of 7 late tasks',
    })
  })

  it('builds full Late labels with days late', () => {
    expect(
      buildCatchUpDueStatusLabels({
        dueTime: millisForDaysAgo(3),
        variant: 'overdue',
        index: 3,
        total: 10,
        nowMs: NOW.toMillis(),
        timezone: NOW.zoneName ?? 'UTC',
      }),
    ).toEqual({
      statusLabel: 'Late 3d',
      sectionTitle: 'Late',
      progressLabel: '3 of 10 late tasks',
    })
  })
})

describe('CATCH_UP_CARD_ACTIONS', () => {
  it('maps Today to do and Delay to delay', () => {
    expect(catchUpCardActionByLabel('Today')?.decision).toBe('do')
    expect(catchUpCardActionByLabel('Delay')?.decision).toBe('delay')
  })

  it('exposes all four 4D actions with unique labels', () => {
    expect(map(CATCH_UP_CARD_ACTIONS, 'label')).toEqual(['Today', 'Delay', 'Done', 'Archive'])
    expect(find(CATCH_UP_CARD_ACTIONS, { decision: CATCH_UP_DECISION.done })?.label).toBe('Done')
    expect(find(CATCH_UP_CARD_ACTIONS, { decision: CATCH_UP_DECISION.archive })?.label).toBe('Archive')
  })
})

describe('buildCatchUpActionAccessibilityProps', () => {
  it('marks catch-up actions as pressable buttons for VoiceOver', () => {
    expect(buildCatchUpActionAccessibilityProps('Today', false)).toEqual({
      accessible: true,
      accessibilityRole: 'button',
      accessibilityLabel: 'Today',
      accessibilityState: { disabled: false },
    })
  })

  it('reflects disabled state in accessibilityState', () => {
    expect(buildCatchUpActionAccessibilityProps('Delay', true).accessibilityState).toEqual({ disabled: true })
  })
})

describe('createCatchUpStackSession', () => {
  const hideInput = (overrides: Partial<HideCatchUpStackInput> = {}): HideCatchUpStackInput =>
    assign(
      {
        orgId: 'org1',
        taskId: 'task_1',
        decision: 'do' as const,
        timezone: 'UTC',
      },
      overrides,
    )

  it('hides the current card before settle and returns applyArgs for Today (do)', () => {
    const session = createCatchUpStackSession()
    const tasks = [task('task_today'), task('task_next')]
    const hidden = session.hide(hideInput({ taskId: 'task_today', decision: 'do', timezone: 'America/New_York' }))

    expect(hidden.status).toBe('hidden')
    if (hidden.status !== 'hidden') {
      return
    }
    expect(hidden.applyArgs).toEqual({
      orgId: 'org1',
      decision: 'do',
      taskId: 'task_today',
      timezone: 'America/New_York',
    })
    const view = catchUpStackView(tasks, 'org1', session.getSnapshot())
    expect(view.current?._id).toBe('task_next')
    expect(view.inFlight).toBe(true)
  })

  it('returns applyArgs for Delay', () => {
    const session = createCatchUpStackSession()
    const hidden = session.hide(hideInput({ taskId: 'task_delay', decision: 'delay', timezone: 'America/New_York' }))
    expect(hidden.status).toBe('hidden')
    if (hidden.status !== 'hidden') {
      return
    }
    expect(hidden.applyArgs).toEqual({
      orgId: 'org1',
      decision: 'delay',
      taskId: 'task_delay',
      timezone: 'America/New_York',
    })
  })

  it('keeps the handled id after settle success', () => {
    const session = createCatchUpStackSession()
    session.hide(hideInput({ taskId: 'task_1' }))
    const settled = session.settle({ ok: true })
    expect(settled.ok).toBe(true)
    expect([...session.getSnapshot().handledIds]).toEqual(['task_1'])
    expect(session.getSnapshot().inFlight).toBe(false)
  })

  it('rolls back the handled id when settle reports a failed write', () => {
    const session = createCatchUpStackSession()
    const tasks = [task('task_1')]
    session.hide(hideInput({ taskId: 'task_1', decision: 'done' }))
    expect(catchUpStackView(tasks, 'org1', session.getSnapshot()).current).toBeUndefined()

    const settled = session.settle({ ok: false })
    expect(settled.ok).toBe(false)
    expect(settled.error).toEqual({
      inlineError: CATCH_UP_STACK_WRITE_ERROR,
      alert: { title: CATCH_UP_STACK_WRITE_ALERT_TITLE, message: CATCH_UP_STACK_WRITE_ERROR },
    })
    const view = catchUpStackView(tasks, 'org1', session.getSnapshot())
    expect(view.current?._id).toBe('task_1')
    expect(view.inFlight).toBe(false)
    expect(view.inlineError).toBe(CATCH_UP_STACK_WRITE_ERROR)
  })

  it('skips hide when orgId is missing so actions do not no-op silently', () => {
    const session = createCatchUpStackSession()
    const skipped = session.hide(hideInput({ orgId: undefined }))
    expect(skipped).toEqual({
      status: 'skipped',
      reason: 'no-org',
      error: { inlineError: CATCH_UP_STACK_ORG_UNAVAILABLE_ERROR, alert: null },
    })
    expect(session.getSnapshot().inFlight).toBe(false)
    expect(session.getSnapshot().inlineError).toBe(CATCH_UP_STACK_ORG_UNAVAILABLE_ERROR)
  })

  it('skips hide when taskId is missing', () => {
    const session = createCatchUpStackSession()
    const skipped = session.hide(hideInput({ taskId: undefined }))
    expect(skipped).toEqual({
      status: 'skipped',
      reason: 'no-task',
      error: { inlineError: null, alert: null },
    })
    expect(session.getSnapshot().inFlight).toBe(false)
  })

  it('blocks a second hide while the first decision is in flight', () => {
    const session = createCatchUpStackSession()
    const first = session.hide(hideInput({ taskId: 'task_1' }))
    const second = session.hide(hideInput({ taskId: 'task_2' }))
    expect(first.status).toBe('hidden')
    expect(second.status).toBe('blocked')
    expect([...session.getSnapshot().handledIds]).toEqual(['task_1'])
    expect(session.getSnapshot().inFlight).toBe(true)
  })

  it('releases the lock after a skipped hide so a later attempt can proceed', () => {
    const session = createCatchUpStackSession()
    const skipped = session.hide(hideInput({ orgId: undefined }))
    expect(skipped.status).toBe('skipped')
    expect(session.getSnapshot().inFlight).toBe(false)

    const hidden = session.hide(hideInput({ taskId: 'task_1' }))
    expect(hidden.status).toBe('hidden')
    expect(session.getSnapshot().inFlight).toBe(true)
  })

  it('releases the lock after settle so a later hide can proceed', () => {
    const session = createCatchUpStackSession()
    session.hide(hideInput({ taskId: 'task_1' }))
    session.settle({ ok: true })
    const next = session.hide(hideInput({ taskId: 'task_2' }))
    expect(next.status).toBe('hidden')
    expect(sortBy([...session.getSnapshot().handledIds])).toEqual(['task_1', 'task_2'])
  })

  it('does not exhaust after hide of the last card while the write is in flight', () => {
    const session = createCatchUpStackSession()
    const tasks = [task('a')]
    session.hide(hideInput({ taskId: 'a' }))
    expect(session.exhaust(tasks).shouldCallOnExhausted).toBe(false)
  })

  it('exhausts once after settle success on the last card', () => {
    const session = createCatchUpStackSession()
    const tasks = [task('a')]
    session.hide(hideInput({ taskId: 'a' }))
    session.settle({ ok: true })
    expect(session.exhaust(tasks).shouldCallOnExhausted).toBe(true)
    expect(session.exhaust(tasks).shouldCallOnExhausted).toBe(false)
  })

  it('does not exhaust after settle rollback of the last card', () => {
    const session = createCatchUpStackSession()
    const tasks = [task('a')]
    session.hide(hideInput({ taskId: 'a' }))
    session.settle({ ok: false })
    expect(session.exhaust(tasks).shouldCallOnExhausted).toBe(false)
    expect(catchUpStackView(tasks, 'org1', session.getSnapshot()).current?._id).toBe('a')
  })

  it('does not exhaust when there are no tasks', () => {
    const session = createCatchUpStackSession()
    expect(session.exhaust([]).shouldCallOnExhausted).toBe(false)
  })

  it('resets the exhaust latch when an unhandled card is visible again', () => {
    const session = createCatchUpStackSession()
    session.hide(hideInput({ taskId: 'a' }))
    session.settle({ ok: true })
    expect(session.exhaust([task('a')]).shouldCallOnExhausted).toBe(true)

    expect(session.exhaust([task('b')]).shouldCallOnExhausted).toBe(false)
    session.hide(hideInput({ taskId: 'b' }))
    session.settle({ ok: true })
    expect(session.exhaust([task('b')]).shouldCallOnExhausted).toBe(true)
  })

  it('prunes handled ids absent from the current tasks payload', () => {
    const session = createCatchUpStackSession()
    session.hide(hideInput({ taskId: 'gone' }))
    session.settle({ ok: true })
    session.hide(hideInput({ taskId: 'stay' }))
    session.settle({ ok: true })
    session.exhaust([task('stay')])
    expect([...session.getSnapshot().handledIds]).toEqual(['stay'])
  })

  it('prunes to an empty set when tasks is empty', () => {
    const session = createCatchUpStackSession()
    session.hide(hideInput({ taskId: 'x' }))
    session.settle({ ok: true })
    session.exhaust([])
    expect([...session.getSnapshot().handledIds]).toEqual([])
  })

  it('keeps write-error inline after rollback even when exhaust runs', () => {
    const session = createCatchUpStackSession()
    const tasks = [task('a')]
    session.hide(hideInput({ taskId: 'a' }))
    session.settle({ ok: false })
    session.exhaust(tasks)
    expect(session.getSnapshot().inlineError).toBe(CATCH_UP_STACK_WRITE_ERROR)
  })

  it('clears write-error when exhaust shows a different current card', () => {
    const session = createCatchUpStackSession()
    session.hide(hideInput({ taskId: 'a' }))
    session.settle({ ok: false })
    session.exhaust([task('a'), task('b')])
    expect(session.getSnapshot().inlineError).toBe(CATCH_UP_STACK_WRITE_ERROR)

    session.exhaust([task('b')])
    expect(session.getSnapshot().inlineError).toBe(null)
    expect(catchUpStackView([task('b')], 'org1', session.getSnapshot()).current?._id).toBe('b')
  })
})

describe('filterCatchUpTasksByHandledIds', () => {
  it('drops tasks whose _id is in handledIds', () => {
    const tasks = [task('a'), task('b'), task('c')]
    const handled = new Set<string>(['b'])
    expect(filterCatchUpTasksByHandledIds(tasks, handled)).toEqual([task('a'), task('c')])
  })

  it('stringifies convex ids when matching', () => {
    const t = task('series::9')
    expect(filterCatchUpTasksByHandledIds([t], new Set(['series::9']))).toEqual([])
  })

  it('returns tasks unchanged when handledIds is empty', () => {
    const tasks = [task('a'), task('b')]
    expect(filterCatchUpTasksByHandledIds(tasks, new Set())).toEqual(tasks)
  })

  it('returns empty when tasks is empty', () => {
    expect(filterCatchUpTasksByHandledIds([], new Set(['x']))).toEqual([])
  })
})

describe('catchUpStackView', () => {
  it('derives current, index, and disabled from snapshot handled ids', () => {
    const view = catchUpStackView([task('a'), task('b')], 'org1', {
      handledIds: new Set(['a']),
      admittedIds: new Set(['a', 'b']),
      inFlight: true,
      inlineError: null,
    })
    expect(view.current?._id).toBe('b')
    expect(view.index).toBe(2)
    expect(view.total).toBe(2)
    expect(view.actionsDisabled).toBe(true)
    expect(view.orgUnavailable).toBe(false)
  })

  it('marks org unavailable and disables actions when orgId is missing', () => {
    const view = catchUpStackView([task('a')], undefined, {
      handledIds: new Set(),
      admittedIds: new Set(),
      inFlight: false,
      inlineError: null,
    })
    expect(view.orgUnavailable).toBe(true)
    expect(view.actionsDisabled).toBe(true)
  })

  describe('progress', () => {
    const six = map(['a', 'b', 'c', 'd', 'e', 'f'], task)
    const progress = (tasks: CatchUpStackTask[], snapshot = createCatchUpStackSession().getSnapshot()) => {
      const { index, total } = catchUpStackView(tasks, 'org1', snapshot)
      return `${index} of ${total}`
    }

    it('keeps the total once the server drops a decided card (web: exhaust prunes it)', () => {
      const session = createCatchUpStackSession()
      session.exhaust(six)
      expect(progress(six, session.getSnapshot())).toBe('1 of 6')

      session.hide({ orgId: 'org1', taskId: 'a', decision: CATCH_UP_DECISION.do, timezone: 'UTC' })
      expect(progress(six, session.getSnapshot())).toBe('2 of 6')
      session.settle({ ok: true })
      const afterServer = six.slice(1)
      session.exhaust(afterServer)
      expect(progress(afterServer, session.getSnapshot())).toBe('2 of 6')
    })

    it('keeps the total when the local copy drops a decided card (mobile: no exhaust)', () => {
      const session = createCatchUpStackSession()
      session.hide({ orgId: 'org1', taskId: 'a', decision: CATCH_UP_DECISION.do, timezone: 'UTC' })
      session.settle({ ok: true })
      expect(progress(six.slice(1), session.getSnapshot())).toBe('2 of 6')
    })

    it('grows the total when a new card arrives mid-session', () => {
      const session = createCatchUpStackSession()
      session.exhaust(six)
      const withG = [...six, task('g')]
      session.exhaust(withG)
      expect(progress(withG, session.getSnapshot())).toBe('1 of 7')
    })

    it('puts a card back in the count when its write fails', () => {
      const session = createCatchUpStackSession()
      session.exhaust(six)
      session.hide({ orgId: 'org1', taskId: 'a', decision: CATCH_UP_DECISION.do, timezone: 'UTC' })
      session.settle({ ok: false })
      expect(progress(six, session.getSnapshot())).toBe('1 of 6')
    })
  })
})
