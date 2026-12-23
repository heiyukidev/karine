import { assign, get, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  CATCH_UP_ATTENTION_REASON,
  CATCH_UP_DECISION,
  catchUpAttentionForTask,
  catchUpAttentionWriteFromDecision,
  parseCatchUpAttentionReason,
  parseCatchUpAttentionTargetKind,
  parseCatchUpDecision,
} from '../catch-up'
import { ExternalTaskSourceKind, type Task } from '../index'
import { buildVirtualOccurrenceId, type RecurrenceConfig } from '../series'

type CatchUpAttentionTask = Pick<Task, 'id' | 'recurrence' | 'externalSource'>

const utcDailyRecurrence = (overrides?: Partial<RecurrenceConfig>): RecurrenceConfig =>
  assign({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } satisfies RecurrenceConfig, overrides)

describe('catchUpAttentionForTask', () => {
  it('targets the Series root for overdue Virtual occurrence Catch Up cards', () => {
    const rootId = 'k57abcserieshead0001'
    const slot = Date.UTC(2026, 4, 1, 12, 0, 0)
    const task: CatchUpAttentionTask = {
      id: buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot }),
      recurrence: utcDailyRecurrence({ rootTaskId: rootId }),
    }
    const write = catchUpAttentionForTask(task)
    expect(get(write, 'target')).toEqual({
      attentionTargetKind: 'series',
      attentionTargetId: rootId,
    })
    expect(get(write, 'hiddenKey')).toBe('series:k57abcserieshead0001')
  })

  it('targets the persisted Task for non-virtual ids', () => {
    const task: CatchUpAttentionTask = {
      id: 'persistedOcc123',
      recurrence: utcDailyRecurrence({ rootTaskId: 'root' }),
    }
    const write = catchUpAttentionForTask(task)
    expect(get(write, 'target')).toEqual({
      attentionTargetKind: 'task',
      attentionTargetId: 'persistedOcc123',
    })
    expect(get(write, 'hiddenKey')).toBe('task:persistedOcc123')
  })

  it('targets the Task when the id merely contains junk that fails Virtual occurrence parse', () => {
    const task: CatchUpAttentionTask = {
      id: 'junk::not-a-number',
      recurrence: utcDailyRecurrence({ rootTaskId: 'k57abcserieshead0001' }),
    }
    const write = catchUpAttentionForTask(task)
    expect(get(write, 'target')).toEqual({
      attentionTargetKind: 'task',
      attentionTargetId: 'junk::not-a-number',
    })
    expect(get(write, 'hiddenKey')).toBe('task:junk::not-a-number')
  })

  it('targets the Series root for a Paused Series Virtual occurrence id', () => {
    const rootId = 'k57abcserieshead0001'
    const slot = Date.UTC(2026, 4, 1, 12, 0, 0)
    const virtualId = buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot })
    const task: CatchUpAttentionTask = {
      id: virtualId,
      recurrence: utcDailyRecurrence({ rootTaskId: rootId, isActive: false }),
    }
    const write = catchUpAttentionForTask(task)
    expect(get(write, 'target')).toEqual({
      attentionTargetKind: 'series',
      attentionTargetId: rootId,
    })
    expect(get(write, 'hiddenKey')).toBe('series:k57abcserieshead0001')
  })

  it('targets the Task for a Google Event Virtual occurrence id', () => {
    const rootId = 'k57abcserieshead0001'
    const slot = Date.UTC(2026, 4, 1, 12, 0, 0)
    const virtualId = buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot })
    const task: CatchUpAttentionTask = {
      id: virtualId,
      recurrence: utcDailyRecurrence({ rootTaskId: rootId }),
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    const write = catchUpAttentionForTask(task)
    expect(get(write, 'target')).toEqual({
      attentionTargetKind: 'task',
      attentionTargetId: virtualId,
    })
    expect(get(write, 'hiddenKey')).toBe(`task:${virtualId}`)
  })
})

describe('catchUpAttentionWriteFromDecision', () => {
  it('writes Catch Up Attention State for Do and Delay', () => {
    expect(map([CATCH_UP_DECISION.do, CATCH_UP_DECISION.delay], catchUpAttentionWriteFromDecision)).toEqual([
      'do',
      'delay',
    ])
  })

  it('does not write Catch Up Attention State for Done and Archive', () => {
    expect(map([CATCH_UP_DECISION.done, CATCH_UP_DECISION.archive], catchUpAttentionWriteFromDecision)).toEqual([
      undefined,
      undefined,
    ])
  })
})

describe('Catch Up Decision vocabulary', () => {
  it('exports Do, Delay, Done, and Archive as stable keys', () => {
    expect(CATCH_UP_DECISION.do).toBe('do')
    expect(CATCH_UP_DECISION.delay).toBe('delay')
    expect(CATCH_UP_DECISION.done).toBe('done')
    expect(CATCH_UP_DECISION.archive).toBe('archive')
  })

  it('parses Catch Up Attention Target Kind and rejects habit', () => {
    expect(parseCatchUpAttentionTargetKind('task')).toBe('task')
    expect(parseCatchUpAttentionTargetKind('series')).toBe('series')
    expect(parseCatchUpAttentionTargetKind('habit')).toBeUndefined()
  })

  it('parses a known Catch Up Decision and rejects Delete', () => {
    expect(parseCatchUpDecision('do')).toBe('do')
    expect(parseCatchUpDecision('delay')).toBe('delay')
    expect(parseCatchUpDecision('done')).toBe('done')
    expect(parseCatchUpDecision('archive')).toBe('archive')
    expect(parseCatchUpDecision('delete')).toBeUndefined()
    expect(parseCatchUpDecision(null)).toBeUndefined()
  })

  it('treats Attention Reason as the Decision subset that writes Attention State', () => {
    expect(parseCatchUpAttentionReason('do')).toBe(CATCH_UP_ATTENTION_REASON.do)
    expect(parseCatchUpAttentionReason('done')).toBeUndefined()
  })
})
