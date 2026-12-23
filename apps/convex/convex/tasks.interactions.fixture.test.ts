import { filter, find, get, cloneDeep, map, orderBy } from 'lodash'
import { DateTime } from 'luxon'
import { buildVirtualOccurrenceId, normalizeTrackingIntervals } from '@karine/types/series'
import { deleteForCurrentUserHandler } from './tasks'
import {
  createForUserInner,
  updateForUserInner,
  archiveForUserInner,
  markAsCompletedForUserInner,
} from './lib/taskWrite'
import { pauseForUserInner, reenableForUserInner } from './lib/series'
import { trackingFromDoc, type ConvexRecurrenceDoc } from './lib/taskDoc'

export const createMultiTableMockCtx = (tables: Record<string, any[]>, identity = { subject: 'clerk_user_1' }) => {
  const data: Record<string, any[]> = {}
  for (const [table, docs] of Object.entries(tables)) {
    data[table] = docs.map((d) => ({ ...d }))
  }

  const matchIndex = (docs: any[], indexFn: (q: any) => any) => {
    const constraints: ((item: any) => boolean)[] = []
    const q: any = {
      eq: (field: string, value: any) => {
        constraints.push((item) => get(item, field) === value)
        return q
      },
      lte: (field: string, value: any) => {
        constraints.push((item) => get(item, field) <= value)
        return q
      },
      gte: (field: string, value: any) => {
        constraints.push((item) => get(item, field) >= value)
        return q
      },
    }
    indexFn(q)
    return filter(docs, (item) => constraints.every((matches) => matches(item)))
  }

  return {
    auth: {
      getUserIdentity: async () => identity,
    },
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => ({
        withIndex: (name: string, indexFn: any) => ({
          order: (direction: 'asc' | 'desc') => {
            const fields = name.replace(/^by_/, '').split('_and_')
            const sorted = () =>
              orderBy(
                matchIndex(data[table] ?? [], indexFn),
                fields,
                map(fields, () => direction),
              )
            return {
              collect: async () => sorted(),
              first: async () => sorted()[0] ?? null,
              take: async (n: number) => sorted().slice(0, n),
            }
          },
          collect: async () => matchIndex(data[table] ?? [], indexFn),
          unique: async () => matchIndex(data[table] ?? [], indexFn)[0] ?? null,
          first: async () => matchIndex(data[table] ?? [], indexFn)[0] ?? null,
          take: async (n: number) => matchIndex(data[table] ?? [], indexFn).slice(0, n),
        }),
        collect: async () => [...(data[table] ?? [])],
      }),
      get: async (id: any) => {
        for (const docs of Object.values(data)) {
          const found = docs.find((d: any) => d._id === id)
          if (found) return found
        }
        return null
      },
      patch: async (id: any, patch: Record<string, unknown>) => {
        for (const docs of Object.values(data)) {
          const idx = docs.findIndex((d: any) => d._id === id)
          if (idx >= 0) {
            docs[idx] = { ...docs[idx], ...patch }
            return
          }
        }
      },
      insert: async (table: string, doc: any) => {
        const id = `gen_${Math.random().toString(36).slice(2)}`
        if (!data[table]) data[table] = []
        data[table].push({ ...doc, _id: id, _creationTime: Date.now() })
        return id
      },
      delete: async (id: any) => {
        for (const docs of Object.values(data)) {
          const idx = docs.findIndex((d: any) => d._id === id)
          if (idx >= 0) {
            docs.splice(idx, 1)
            return
          }
        }
      },
    },
    _data: data,
  }
}

export const baseUser = { _id: 'user_1', clerkId: 'clerk_user_1' }
export const baseTeam = { _id: 'team_a', memberIds: ['user_1'], ownerIds: [], orgId: 'org_1' }
export const timezone = 'America/New_York'
export const dueTime = DateTime.now().setZone(timezone).startOf('day').plus({ hours: 9 }).toMillis()
// A Series keeps its wall-clock time across DST, so slots move by calendar days, not by 24 hours.
export const shiftDays = (ms: number, days: number) =>
  DateTime.fromMillis(ms, { zone: timezone }).plus({ days }).toMillis()

