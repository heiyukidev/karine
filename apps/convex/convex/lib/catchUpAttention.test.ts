import { catchUpAttentionForTask } from '@karine/types/catch-up'
import { buildVirtualOccurrenceId } from '@karine/types/series'
import { describe, expect, it } from 'vitest'
import { get } from 'lodash'
import { hiddenKeysFromActiveAttentionRecords } from './catchUp'
import { fromConvexTask } from './taskDoc'

const attentionTargetForCard = (task: Parameters<typeof fromConvexTask>[0]) =>
  get(catchUpAttentionForTask(fromConvexTask(task)), 'target')

describe('catchUpAttentionForTask', () => {
  it('targets the series root for overdue virtual recurrence cards', () => {
    const rootId = 'k57abcserieshead0001'
    const slot = Date.UTC(2026, 4, 1, 12, 0, 0)
    expect(
      attentionTargetForCard({
        _id: buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot }),
        recurrence: {
          rrule: 'FREQ=DAILY',
          rootTaskId: rootId,
          isActive: true,
        },
      }),
    ).toEqual({
      attentionTargetKind: 'series',
      attentionTargetId: rootId,
    })
  })

  it('targets the Task for Google Event virtual ids', () => {
    const rootId = 'k57abcgoogleseries01'
    const slot = Date.UTC(2026, 4, 1, 12, 0, 0)
    const virtualId = buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot })
    expect(
      attentionTargetForCard({
        _id: virtualId,
        recurrence: {
          rrule: 'FREQ=DAILY',
          rootTaskId: rootId,
          isActive: true,
        },
        googleEvent: { eventId: 'evt_1' },
      }),
    ).toEqual({
      attentionTargetKind: 'task',
      attentionTargetId: virtualId,
    })
  })

  it('targets the persisted task for non-virtual ids', () => {
    expect(
      attentionTargetForCard({
        _id: 'persistedOcc123',
        recurrence: {
          rrule: 'FREQ=DAILY',
          rootTaskId: 'root',
          isActive: true,
        },
      }),
    ).toEqual({
      attentionTargetKind: 'task',
      attentionTargetId: 'persistedOcc123',
    })
  })
})

describe('hiddenKeysFromActiveAttentionRecords', () => {
  it('treats expiresAt equal to now as expired (strict > now)', () => {
    expect(
      hiddenKeysFromActiveAttentionRecords(
        [
          {
            attentionTargetKind: 'task',
            attentionTargetId: 't-edge',
            expiresAt: 5000,
          },
        ],
        5000,
      ),
    ).toEqual(new Set())
  })

  it('drops expired rows', () => {
    expect(
      hiddenKeysFromActiveAttentionRecords(
        [
          {
            attentionTargetKind: 'series',
            attentionTargetId: 'r1',
            expiresAt: 100,
          },
          {
            attentionTargetKind: 'task',
            attentionTargetId: 't1',
            expiresAt: 5000,
          },
        ],
        1000,
      ),
    ).toEqual(new Set(['task:t1']))
  })
})
