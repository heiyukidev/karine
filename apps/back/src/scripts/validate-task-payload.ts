import { every, forEach, get, isArray, isBoolean, isNumber, isString, isUndefined } from 'lodash'

export interface TaskPayloadValidation {
  valid: boolean
  reasons: string[]
}

const REQUIRED_STRING_FIELDS = ['title', 'status', 'priority', 'ownerId', 'teamId']
const OPTIONAL_STRING_FIELDS = ['description', 'parentId']
const OPTIONAL_NUMBER_FIELDS = ['dueTime', 'endTime', 'originalOccurrenceDueTime', 'completedAt']

export const validateTaskPayload = (payload: unknown): TaskPayloadValidation => {
  const reasons: string[] = []

  if (!payload || typeof payload !== 'object') {
    return { valid: false, reasons: ['payload is not an object'] }
  }

  forEach(REQUIRED_STRING_FIELDS, (field) => {
    if (!isString(get(payload, field))) {
      reasons.push(`missing or non-string required field "${field}"`)
    }
  })

  const rec = get(payload, 'recurrence')
  if (!isUndefined(rec)) {
    if (!isString(get(rec, 'rrule'))) {
      reasons.push('recurrence missing required "rrule"')
    }
    if (!isString(get(rec, 'timezone'))) {
      reasons.push('recurrence missing required "timezone"')
    }
    if (!isBoolean(get(rec, 'isActive'))) {
      reasons.push('recurrence missing required "isActive"')
    }
    forEach(['previousTaskId', 'rootTaskId'], (field) => {
      const val = get(rec, field)
      if (!isUndefined(val) && !isString(val)) {
        reasons.push(`recurrence non-string optional field "${field}"`)
      }
    })
    const endAt = get(rec, 'endAt')
    if (!isUndefined(endAt) && !isNumber(endAt)) {
      reasons.push('recurrence non-number optional field "endAt"')
    }
    const exceptionOccurrences = get(rec, 'exceptionOccurrences')
    if (
      !isUndefined(exceptionOccurrences) &&
      (!isArray(exceptionOccurrences) || !every(exceptionOccurrences, isNumber))
    ) {
      reasons.push('recurrence non-number-array optional field "exceptionOccurrences"')
    }
  }

  forEach(OPTIONAL_STRING_FIELDS, (field) => {
    const val = get(payload, field)
    if (!isUndefined(val) && !isString(val)) {
      reasons.push(`non-string optional field "${field}"`)
    }
  })

  forEach(OPTIONAL_NUMBER_FIELDS, (field) => {
    const val = get(payload, field)
    if (!isUndefined(val) && !isNumber(val)) {
      reasons.push(`non-number optional field "${field}"`)
    }
  })

  const tagIds = get(payload, 'tagIds')
  if (!isUndefined(tagIds)) {
    if (!isArray(tagIds) || !every(tagIds, isString)) {
      reasons.push('non-string-array optional field "tagIds"')
    }
  }

  const ge = get(payload, 'googleEvent')
  if (!isUndefined(ge)) {
    if (!isString(get(ge, 'eventId'))) {
      reasons.push('googleEvent missing required "eventId"')
    }
    if (!isString(get(ge, 'calendarId'))) {
      reasons.push('googleEvent missing required "calendarId"')
    }
    forEach(['calendarName', 'originalSummary', 'recurringEventId', 'seriesId', 'sourceEventId'], (field) => {
      const val = get(ge, field)
      if (!isUndefined(val) && !isString(val)) {
        reasons.push(`googleEvent non-string optional field "${field}"`)
      }
    })
    forEach(['syncAt', 'originalDueDate', 'originalStartTimeUnix', 'instanceStartTimeUnix'], (field) => {
      const val = get(ge, field)
      if (!isUndefined(val) && !isNumber(val)) {
        reasons.push(`googleEvent non-number optional field "${field}"`)
      }
    })
    const isOriginal = get(ge, 'isTheOriginalTask')
    if (!isUndefined(isOriginal) && !isBoolean(isOriginal)) {
      reasons.push('googleEvent non-boolean optional field "isTheOriginalTask"')
    }
    const origRecurrency = get(ge, 'originalRecurrency')
    if (!isUndefined(origRecurrency)) {
      if (!isArray(origRecurrency) || !every(origRecurrency, isString)) {
        reasons.push('googleEvent non-string-array optional field "originalRecurrency"')
      }
    }
  }

  return { valid: reasons.length === 0, reasons }
}