export const createFixtureCtx = () =>
  createMultiTableMockCtx({
    users: [baseUser],
    teams: [baseTeam],
    teamMemberLinks: [],
    tasks: [],
  })

export const getTask = (ctx: ReturnType<typeof createFixtureCtx>, taskId: string) =>
  ctx._data.tasks.find((t) => t._id === taskId) ?? null

export const seriesTasksForRoot = (ctx: ReturnType<typeof createFixtureCtx>, rootTaskId: string) =>
  filter(ctx._data.tasks, (t) => (t.recurrence?.rootTaskId ?? t._id) === rootTaskId)

export const liveHeadForRoot = (ctx: ReturnType<typeof createFixtureCtx>, rootTaskId: string) =>
  find(seriesTasksForRoot(ctx, rootTaskId), (t) => t.status === 'active' && t.recurrence?.isActive !== false)

export const findOpenTrackingInterval = (doc?: Parameters<typeof trackingFromDoc>[0]) =>
  find(normalizeTrackingIntervals(trackingFromDoc(doc)), (interval) => interval.endAt === undefined)

type RecurrenceInput = {
  rrule: string
  timezone: string
  isActive: boolean
  rootTaskId?: string
}

type CreateTaskOpts = {
  title?: string
  teamId?: string
  dueTime?: number
  recurrence?: RecurrenceInput
}

type UpdateTaskOpts = {
  title?: string
  recurrence?: RecurrenceInput | null
  occurrenceDueTime?: number
  updateAllNext?: boolean
  dueTime?: number | null
}

type CompleteTaskOpts = {
  occurrenceDueTime?: number
  asVirtualId?: boolean
  headOnly?: boolean
}

type ArchiveOccurrenceOpts = {
  allNext?: boolean
  asVirtualId?: boolean
}

type SeriesMemberOpts = {
  _id: string
  dueTime?: number
  originalOccurrenceDueTime?: number
  /** Overrides the defaults a series member's recurrence gets from the head. */
  recurrence?: Partial<ConvexRecurrenceDoc>
  tracking?: { trackingIntervals?: Array<{ startAt: number; endAt?: number }> }
  status?: string
  title?: string
  includeTracking?: boolean
}

export class InteractionTask {
  readonly taskId: string
  doc: any
  private readonly ctx: ReturnType<typeof createFixtureCtx>
  private readonly user: any

  constructor(ctx: ReturnType<typeof createFixtureCtx>, user: any, taskId: string) {
    this.ctx = ctx
    this.user = user
    this.taskId = taskId
    this.doc = getTask(ctx, taskId)
  }

  refresh() {
    this.doc = getTask(this.ctx, this.taskId)
    return this
  }

  addSeriesMember(member: SeriesMemberOpts) {
    const head = this.doc
    const recurrence = {
      rrule: 'FREQ=DAILY',
      timezone,
      isActive: true,
      rootTaskId: this.taskId,
      previousTaskId: this.taskId,
      ...member.recurrence,
    }
    const memberDoc: Record<string, unknown> = {
      _id: member._id,
      ownerId: 'user_1',
      teamId: head.teamId ?? 'team_a',
      status: member.status ?? 'active',
      title: member.title ?? head.title ?? 'Water plants',
      dueTime: member.dueTime ?? dueTime + 86_400_000,
      originalOccurrenceDueTime: member.originalOccurrenceDueTime,
      recurrence,
    }
    if (member.includeTracking ?? true) {
      memberDoc.tracking = get(member, 'tracking') ?? (head.tracking ? cloneDeep(head.tracking) : undefined)
    } else if (member.tracking !== undefined) {
      memberDoc.tracking = member.tracking
    }
    this.ctx._data.tasks.push(memberDoc)
    return this
  }

  async attachRecurrence(rrule = 'FREQ=DAILY') {
    const result = await updateForUserInner(this.ctx as any, this.user, {
      taskId: this.taskId,
      recurrence: { rrule, timezone, isActive: true },
    })
    this.doc = result!
    return this
  }

