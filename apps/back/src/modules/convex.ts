import { ConvexHttpClient } from 'convex/browser'
import { anyApi } from 'convex/server'
import { get, includes, some } from 'lodash'
import logger from './logger'
import type {
  ConvexApiKey,
  ConvexDashboard,
  ConvexGoogleAccount,
  ConvexGoogleCalendar,
  ConvexOrg,
  ConvexTag,
  ConvexTask,
  ConvexTeam,
  ConvexUser,
} from './convexDocs'

export type {
  ConvexApiKey,
  ConvexDashboard,
  ConvexGoogleAccount,
  ConvexGoogleCalendar,
  ConvexOrg,
  ConvexTag,
  ConvexTask,
  ConvexTeam,
  ConvexUser,
} from './convexDocs'

export type ConvexLookupResult<T> = { status: 'ok'; data: T } | { status: 'not_found' } | { status: 'unavailable' }

const CONVEX_URL = process.env.CONVEX_URL
const CONVEX_DEPLOY_KEY = process.env.CONVEX_DEPLOY_KEY
const CONVEX_REQUEST_TIMEOUT_MS = 10_000

let client: ConvexHttpClient | null = null

const getClient = (): ConvexHttpClient | null => {
  if (client) return client
  if (!CONVEX_URL) {
    logger.warn('CONVEX_URL not set – Convex operations disabled')
    return null
  }
  if (!CONVEX_DEPLOY_KEY) {
    logger.warn('CONVEX_DEPLOY_KEY not set – Convex operations will return unavailable')
    return null
  }
  client = new ConvexHttpClient(CONVEX_URL)
  ;(client as any).setAdminAuth(CONVEX_DEPLOY_KEY)
  return client
}

export const describeFnRef = (fnRef: unknown): string => {
  const name = get(fnRef, '_name') ?? get(fnRef, 'name') ?? get(fnRef, 'path')
  return typeof name === 'string' ? name : typeof fnRef === 'string' ? fnRef : 'unknown'
}

const describeError = (err: unknown): string => {
  const message = get(err, 'message')
  return typeof message === 'string' ? message : 'unknown'
}

