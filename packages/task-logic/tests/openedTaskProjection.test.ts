import { assign, get } from 'lodash'
import { describe, expect, it } from 'vitest'
import { ExternalTaskSourceKind } from '@karine/types'

import { loadOpenedTask } from '../edit'

const SERIES_ID = 'task_series_1'
const SERIES_DUE = 1_704_067_200_000
const SERIES_END = 1_704_070_800_000
const OCCURRENCE_DUE = 1_704_672_000_000
const FORM_END = 1_704_675_600_000
const OPENED_OCCURRENCE_ID = 'task_series_1::1704672000000'

const seriesHeadRow = () =>
  assign(
    {},
    {
      _id: SERIES_ID,
      dueTime: SERIES_DUE,
      endTime: SERIES_END,
    },
  )

const convexGoogleRow = () =>
  assign(
    {},
    {
      _id: SERIES_ID,
      _creationTime: 1_700_000_000_000,
      title: 'Standup',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      dueTime: SERIES_DUE,
      endTime: SERIES_END,
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', calendarName: 'Work' },
    },
  )

describe('loadOpenedTask', () => {
  it('projects the same identity for formRow and seriesHead when the series head is opened', () => {
    const { formRow, seriesHead } = loadOpenedTask(seriesHeadRow(), SERIES_ID)

    expect(formRow).toBe(seriesHead)
    expect(formRow.id).toBe(SERIES_ID)
    expect(formRow.dueTime).toBe(SERIES_DUE)
    expect(formRow.endTime).toBe(SERIES_END)
  })

  it('overlays Virtual occurrence identity on formRow and keeps the series head', () => {
    const { formRow, seriesHead } = loadOpenedTask(seriesHeadRow(), OPENED_OCCURRENCE_ID)

    expect(seriesHead).not.toBe(formRow)
    expect(seriesHead.id).toBe(SERIES_ID)
    expect(seriesHead.dueTime).toBe(SERIES_DUE)
    expect(seriesHead.endTime).toBe(SERIES_END)

    expect(formRow.id).toBe(OPENED_OCCURRENCE_ID)
    expect(formRow.dueTime).toBe(OCCURRENCE_DUE)
    expect(formRow.endTime).toBe(FORM_END)
    expect(get(formRow, 'originalOccurrenceDueTime')).toBe(OCCURRENCE_DUE)
  })

  it('maps a raw Convex Google Event row onto domain formRow and seriesHead', () => {
    const rawRow = convexGoogleRow()

    const { formRow, seriesHead } = loadOpenedTask(rawRow, SERIES_ID)

    expect(formRow).toBe(seriesHead)
    expect(formRow.id).toBe(SERIES_ID)
    expect(formRow.title).toBe('Standup')
    expect(formRow.dueTime).toBe(SERIES_DUE)
    expect(formRow.endTime).toBe(SERIES_END)
    expect(formRow.calendarName).toBe('Work')
    expect(formRow.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(formRow).not.toHaveProperty('googleEvent')
    expect(seriesHead).not.toHaveProperty('googleEvent')
  })

  it('overlays Virtual occurrence identity on formRow and keeps the mapped series head', () => {
    const rawRow = convexGoogleRow()

    const { formRow, seriesHead } = loadOpenedTask(rawRow, OPENED_OCCURRENCE_ID)

    expect(seriesHead).not.toBe(formRow)
    expect(seriesHead.id).toBe(SERIES_ID)
    expect(seriesHead.dueTime).toBe(SERIES_DUE)
    expect(seriesHead.endTime).toBe(SERIES_END)
    expect(seriesHead.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(seriesHead).not.toHaveProperty('googleEvent')

    expect(formRow.id).toBe(OPENED_OCCURRENCE_ID)
    expect(formRow.dueTime).toBe(OCCURRENCE_DUE)
    expect(formRow.endTime).toBe(FORM_END)
    expect(get(formRow, 'originalOccurrenceDueTime')).toBe(OCCURRENCE_DUE)
    expect(formRow.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(formRow.calendarName).toBe('Work')
    expect(formRow).not.toHaveProperty('googleEvent')
  })
})
