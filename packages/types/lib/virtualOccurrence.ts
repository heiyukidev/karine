import { assign, get, isEqual, isString, omit, trim } from 'lodash'

export type OccurrenceIdentity =
  | { kind: 'virtual'; seriesRootId: string; slot: number }
  | { kind: 'persisted'; seriesRootId: string }

const SEPARATOR = '::'

export function buildVirtualOccurrenceId(identity: Extract<OccurrenceIdentity, { kind: 'virtual' }>): string {
  return `${get(identity, 'seriesRootId')}${SEPARATOR}${get(identity, 'slot')}`
}

function parseVirtualOccurrenceId(
  raw: string | undefined,
): Extract<OccurrenceIdentity, { kind: 'virtual' }> | undefined {
  if (!raw) {
    return undefined
  }

  const separatorIndex = raw.indexOf(SEPARATOR)
  if (separatorIndex <= 0 || separatorIndex >= raw.length - 1) {
    return undefined
  }

  const seriesRootId = raw.slice(0, separatorIndex)
  const slotRaw = raw.slice(separatorIndex + SEPARATOR.length)
  const slot = Number(slotRaw)

  if (slotRaw === '' || !Number.isFinite(slot)) {
    return undefined
  }

  return { kind: 'virtual', seriesRootId, slot }
}

export function parseOccurrenceIdentity(raw: string | undefined): OccurrenceIdentity | undefined {
  const virtual = parseVirtualOccurrenceId(raw)
  if (virtual) {
    return virtual
  }
  if (raw) {
    return { kind: 'persisted', seriesRootId: raw }
  }
  return undefined
}

export function sameOccurrenceIdentity(left: string, right: string): boolean {
  return isEqual(parseOccurrenceIdentity(trim(left)), parseOccurrenceIdentity(trim(right)))
}

export function sameSeriesRoot(left: string, right: string): boolean {
  const a = parseOccurrenceIdentity(trim(left))
  const b = parseOccurrenceIdentity(trim(right))
  const seriesRootId = trim(get(a, 'seriesRootId') ?? '')
  return seriesRootId !== '' && get(a, 'seriesRootId') === get(b, 'seriesRootId')
}

export function toOccurrenceWriteArgs(
  taskId: string,
  slot?: number,
): {
  baseTaskId: string
  slot: number | undefined
} {
  const identity = parseOccurrenceIdentity(taskId)
  return {
    baseTaskId: get(identity, 'seriesRootId', taskId),
    slot: slot ?? get(identity, 'slot'),
  }
}

export function toConvexOccurrenceMutationArgs<
  Extra extends { occurrenceDueTime?: number | undefined } & Record<string, unknown> = {
    occurrenceDueTime?: number | undefined
  },
>(
  taskId: string,
  extra?: Extra,
): Omit<Extra, 'occurrenceDueTime'> & { taskId: string; occurrenceDueTime: number | undefined } {
  const writeArgs = toOccurrenceWriteArgs(taskId, get(extra, 'occurrenceDueTime'))
  const rest = omit(extra ?? ({} as Extra), ['occurrenceDueTime']) as Omit<Extra, 'occurrenceDueTime'>
  return assign(rest, {
    taskId: get(writeArgs, 'baseTaskId'),
    occurrenceDueTime: get(writeArgs, 'slot'),
  })
}

/** Series root + optional Slot. The Occurrence identity callers hold. */
export type OccurrenceRef = OccurrenceIdentity

export const occurrenceRef = parseOccurrenceIdentity
export const occurrenceId = buildVirtualOccurrenceId

export function occurrenceWriteArgs(
  refOrTaskId: OccurrenceRef | string,
  slot?: number,
): {
  baseTaskId: string
  slot: number | undefined
} {
  if (isString(refOrTaskId)) {
    return toOccurrenceWriteArgs(refOrTaskId, slot)
  }
  return {
    baseTaskId: get(refOrTaskId, 'seriesRootId'),
    slot: slot ?? get(refOrTaskId, 'slot'),
  }
}

export function occurrenceMutationArgs<
  Extra extends { occurrenceDueTime?: number | undefined } & Record<string, unknown> = {
    occurrenceDueTime?: number | undefined
  },
>(
  refOrTaskId: OccurrenceRef | string,
  extra?: Extra,
): Omit<Extra, 'occurrenceDueTime'> & { taskId: string; occurrenceDueTime: number | undefined } {
  if (isString(refOrTaskId)) {
    return toConvexOccurrenceMutationArgs(refOrTaskId, extra)
  }
  const encoded =
    get(refOrTaskId, 'kind') === 'virtual'
      ? occurrenceId(refOrTaskId as Extract<OccurrenceRef, { kind: 'virtual' }>)
      : get(refOrTaskId, 'seriesRootId')
  return toConvexOccurrenceMutationArgs(encoded, extra)
}
