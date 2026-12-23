import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import { habitCheckSourceValidator, habitPhaseValidator } from './lib/habitValidators'
import { activityActorValidator } from './lib/activityValidators'
import { receiptEffectValidator } from './lib/receiptValidators'
import { reminderDaysValidator, reminderOwnerValidator } from './lib/reminderValidators'
import {
  reviewCompletionOutcomeValidator,
  reviewKindValidator,
  savedReviewTimesValidator,
} from './lib/reviewValidators'

const contactStatus = v.union(v.literal('pending'), v.literal('accepted'), v.literal('refused'))

const taskMembershipSource = v.union(v.literal('direct'), v.literal('subtree_inherit'))

const shareUpdateChannel = v.union(v.literal('push'), v.literal('email'), v.literal('both'))

const taskShareHistoryEventType = v.union(
  v.literal('field_edit'),
  v.literal('attachment_add'),
  v.literal('attachment_remove'),
  v.literal('my_done'),
  v.literal('my_done_clear'),
  v.literal('share'),
  v.literal('unshare'),
  v.literal('place'),
)

const taskShareHistoryMetadataValue = v.union(v.string(), v.number(), v.boolean(), v.null())

const listShareHistoryEventType = v.union(v.literal('share'), v.literal('unshare'))

const listShareHistoryMetadataValue = v.union(v.string(), v.number(), v.boolean(), v.null())

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    /** trim + lowercase; indexed for Contact invitee lookup — backfilled on sync/write */
    emailNormalized: v.optional(v.string()),
    isActive: v.boolean(),
    isBlocked: v.boolean(),
    isEmailValid: v.boolean(),
    isAgreeingToTermsOfService: v.boolean(),
    subscriptionEndAt: v.optional(v.number()),
    pictureUrl: v.optional(v.string()),
    expoNotificationTokens: v.optional(v.array(v.string())),
    catchUpExcludedTeamIds: v.optional(v.array(v.string())),
    /** Web colour theme; unset reads as light. Accounts from before the light theme were migrated to dark. */
    appearance: v.optional(v.union(v.literal('light'), v.literal('dark'))),
    /** Default `push` when unset — see apps/back/GLOSSARY.md § shareUpdateChannel */
    shareUpdateChannel: v.optional(shareUpdateChannel),
    /** When each Review kind comes into season; missing kinds read as defaults (ADR-0032). */
    reviewTimes: v.optional(savedReviewTimesValidator),
    /** Set when account deletion starts (ADR-0015); the row is deleted when it finishes. */
    deletionRequestedAt: v.optional(v.number()),
  })
    .index('by_clerkId', ['clerkId'])
    .index('by_email', ['email'])
    .index('by_emailNormalized', ['emailNormalized']),

  /** Per-inviter sliding window for Contact invite/resend abuse cap. */
  contactInviteRateLimits: defineTable({
    inviterUserId: v.string(),
    windowStartMs: v.number(),
    inviteCount: v.number(),
  }).index('by_inviterUserId', ['inviterUserId']),

  /** Per-user fixed window capping upload URLs, so one account cannot fill storage. */
  uploadRateLimits: defineTable({ userId: v.string(), windowStartMs: v.number(), uploadCount: v.number() }).index(
    'by_userId',
    ['userId'],
  ),

  orgs: defineTable({
    name: v.string(),
    pictureUrl: v.optional(v.string()),
    ownerIds: v.array(v.string()),
    isActive: v.boolean(),
  }),

  teams: defineTable({
    name: v.string(),
    pictureUrl: v.optional(v.string()),
    orgId: v.string(),
    memberIds: v.array(v.string()),
    ownerIds: v.array(v.string()),
    isActive: v.boolean(),
    isDeletable: v.boolean(),
    isPublic: v.optional(v.boolean()),
    publicToken: v.optional(v.string()),
    // List kind (ADR-0033). Absent reads as `tasks`; see `listKindOf` in @karine/task-logic/list-kind.
    kind: v.optional(v.union(v.literal('tasks'), v.literal('collection'))),
    // Phone-generated Create id (mobile ADR-0009). A later create with the same id for this org returns this List.
    createId: v.optional(v.string()),
    // List last activity (ADR-0033): stamped by Task write; optional until the one-off backfill has run.
    lastActivityAt: v.optional(v.number()),
  })
    .index('by_orgId', ['orgId'])
    .index('by_publicToken', ['publicToken'])
    .index('by_orgId_and_createId', ['orgId', 'createId'])
    .index('by_orgId_and_lastActivityAt', ['orgId', 'lastActivityAt']),

  /** One-off migration checkpoints (e.g. teamMemberLinks backfill). */
  migrationFlags: defineTable({
    key: v.string(),
    done: v.boolean(),
  }).index('by_key', ['key']),

  /** Denormalized (userId, teamId) rows for indexed team membership reads. */
  teamMemberLinks: defineTable({
    userId: v.string(),
    teamId: v.string(),
  })
    .index('by_userId', ['userId'])
    .index('by_teamId', ['teamId']),

  tags: defineTable({
    title: v.string(),
    color: v.string(),
    status: v.string(),
    ownerId: v.string(),
    teamId: v.string(),
    // Phone-generated Create id (mobile ADR-0009). A later create with the same id for this owner returns this Tag.
    createId: v.optional(v.string()),
  })
    .index('by_teamId', ['teamId'])
    .index('by_ownerId', ['ownerId'])
    .index('by_teamId_status', ['teamId', 'status'])
    .index('by_ownerId_and_createId', ['ownerId', 'createId']),

  tasks: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    status: v.string(),
    priority: v.string(),
    ownerId: v.string(),
    teamId: v.string(),
    // Phone-generated Create id (mobile ADR-0007). A later create with the same id for this owner returns this Task.
    createId: v.optional(v.string()),
    parentId: v.optional(v.string()),
    tagIds: v.optional(v.array(v.string())),
    dueTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    originalOccurrenceDueTime: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    updatedAt: v.optional(v.number()),
    // LEFTOVER — WIDENED (ADR-0016): unset by migrations/leftoverFieldCutover; writers no longer stamp it.
    // NARROW STEP: delete this line after the cutover migration completes on prod.
    isTemplate: v.optional(v.boolean()),
    imageStorageId: v.optional(v.id('_storage')),
    googleEvent: v.optional(
      v.object({
        eventId: v.string(),
        calendarId: v.string(),
        calendarName: v.optional(v.string()),
        syncAt: v.optional(v.number()),
        originalDueDate: v.optional(v.number()),
        originalRecurrency: v.optional(v.array(v.string())),
        originalSummary: v.optional(v.string()),
        isTheOriginalTask: v.optional(v.boolean()),
        recurringEventId: v.optional(v.string()),
        originalStartTimeUnix: v.optional(v.number()),
        seriesId: v.optional(v.string()),
        instanceStartTimeUnix: v.optional(v.number()),
        sourceEventId: v.optional(v.string()),
        googleAccountId: v.optional(v.string()),
        googleCalendarId: v.optional(v.string()),
      }),
    ),
    recurrence: v.optional(
      v.object({
        rrule: v.string(),
        exceptionOccurrences: v.optional(v.array(v.number())),
        // LEFTOVER — WIDENED (ADR-0016): promoted to exceptionOccurrences by migrations/leftoverFieldCutover;
        // writers convert-on-write. NARROW STEP: delete after the cutover migration completes on prod.
        exceptionDates: v.optional(v.array(v.number())),
        timezone: v.string(),
        endAt: v.optional(v.number()),
        isActive: v.boolean(),
        previousTaskId: v.optional(v.string()),
        rootTaskId: v.optional(v.string()),
        // LEFTOVER — WIDENED (ADR-0016): stripped by migrations/leftoverFieldCutover (supersedes
        // recurrenceGlossaryCutover). NARROW STEP: delete after the cutover migration completes on prod.
        skipBefore: v.optional(v.number()),
      }),
    ),
    tracking: v.optional(
      v.object({
        trackingIntervals: v.array(
          v.object({
            startAt: v.number(),
            endAt: v.optional(v.number()),
          }),
        ),
      }),
    ),
    // LEFTOVER — WIDENED (ADR-0016): converted to `tracking` and unset by migrations/leftoverFieldCutover;
    // writers no longer stamp it. NARROW STEP: delete this whole nest after the cutover migration completes on prod.
    habit: v.optional(
      v.object({
        trackingStartAt: v.optional(v.number()),
        trackingIntervals: v.optional(
          v.array(
            v.object({
              startAt: v.number(),
              endAt: v.optional(v.number()),
            }),
          ),
        ),
        // Deprecated: stripped by migrations/recurrenceGlossaryCutover — remove after kickoff.
        isEnabled: v.optional(v.boolean()),
        endedAt: v.optional(v.number()),
      }),
    ),
    isPublic: v.optional(v.boolean()),
    publicToken: v.optional(v.string()),
  })
    .index('by_teamId', ['teamId'])
    .index('by_ownerId', ['ownerId'])
    .index('by_ownerId_and_createId', ['ownerId', 'createId'])
    .index('by_teamId_status', ['teamId', 'status'])
    .index('by_ownerId_status', ['ownerId', 'status'])
    // Planning lists with no status: Tasks due in a range, and the rows that can head a Karine-active Series.
    .index('by_teamId_and_dueTime', ['teamId', 'dueTime'])
    .index('by_teamId_and_recurrence_isActive', ['teamId', 'recurrence.isActive'])
    // An owner's Tasks on no List (`teamId: ''`), which `listForBackend` adds to the Lists' Tasks.
    .index('by_ownerId_and_teamId', ['ownerId', 'teamId'])
    .index('by_parentId', ['parentId'])
    .index('by_recurrence_rootTaskId', ['recurrence.rootTaskId'])
    .index('by_recurrence_rootTaskId_and_status', ['recurrence.rootTaskId', 'status'])
    .index('by_googleEvent_eventId', ['googleEvent.eventId'])
    .index('by_googleEvent_seriesId', ['googleEvent.seriesId', 'googleEvent.instanceStartTimeUnix'])
    .index('by_imageStorageId', ['imageStorageId'])
    // Uniqueness enforced in mutations (Phase 6 public link toggle).
    .index('by_publicToken', ['publicToken']),

  /** One-way inviter → invitee Contact; pending keyed by inviter + normalized email. */
  contacts: defineTable({
    inviterUserId: v.string(),
    inviteeEmail: v.string(),
    inviteeEmailNormalized: v.string(),
    inviteeUserId: v.optional(v.string()),
    status: contactStatus,
    inviteTokenHash: v.string(),
    refusedAt: v.optional(v.number()),
    cooldownEndsAt: v.optional(v.number()),
    createdAt: v.number(),
    acceptedAt: v.optional(v.number()),
  })
    .index('by_inviterUserId_inviteeEmailNormalized', ['inviterUserId', 'inviteeEmailNormalized'])
    .index('by_inviteeEmailNormalized', ['inviteeEmailNormalized'])
    .index('by_inviteeUserId', ['inviteeUserId'])
    .index('by_inviteTokenHash', ['inviteTokenHash']),

  /** Recipient-only Task share rows; null teamId = Shared Inbox (unplaced). */
  taskMemberships: defineTable({
    taskId: v.id('tasks'),
    userId: v.string(),
    teamId: v.union(v.string(), v.null()),
    grantedByUserId: v.string(),
    grantedAt: v.number(),
    myDoneAt: v.optional(v.number()),
    source: v.optional(taskMembershipSource),
  })
    .index('by_taskId', ['taskId'])
    .index('by_userId', ['userId'])
    .index('by_userId_teamId', ['userId', 'teamId'])
    // Uniqueness enforced in mutations (Phase 3 share upsert).
    .index('by_taskId_userId', ['taskId', 'userId']),

  /** Provenance for Contact List share — one row per team+user when share added membership. */
  listShareGrants: defineTable({
    teamId: v.id('teams'),
    userId: v.string(),
    grantedByUserId: v.string(),
    grantedAt: v.number(),
  })
    .index('by_teamId', ['teamId'])
    .index('by_teamId_userId', ['teamId', 'userId'])
    .index('by_userId', ['userId']),

  /** Append-only owner-visible List share history. */
  listShareHistory: defineTable({
    teamId: v.id('teams'),
    actorUserId: v.string(),
    createdAt: v.number(),
    eventType: listShareHistoryEventType,
    metadata: v.optional(v.record(v.string(), listShareHistoryMetadataValue)),
  })
    .index('by_teamId', ['teamId'])
    .index('by_teamId_createdAt', ['teamId', 'createdAt']),

  /** Append-only owner-visible share/delegation history (not on Task doc). */
  taskShareHistory: defineTable({
    taskId: v.id('tasks'),
    actorUserId: v.string(),
    createdAt: v.number(),
    eventType: taskShareHistoryEventType,
    metadata: v.optional(v.record(v.string(), taskShareHistoryMetadataValue)),
  })
    .index('by_taskId', ['taskId'])
    .index('by_taskId_createdAt', ['taskId', 'createdAt']),

  /** Last complete/uncomplete notify each actor sent for a task, so toggling cannot flood list members. */
  listMemberCompleteNotifyCooldowns: defineTable({
    actorUserId: v.string(),
    taskId: v.string(),
    lastSentAt: v.number(),
  })
    .index('by_actorUserId_taskId', ['actorUserId', 'taskId'])
    .index('by_actorUserId_lastSentAt', ['actorUserId', 'lastSentAt']),

  /** Debounced owner notify aggregation per task (non-owner delegate events). */
  taskShareNotifyDebounces: defineTable({
    ownerUserId: v.string(),
    taskId: v.id('tasks'),
    flushAt: v.number(),
    fieldEditCount: v.number(),
    attachmentAddCount: v.number(),
    attachmentRemoveCount: v.number(),
    myDoneCount: v.number(),
    myDoneClearCount: v.number(),
    placeCount: v.number(),
  }).index('by_ownerUserId_taskId', ['ownerUserId', 'taskId']),

  dashboards: defineTable({
    name: v.string(),
    userId: v.string(),
    orgId: v.string(),
    teamIds: v.array(v.string()),
    isActive: v.boolean(),
  })
    .index('by_userId', ['userId'])
    .index('by_orgId', ['orgId']),

  googleAccounts: defineTable({
    userId: v.string(),
    accountEmail: v.string(),
    refresh_token: v.string(),
    scope: v.string(),
    isLegacyOnly: v.boolean(),
    legacyReminderLastSentAt: v.optional(v.number()),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_accountEmail', ['userId', 'accountEmail'])
    .index('by_accountEmail', ['accountEmail']),

  googleCalendars: defineTable({
    googleAccountId: v.string(),
    userId: v.string(),
    calendarName: v.string(),
    calendarId: v.string(),
    targetTeamId: v.optional(v.string()),
    syncToken: v.optional(v.string()),
    webhookResourceId: v.optional(v.string()),
    webhookChannelId: v.optional(v.string()),
    webhookExpiration: v.optional(v.string()),
    isWebhookSupported: v.optional(v.boolean()),
    isSyncActive: v.optional(v.boolean()),
  })
    .index('by_userId', ['userId'])
    .index('by_googleAccountId', ['googleAccountId'])
    .index('by_calendarId', ['calendarId'])
    .index('by_webhookResourceId', ['webhookResourceId']),

  catchUpAttentionStates: defineTable({
    userId: v.string(),
    attentionTargetKind: v.union(v.literal('task'), v.literal('series')),
    attentionTargetId: v.string(),
    reason: v.union(v.literal('do'), v.literal('delay'), v.literal('keep')),
    /** Review kind that wrote the row; absent on rows written before Review (Start the day). */
    reviewKind: v.optional(v.union(v.literal('startTheDay'), v.literal('closeOut'), v.literal('weeklyReview'))),
    expiresAt: v.number(),
    purgeAfter: v.number(),
  })
    .index('by_user_target', ['userId', 'attentionTargetKind', 'attentionTargetId'])
    .index('by_userId', ['userId'])
    .index('by_purgeAfter', ['purgeAfter']),

  /** Review completion: one row per user and Review kind, the last finish or dismiss wins. */
  reviewCompletions: defineTable({
    userId: v.id('users'),
    kind: reviewKindValidator,
    outcome: reviewCompletionOutcomeValidator,
    completedAt: v.number(),
  }).index('by_userId_and_kind', ['userId', 'kind']),

  apiKeys: defineTable({
    userId: v.string(),
    keyHash: v.string(),
    keyPrefix: v.string(),
    name: v.string(),
    teamIds: v.array(v.string()),
    isActive: v.boolean(),
  })
    .index('by_keyHash', ['keyHash'])
    .index('by_userId', ['userId']),

  /** Tracks who uploaded a task image so storageIds cannot be copied across users. */
  taskImageUploads: defineTable({
    userId: v.string(),
    storageId: v.id('_storage'),
    contentType: v.optional(v.string()),
    fileName: v.optional(v.string()),
    sizeBytes: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_storageId', ['storageId'])
    .index('by_userId', ['userId']),

  taskAttachments: defineTable({
    taskId: v.id('tasks'),
    storageId: v.id('_storage'),
    kind: v.union(v.literal('image'), v.literal('file')),
    contentType: v.string(),
    fileName: v.string(),
    sizeBytes: v.number(),
    sortOrder: v.number(),
    createdAt: v.number(),
  })
    .index('by_taskId', ['taskId'])
    .index('by_storageId', ['storageId'])
    .index('by_taskId_and_sortOrder', ['taskId', 'sortOrder']),

  reminders: defineTable({
    owner: reminderOwnerValidator,
    userId: v.id('users'),
    hour: v.number(),
    minute: v.number(),
    days: reminderDaysValidator,
    timezone: v.string(),
    // A Task Reminder's first ring. Absent on Habit Reminders and on Task Reminders made before one-shots.
    firstAt: v.optional(v.number()),
    // Absent reads as true: Task Reminders made before one-shots were all Until done.
    untilDone: v.optional(v.boolean()),
    // Absent once a one-shot Task Reminder has rung.
    nextFireAt: v.optional(v.number()),
  })
    .index('by_owner_taskId', ['owner.taskId'])
    .index('by_owner_habitId', ['owner.habitId'])
    .index('by_nextFireAt', ['nextFireAt'])
    .index('by_userId', ['userId'])
    .index('by_userId_nextFireAt', ['userId', 'nextFireAt']),

  habits: defineTable({
    ownerId: v.id('users'),
    orgId: v.id('orgs'),
    title: v.string(),
    // Canonical `FREQ=…;INTERVAL=n`; selects the calendar period, never Recurrence.
    rrule: v.string(),
    target: v.number(),
    timezone: v.string(),
    phase: habitPhaseValidator,
  }).index('by_ownerId_and_orgId', ['ownerId', 'orgId']),

  habitChecks: defineTable({
    habitId: v.id('habits'),
    at: v.number(),
    source: habitCheckSourceValidator,
    reversedAt: v.optional(v.number()),
  })
    .index('by_habitId_and_at', ['habitId', 'at'])
    .index('by_source_taskId_and_at', ['source.taskId', 'at'])
    .index('by_source_taskId_and_source_completeId_and_reversedAt', [
      'source.taskId',
      'source.completeId',
      'reversedAt',
    ]),

  /** One row per Task and Habit pair. On a Series, `taskId` is the Series identity, never the head. */
  habitLinks: defineTable({
    ownerId: v.id('users'),
    habitId: v.id('habits'),
    taskId: v.id('tasks'),
    counting: v.boolean(),
  })
    .index('by_taskId_and_habitId', ['taskId', 'habitId'])
    .index('by_habitId', ['habitId']),

  /** Emails left on the karine.invalid early access form, one row per email. */
  earlyAccessSignups: defineTable({
    email: v.string(),
    placement: v.optional(v.string()),
    pageUrl: v.optional(v.string()),
  }).index('by_email', ['email']),

  /**
   * One row per write on the User's things in an Org (Convex GLOSSARY § Activity), with its own `effects`, undone
   * through the Undo plan. Click writes on one thing in a row by the same actor share a row.
   */
  activity: defineTable({
    userId: v.id('users'),
    orgId: v.id('orgs'),
    actor: activityActorValidator,
    effects: v.array(receiptEffectValidator),
    undoneAt: v.optional(v.number()),
    /** What its Undo couldn't put back, named for "Undone, except 'X'". */
    undoKept: v.optional(v.array(v.string())),
    /** When its last write landed. */
    at: v.number(),
  })
    .index('by_userId_and_orgId_and_at', ['userId', 'orgId', 'at'])
    .index('by_userId_and_at', ['userId', 'at']),

  /** The name an MCP client gave on `initialize`, per User and OAuth client, so its writes show by name. */
  mcpAgents: defineTable({
    userId: v.id('users'),
    clientId: v.string(),
    name: v.string(),
  }).index('by_userId_and_clientId', ['userId', 'clientId']),

  /** One row per Series root peeled by migrations/seriesToHabit (ADR-0025); keeps the batch idempotent. */
  seriesPeels: defineTable({
    rootTaskId: v.string(),
    headTaskId: v.id('tasks'),
    habitId: v.id('habits'),
    seriesPhase: v.union(v.literal('active'), v.literal('paused')),
  }).index('by_rootTaskId', ['rootTaskId']),
})