export const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Convex request timed out after ${ms}ms`)), ms)
  })

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

const safeMutation = async <T>(fnRef: any, args: Record<string, unknown>): Promise<T | null> => {
  const c = getClient()
  if (!c) return null
  try {
    return await withTimeout(c.mutation(fnRef, args), CONVEX_REQUEST_TIMEOUT_MS)
  } catch (err) {
    logger.warn('Convex mutation failed', {
      fn: describeFnRef(fnRef),
      error: describeError(err),
    })
    return null
  }
}

const safeQuery = async <T>(fnRef: any, args: Record<string, unknown>): Promise<T | null> => {
  const c = getClient()
  if (!c) return null
  try {
    return await withTimeout(c.query(fnRef, args), CONVEX_REQUEST_TIMEOUT_MS)
  } catch (err) {
    logger.warn('Convex query failed', {
      fn: describeFnRef(fnRef),
      error: describeError(err),
    })
    return null
  }
}

const safeLookup = async <T>(fnRef: any, args: Record<string, unknown>): Promise<ConvexLookupResult<T>> => {
  const c = getClient()
  if (!c) return { status: 'unavailable' }
  try {
    const result = await withTimeout(c.query(fnRef, args), CONVEX_REQUEST_TIMEOUT_MS)
    return result ? { status: 'ok', data: result as T } : { status: 'not_found' }
  } catch (err) {
    logger.warn('Convex lookup failed', {
      fn: describeFnRef(fnRef),
      error: describeError(err),
    })
    return { status: 'unavailable' }
  }
}

const safeAction = async <T>(fnRef: any, args: Record<string, unknown>): Promise<T | null> => {
  const c = getClient()
  if (!c) return null
  try {
    return await withTimeout(c.action(fnRef, args), CONVEX_REQUEST_TIMEOUT_MS)
  } catch (err) {
    logger.warn('Convex action failed', {
      fn: describeFnRef(fnRef),
      error: describeError(err),
    })
    return null
  }
}

export const toMongoUserShape = (u: ConvexUser) => ({
  _id: u._id,
  id: u._id,
  clerkId: u.clerkId,
  firstName: u.firstName,
  lastName: u.lastName,
  email: u.email,
  isActive: u.isActive,
  isBlocked: u.isBlocked,
  isEmailValid: u.isEmailValid,
  isAgreeingToTermsOfService: u.isAgreeingToTermsOfService,
  subscriptionEndAt: u.subscriptionEndAt,
  pictureUrl: u.pictureUrl,
})

export const toMongoOrgShape = (o: ConvexOrg) => ({
  _id: o._id,
  id: o._id,
  name: o.name,
  pictureUrl: o.pictureUrl,
  ownerIds: o.ownerIds,
  isActive: o.isActive,
})

export const toMongoTeamShape = (t: ConvexTeam) => ({
  _id: t._id,
  id: t._id,
  name: t.name,
  pictureUrl: t.pictureUrl,
  orgId: t.orgId,
  memberIds: t.memberIds,
  ownerIds: t.ownerIds,
  isActive: t.isActive,
  isDeletable: t.isDeletable,
})

const refs = {
  users: {
    upsertByClerkId: anyApi.users.upsertByClerkId,
    linkClerkId: anyApi.users.linkClerkId,
    getByClerkId: anyApi.users.getByClerkId,
    getById: anyApi.users.getById,
    getByEmail: anyApi.users.getByEmail,
    updateProfile: anyApi.users.updateProfile,
  },
  orgs: {
    upsert: anyApi.orgs.upsert,
    getById: anyApi.orgs.getById,
    listByOwner: anyApi.orgs.listByOwner,
    update: anyApi.orgs.update,
    softDelete: anyApi.orgs.softDelete,
  },
  teams: {
    upsert: anyApi.teams.upsert,
    getById: anyApi.teams.getById,
    listByMemberIds: anyApi.teams.listByMemberIds,
    update: anyApi.teams.update,
    archive: anyApi.teams.archive,
    remove: anyApi.teams.remove,
  },
  tags: {
    upsert: anyApi.tags.upsert,
    getById: anyApi.tags.getById,
    getByTitleAndTeam: anyApi.tags.getByTitleAndTeam,
    listByOwnerOrTeam: anyApi.tags.listByOwnerOrTeam,
    update: anyApi.tags.update,
  },
  dashboards: {
    upsert: anyApi.dashboards.upsert,
    getById: anyApi.dashboards.getById,
    listByUser: anyApi.dashboards.listByUser,
    update: anyApi.dashboards.update,
  },
  tasks: {
    findByGoogleEvent: anyApi.tasks.findByGoogleEvent,
    createAdmin: anyApi.tasks.createAdmin,
    updateAdmin: anyApi.tasks.updateAdmin,
    listForBackend: anyApi.tasks.listForBackend,
    archiveByGoogleSeries: anyApi.tasks.archiveByGoogleSeries,
    reassignCalendarTasks: anyApi.tasks.reassignCalendarTasks,
    upsert: anyApi.tasks.upsert,
    getByIdAdmin: anyApi.tasks.getByIdAdmin,
  },
  apiKeys: {
    getByKeyHash: anyApi.apiKeys.getByKeyHash,
    create: anyApi.apiKeys.create,
    listByUserId: anyApi.apiKeys.listByUserId,
    deactivate: anyApi.apiKeys.deactivate,
  },
  googleAccounts: {
    upsert: anyApi.googleAccounts.upsert,
    getById: anyApi.googleAccounts.getById,
    listByUserId: anyApi.googleAccounts.listByUserId,
    findByUserAndEmail: anyApi.googleAccounts.findByUserAndEmail,
    findByAccountEmail: anyApi.googleAccounts.findByAccountEmail,
    update: anyApi.googleAccounts.update,
  },
  googleCalendars: {
    upsert: anyApi.googleCalendars.upsert,
    getById: anyApi.googleCalendars.getById,
    listAll: anyApi.googleCalendars.listAll,
    listByUserId: anyApi.googleCalendars.listByUserId,
    listByGoogleAccountId: anyApi.googleCalendars.listByGoogleAccountId,
    findByUserAndCalendarId: anyApi.googleCalendars.findByUserAndCalendarId,
    findByAccountIdsAndCalendarId: anyApi.googleCalendars.findByAccountIdsAndCalendarId,
    findByWebhookIds: anyApi.googleCalendars.findByWebhookIds,
    findByAccountIdsAndWebhookResourceId: anyApi.googleCalendars.findByAccountIdsAndWebhookResourceId,
    update: anyApi.googleCalendars.update,
  },
  notifications: {
    sendNotificationToUser: anyApi.notifications.sendNotificationToUser,
  },
}

export const toMongoTagShape = (t: ConvexTag) => ({
  _id: t._id,
  id: t._id,
  title: t.title,
  color: t.color,
  status: t.status,
  ownerId: t.ownerId,
  teamId: t.teamId,
})

export const toMongoDashboardShape = (d: ConvexDashboard) => ({
  _id: d._id,
  id: d._id,
  name: d.name,
  userId: d.userId,
  orgId: d.orgId,
  teamIds: d.teamIds,
  isActive: d.isActive,
})

export const convexUsers = {
  upsert: (args: {
    clerkId: string
    firstName: string
    lastName: string
    email: string
    isActive?: boolean
    isBlocked?: boolean
    isEmailValid?: boolean
    isAgreeingToTermsOfService?: boolean
    subscriptionEndAt?: number
    pictureUrl?: string
  }) => safeMutation(refs.users.upsertByClerkId, args),

  getByClerkId: (clerkId: string) => safeQuery<ConvexUser>(refs.users.getByClerkId, { clerkId }),

  getByClerkIdStatus: (clerkId: string) => safeLookup<ConvexUser>(refs.users.getByClerkId, { clerkId }),

  getById: (id: string) => safeQuery<ConvexUser>(refs.users.getById, { id }),

  getByIdStatus: (id: string) => safeLookup<ConvexUser>(refs.users.getById, { id }),

  getByEmail: (email: string) => safeQuery<ConvexUser>(refs.users.getByEmail, { email }),

  updateProfile: (args: { clerkId: string; firstName?: string; lastName?: string; pictureUrl?: string }) =>
    safeMutation(refs.users.updateProfile, args),

  linkClerkId: (args: {
    id: string
    clerkId: string
    firstName?: string
    lastName?: string
    email?: string
    isEmailValid?: boolean
    pictureUrl?: string
  }) => safeMutation(refs.users.linkClerkId, args),
}

export const getUserCandidateIds = (user: { id: string }): string[] => [user.id]

export const includesAnyId = (arr: string[], candidateIds: string[]): boolean =>
  candidateIds.some((cid) => arr.includes(cid))

export const validateConvexTeamAccess = (
  convexTeam: { isActive?: boolean; ownerIds: string[]; memberIds: string[] },
  userIds: string[],
): boolean => {
  if (convexTeam.isActive === false) return false
  return some(userIds, (uid) => includes(convexTeam.ownerIds, uid) || includes(convexTeam.memberIds, uid))
}

export const convexOrgs = {
  upsert: (args: { name: string; ownerIds: string[]; isActive?: boolean; pictureUrl?: string }) =>
    safeMutation(refs.orgs.upsert, args),

  update: (args: { id: string; name?: string; pictureUrl?: string; isActive?: boolean }) =>
    safeMutation(refs.orgs.update, args),

  softDelete: (id: string) => safeMutation(refs.orgs.softDelete, { id }),

  getById: (id: string) => safeQuery<ConvexOrg>(refs.orgs.getById, { id }),

  getByIdStatus: (id: string) => safeLookup<ConvexOrg>(refs.orgs.getById, { id }),

  listByOwner: (args: { ownerId: string; name?: string; isActive?: boolean }) =>
    safeQuery<ConvexOrg[]>(refs.orgs.listByOwner, args),
}

export const convexTeams = {
  upsert: (args: {
    name: string
    orgId: string
    memberIds: string[]
    ownerIds: string[]
    isActive?: boolean
    isDeletable?: boolean
    pictureUrl?: string
  }) => safeMutation(refs.teams.upsert, args),

  update: (args: {
    id: string
    name?: string
    pictureUrl?: string
    isActive?: boolean
    memberIds?: string[]
    ownerIds?: string[]
  }) => safeMutation(refs.teams.update, args),

  archive: (id: string) => safeMutation(refs.teams.archive, { id }),

  remove: (id: string) => safeMutation(refs.teams.remove, { id }),

  getById: (id: string) => safeQuery<ConvexTeam>(refs.teams.getById, { id }),

  getByIdStatus: (id: string) => safeLookup<ConvexTeam>(refs.teams.getById, { id }),

  listByMember: (args: {
    memberId: string
    fallbackMemberId?: string
    orgId?: string
    isActive?: boolean
    isOwner?: boolean
  }) => safeQuery<ConvexTeam[]>(refs.teams.listByMemberIds, args),
}

export const convexTags = {
  upsert: (args: { title: string; color: string; status: string; ownerId: string; teamId: string }) =>
    safeMutation(refs.tags.upsert, args),

  update: (args: { id: string; title?: string; color?: string; status?: string }) =>
    safeMutation(refs.tags.update, args),

  getById: (id: string) => safeQuery<ConvexTag>(refs.tags.getById, { id }),

  getByIdStatus: (id: string) => safeLookup<ConvexTag>(refs.tags.getById, { id }),

  getByTitleAndTeam: (args: { title: string; teamId: string }) =>
    safeQuery<ConvexTag | null>(refs.tags.getByTitleAndTeam, args),

  listByOwnerOrTeam: (args: {
    ownerId?: string
    fallbackOwnerId?: string
    teamId?: string
    title?: string
    status?: string
  }) => safeQuery<ConvexTag[]>(refs.tags.listByOwnerOrTeam, args),
}

export const convexDashboards = {
  upsert: (args: { name: string; userId: string; orgId: string; teamIds: string[]; isActive?: boolean }) =>
    safeMutation(refs.dashboards.upsert, args),

  update: (args: { id: string; name?: string; teamIds?: string[]; isActive?: boolean }) =>
    safeMutation(refs.dashboards.update, args),

  getById: (id: string) => safeQuery<ConvexDashboard>(refs.dashboards.getById, { id }),

  getByIdStatus: (id: string) => safeLookup<ConvexDashboard>(refs.dashboards.getById, { id }),

  listByUser: (args: { userId: string; fallbackUserId?: string; orgId?: string; isActive?: boolean }) =>
    safeQuery<ConvexDashboard[]>(refs.dashboards.listByUser, args),
}

export const convexApiKeys = {
  getByKeyHash: (keyHash: string) => safeQuery<ConvexApiKey | null>(refs.apiKeys.getByKeyHash, { keyHash }),

  create: (args: {
    userId: string
    keyHash: string
    keyPrefix: string
    name: string
    teamIds: string[]
    isActive: boolean
  }) => safeMutation<string>(refs.apiKeys.create, args),

  listByUserId: (userId: string) => safeQuery<ConvexApiKey[]>(refs.apiKeys.listByUserId, { userId }),

  deactivate: (id: string) => safeMutation<string | null>(refs.apiKeys.deactivate, { id }),
}

export type FindByGoogleEventArgs = {
  ownerId: string
  fallbackOwnerId?: string
  eventId: string
  seriesId?: string
  instanceStartTimeUnix?: number
  sourceEventId?: string
  recurringEventId?: string
  originalStartTimeUnix?: number
  eventStartTimeUnix?: number
}

export type FindByGoogleEventResult = { task: ConvexTask; strategy: string }

export const convexTasks = {
  findByGoogleEvent: (args: FindByGoogleEventArgs) =>
    safeQuery<FindByGoogleEventResult | null>(refs.tasks.findByGoogleEvent, args),

  findByGoogleEventStatus: (args: FindByGoogleEventArgs) =>
    safeLookup<FindByGoogleEventResult>(refs.tasks.findByGoogleEvent, args),

  createAdmin: (task: Record<string, unknown>, taskWriteOrigin: 'google_sync' | 'mcp' | 'unknown' = 'google_sync') =>
    safeMutation<ConvexTask>(refs.tasks.createAdmin, { task, taskWriteOrigin }),

  updateAdmin: (args: {
    taskId: string
    patch: Record<string, unknown>
    cascadeStatus?: boolean
    cascadeTeamId?: boolean
    taskWriteOrigin?: 'google_sync' | 'mcp' | 'unknown'
  }) =>
    safeMutation<ConvexTask>(refs.tasks.updateAdmin, {
      ...args,
      taskWriteOrigin: args.taskWriteOrigin ?? 'google_sync',
    }),

  listForBackend: (args: {
    ownerId: string
    fallbackOwnerId?: string
    teamIds?: string[]
    status?: string
    priorities?: string[]
    afterDueDate?: number
    beforeDueDate?: number
    completedAt?: number
    beforeCompletedAt?: number
    title?: string
  }) => safeQuery<ConvexTask[]>(refs.tasks.listForBackend, args),

  archiveByGoogleSeries: (args: { seriesId: string; ownerId: string; fallbackOwnerId?: string; afterTimeMs: number }) =>
    safeMutation<number>(refs.tasks.archiveByGoogleSeries, args),

  reassignCalendarTasks: (args: {
    ownerId: string
    fallbackOwnerId?: string
    calendarId: string
    targetTeamId: string
    googleCalendarId?: string
  }) => safeMutation<number>(refs.tasks.reassignCalendarTasks, args),

  upsert: (task: Record<string, unknown>) => safeMutation<string>(refs.tasks.upsert, { task }),

  getById: (taskId: string) => safeQuery<ConvexTask>(refs.tasks.getByIdAdmin, { taskId }),
}

export const convexGoogleAccounts = {
  upsert: (args: {
    userId: string
    accountEmail: string
    refresh_token: string
    scope: string
    isLegacyOnly?: boolean
    legacyReminderLastSentAt?: number
  }) => safeMutation<string>(refs.googleAccounts.upsert, args),

  getById: (id: string) => safeQuery<ConvexGoogleAccount>(refs.googleAccounts.getById, { id }),

  listByUserId: (args: { userId: string; fallbackUserId?: string }) =>
    safeQuery<ConvexGoogleAccount[]>(refs.googleAccounts.listByUserId, args),

  findByUserAndEmail: (args: { userId: string; accountEmail: string; fallbackUserId?: string }) =>
    safeQuery<ConvexGoogleAccount | null>(refs.googleAccounts.findByUserAndEmail, args),

  findByAccountEmail: (accountEmail: string) =>
    safeQuery<ConvexGoogleAccount[]>(refs.googleAccounts.findByAccountEmail, {
      accountEmail,
    }),

  update: (args: {
    id: string
    userId?: string
    refresh_token?: string
    scope?: string
    isLegacyOnly?: boolean
    legacyReminderLastSentAt?: number
  }) => safeMutation<ConvexGoogleAccount>(refs.googleAccounts.update, args),
}

export const convexGoogleCalendars = {
  upsert: (args: {
    googleAccountId: string
    userId: string
    calendarName: string
    calendarId: string
    targetTeamId?: string
    syncToken?: string
    webhookResourceId?: string
    webhookChannelId?: string
    webhookExpiration?: string
    isWebhookSupported?: boolean
    isSyncActive?: boolean
  }) => safeMutation<string>(refs.googleCalendars.upsert, args),

  getById: (id: string) => safeQuery<ConvexGoogleCalendar>(refs.googleCalendars.getById, { id }),

  listAll: () => safeQuery<ConvexGoogleCalendar[]>(refs.googleCalendars.listAll, {}),

  listByUserId: (args: { userId: string; fallbackUserId?: string }) =>
    safeQuery<ConvexGoogleCalendar[]>(refs.googleCalendars.listByUserId, args),

  listByGoogleAccountId: (googleAccountId: string) =>
    safeQuery<ConvexGoogleCalendar[]>(refs.googleCalendars.listByGoogleAccountId, { googleAccountId }),

  findByUserAndCalendarId: (args: { userId: string; calendarId: string; fallbackUserId?: string }) =>
    safeQuery<ConvexGoogleCalendar | null>(refs.googleCalendars.findByUserAndCalendarId, args),

  findByAccountIdsAndCalendarId: (args: { googleAccountIds: string[]; calendarId: string }) =>
    safeQuery<ConvexGoogleCalendar | null>(refs.googleCalendars.findByAccountIdsAndCalendarId, args),

  findByWebhookIds: (args: { webhookResourceId: string; webhookChannelId: string }) =>
    safeQuery<ConvexGoogleCalendar | null>(refs.googleCalendars.findByWebhookIds, args),

  findByAccountIdsAndWebhookResourceId: (args: { googleAccountIds: string[]; webhookResourceId: string }) =>
    safeQuery<ConvexGoogleCalendar | null>(refs.googleCalendars.findByAccountIdsAndWebhookResourceId, args),

  update: (args: {
    id: string
    userId?: string
    calendarName?: string
    targetTeamId?: string
    syncToken?: string
    webhookResourceId?: string
    webhookChannelId?: string
    webhookExpiration?: string
    isWebhookSupported?: boolean
    isSyncActive?: boolean
  }) => safeMutation<ConvexGoogleCalendar>(refs.googleCalendars.update, args),
}

export const convexNotifications = {
  sendToUser: (args: { userId: string; title: string; body?: string; data?: Record<string, string> }) =>
    safeAction(refs.notifications.sendNotificationToUser, args),
}