  async pause() {
    const result = await pauseForUserInner(this.ctx as any, this.user, this.taskId)
    this.doc = result!
    return this
  }

  async reenable() {
    const result = await reenableForUserInner(this.ctx as any, this.user, this.taskId)
    this.doc = result!
    return this
  }

  async changeRrule(rrule: string) {
    const recurrence = this.doc.recurrence
    const result = await updateForUserInner(this.ctx as any, this.user, {
      taskId: this.taskId,
      recurrence: {
        rrule,
        timezone,
        isActive: recurrence?.isActive !== false,
        rootTaskId: recurrence?.rootTaskId ?? this.taskId,
      },
    })
    this.doc = result!
    return this
  }

  async archive() {
    await archiveForUserInner(this.ctx as any, this.user, { taskId: this.taskId })
    this.refresh()
    return this
  }

  async archiveSeries() {
    const slot = this.doc.dueTime
    await archiveForUserInner(this.ctx as any, this.user, {
      taskId: this.taskId,
      occurrenceDueTime: slot,
      archiveAllNext: true,
    })
    this.refresh()
    return this
  }

  async complete(opts: CompleteTaskOpts = {}) {
    const rootId = this.doc.recurrence?.rootTaskId ?? this.taskId
    const slot = opts.occurrenceDueTime ?? this.doc.dueTime
    const omitOccurrenceDueTime = opts.asVirtualId || opts.headOnly
    const result = await markAsCompletedForUserInner(this.ctx as any, this.user, {
      taskId: opts.asVirtualId
        ? buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot })
        : this.taskId,
      ...(omitOccurrenceDueTime ? {} : { occurrenceDueTime: slot }),
    })
    this.refresh()
    return result!
  }

  async archiveOccurrence(occurrenceDueTime: number, opts: ArchiveOccurrenceOpts = {}) {
    const rootId = this.doc.recurrence?.rootTaskId ?? this.taskId
    const result = await archiveForUserInner(this.ctx as any, this.user, {
      taskId: opts.asVirtualId
        ? buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot: occurrenceDueTime })
        : this.taskId,
      ...(opts.asVirtualId ? {} : { occurrenceDueTime }),
      archiveAllNext: opts.allNext,
    })
    this.refresh()
    return result!
  }

  async deleteOccurrence(occurrenceDueTime: number, opts: { asVirtualId?: boolean } = {}) {
    const rootId = this.doc.recurrence?.rootTaskId ?? this.taskId
    const result = await deleteForCurrentUserHandler(this.ctx as any, {
      taskId: opts.asVirtualId
        ? buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootId, slot: occurrenceDueTime })
        : this.taskId,
      ...(opts.asVirtualId ? {} : { occurrenceDueTime }),
    })
    this.refresh()
    return result
  }

  async update(opts: UpdateTaskOpts) {
    const result = await updateForUserInner(this.ctx as any, this.user, {
      taskId: this.taskId,
      ...opts,
    })
    this.doc = result!
    return this
  }

  async linkGoogleEvent(eventId = 'google_evt_1', calendarId = 'cal_1') {
    await this.ctx.db.patch(this.taskId, {
      googleEvent: { eventId, calendarId },
    })
    this.refresh()
    return this
  }
}

export const createInteraction = () => {
  const ctx = createFixtureCtx()
  const user = baseUser as any

  return {
    ctx,
    user,
    async create(opts: CreateTaskOpts = {}) {
      const created = await createForUserInner(ctx as any, user, {
        title: opts.title ?? 'Water plants',
        teamId: opts.teamId ?? 'team_a',
        dueTime: opts.dueTime ?? dueTime,
        recurrence: opts.recurrence,
      })
      return new InteractionTask(ctx, user, created!._id)
    },
    task(taskId: string) {
      return new InteractionTask(ctx, user, taskId)
    },
    getTask(taskId: string) {
      return getTask(ctx, taskId)
    },
    seriesTasks(rootTaskId: string) {
      return seriesTasksForRoot(ctx, rootTaskId)
    },
    liveHead(rootTaskId: string) {
      return liveHeadForRoot(ctx, rootTaskId)
    },
  }
}
