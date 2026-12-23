import { describe, expect, it } from 'vitest'
import { get } from 'lodash'
import {
  ARCHIVE_ACTION_TOKEN_FIELD,
  DONE_ACTION_TOKEN_FIELD,
  NOTIFICATION_ACTION_ARCHIVE,
  NOTIFICATION_ACTION_DONE,
  NOTIFICATION_ACTION_TOKEN_FIELD_BY_ACTION,
  NOTIFICATION_ACTIONS,
  TASK_ACTIONS_CATEGORY,
  TASK_DONE_ACTIONS_CATEGORY,
} from '../notification-action'

describe('notification-action contract', () => {
  it('locks the iOS task-action category id', () => {
    expect(TASK_ACTIONS_CATEGORY).toBe('task_actions')
  })

  it('locks the Done-only category id', () => {
    expect(TASK_DONE_ACTIONS_CATEGORY).toBe('task_done_actions')
  })

  it('locks Done and Archive action ids', () => {
    expect(NOTIFICATION_ACTION_DONE).toBe('done')
    expect(NOTIFICATION_ACTION_ARCHIVE).toBe('archive')
    expect(NOTIFICATION_ACTIONS).toEqual(['done', 'archive'])
  })

  it('locks per-action token field names', () => {
    expect(DONE_ACTION_TOKEN_FIELD).toBe('doneActionToken')
    expect(ARCHIVE_ACTION_TOKEN_FIELD).toBe('archiveActionToken')
    expect(get(NOTIFICATION_ACTION_TOKEN_FIELD_BY_ACTION, 'done')).toBe('doneActionToken')
    expect(get(NOTIFICATION_ACTION_TOKEN_FIELD_BY_ACTION, 'archive')).toBe('archiveActionToken')
  })
})
