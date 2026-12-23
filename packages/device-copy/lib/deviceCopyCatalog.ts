import { assign, compact, filter, get, includes, map, trim } from 'lodash'

import type { DeviceCopyRecord, PendingWriteRecord } from './deviceCopyStore'
import { paintingWrites, paintRows } from './paint'

export type DeviceCopyCatalogListRow = {
  _id: string
  name: string
  orgId: string
  isDeletable?: boolean
  isActive?: boolean
}

export type DeviceCopyCatalogTagRow = {
  _id: string
  title: string
  color: string
  teamId?: string
  status?: string
}

export type ResolveDeviceCopyCatalogListsArgs = {
  live: readonly DeviceCopyCatalogListRow[] | undefined
  lists: readonly DeviceCopyRecord[]
  pendingWrites: readonly PendingWriteRecord[]
  orgId: string
}

export type ResolveDeviceCopyCatalogTagsArgs = {
  live: readonly DeviceCopyCatalogTagRow[] | undefined
  tags: readonly DeviceCopyRecord[]
  pendingWrites: readonly PendingWriteRecord[]
  orgId: string
}

const parseListRecord = (record: DeviceCopyRecord, orgId: string): DeviceCopyCatalogListRow | null => {
  try {
    const payload: unknown = JSON.parse(record.payload)
    const id = trim(String(get(payload, '_id') || get(payload, 'id') || record.id))
    if (id === '') return null
    const name = trim(String(get(payload, 'name') ?? ''))
    const rowOrgId = trim(String(get(payload, 'orgId') || orgId))
    if (rowOrgId !== orgId) return null
    const isDeletable = get(payload, 'isDeletable')
    const isActive = get(payload, 'isActive')
    return assign(
      {
        _id: id,
        name,
        orgId: rowOrgId,
      },
      typeof isDeletable === 'boolean' ? { isDeletable } : {},
      typeof isActive === 'boolean' ? { isActive } : {},
    )
  } catch {
    return null
  }
}

const parseTagRecord = (record: DeviceCopyRecord): DeviceCopyCatalogTagRow | null => {
  try {
    const payload: unknown = JSON.parse(record.payload)
    const id = trim(String(get(payload, '_id') || get(payload, 'id') || record.id))
    if (id === '') return null
    const title = trim(String(get(payload, 'title') ?? get(payload, 'name') ?? ''))
    const color = trim(String(get(payload, 'color') ?? ''))
    const teamId = trim(String(get(payload, 'teamId') ?? ''))
    const status = trim(String(get(payload, 'status') ?? ''))
    return assign(
      {
        _id: id,
        title,
        color,
      },
      teamId !== '' ? { teamId } : {},
      status !== '' ? { status } : {},
    )
  } catch {
    return null
  }
}

const deviceListsForOrg = (lists: readonly DeviceCopyRecord[], orgId: string): DeviceCopyCatalogListRow[] =>
  compact(map(lists, (record) => parseListRecord(record, orgId)))

const deviceTags = (tags: readonly DeviceCopyRecord[]): DeviceCopyCatalogTagRow[] =>
  compact(map(tags, (record) => parseTagRecord(record)))

const mergeLiveWithDevice = <T extends { _id: string }>(
  live: readonly T[] | undefined,
  deviceRows: readonly T[],
): T[] => {
  if (live === undefined) {
    return [...deviceRows]
  }
  const liveIds = map(live, (row) => row._id)
  const extras = filter(deviceRows, (row) => !includes(liveIds, row._id))
  return [...live, ...extras]
}

/** Pending and Refused edits lay over each row in order; a delete hides it. */
const withWrites = <T extends { _id: string }>(
  rows: readonly T[],
  pendingWrites: readonly PendingWriteRecord[],
  orgId: string,
  targetKind: 'list' | 'tag',
): T[] =>
  paintRows(
    rows as readonly (T & Record<string, unknown>)[],
    paintingWrites(pendingWrites, { orgId, targetKind, statuses: ['pending', 'refused'] }),
    (row) => row._id,
  )

/**
 * Drawer / by-id catalog for Lists: live Convex rows plus Device-copy Create ids
 * not yet on the server. Cold live falls back to the Device copy only.
 * List edits not yet confirmed show on live names; a delete hides the row.
 */
export function resolveDeviceCopyCatalogLists(args: ResolveDeviceCopyCatalogListsArgs): DeviceCopyCatalogListRow[] {
  const merged = mergeLiveWithDevice(args.live, deviceListsForOrg(args.lists, args.orgId))
  return withWrites(merged, args.pendingWrites, args.orgId, 'list')
}

/**
 * Lists a picker or the drawer may offer: archived Lists stay readable by id but are not listed.
 * `keepId` keeps the List a Task already sits in, so its picker still names it once archived.
 */
export const activeCatalogLists = <T extends { _id: string; isActive?: boolean }>(
  rows: readonly T[],
  keepId?: string,
): T[] => filter(rows, (row) => row.isActive !== false || row._id === keepId)

/**
 * Drawer catalog for Tags: same live + Device-copy Create-id merge as Lists.
 * Tag edits not yet confirmed show on live titles and colors; a delete hides the row.
 */
export function resolveDeviceCopyCatalogTags(args: ResolveDeviceCopyCatalogTagsArgs): DeviceCopyCatalogTagRow[] {
  const merged = mergeLiveWithDevice(args.live, deviceTags(args.tags))
  return withWrites(merged, args.pendingWrites, args.orgId, 'tag')
}
