/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accountDeletion from "../accountDeletion.js";
import type * as activity from "../activity.js";
import type * as activityRetention from "../activityRetention.js";
import type * as apiKeys from "../apiKeys.js";
import type * as attachmentStorage from "../attachmentStorage.js";
import type * as catchUp from "../catchUp.js";
import type * as contactInviteEmail from "../contactInviteEmail.js";
import type * as contacts from "../contacts.js";
import type * as crons from "../crons.js";
import type * as dashboards from "../dashboards.js";
import type * as earlyAccess from "../earlyAccess.js";
import type * as googleAccounts from "../googleAccounts.js";
import type * as googleCalendars from "../googleCalendars.js";
import type * as habitLedger from "../habitLedger.js";
import type * as habitLinks from "../habitLinks.js";
import type * as habits from "../habits.js";
import type * as http from "../http.js";
import type * as lib_accountDeletion from "../lib/accountDeletion.js";
import type * as lib_accountDeletionExternal from "../lib/accountDeletionExternal.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_activityValidators from "../lib/activityValidators.js";
import type * as lib_asOf from "../lib/asOf.js";
import type * as lib_attachmentStorageRelease from "../lib/attachmentStorageRelease.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_catchUp from "../lib/catchUp.js";
import type * as lib_clerkWebhook from "../lib/clerkWebhook.js";
import type * as lib_contactAssert from "../lib/contactAssert.js";
import type * as lib_contactInviteRateLimit from "../lib/contactInviteRateLimit.js";
import type * as lib_contactSync from "../lib/contactSync.js";
import type * as lib_contactTokens from "../lib/contactTokens.js";
import type * as lib_contactWrite from "../lib/contactWrite.js";
import type * as lib_earlyAccess from "../lib/earlyAccess.js";
import type * as lib_escapeHtml from "../lib/escapeHtml.js";
import type * as lib_getDocById from "../lib/getDocById.js";
import type * as lib_googleEventIdentity from "../lib/googleEventIdentity.js";
import type * as lib_googleTaskSync from "../lib/googleTaskSync.js";
import type * as lib_habitCounting from "../lib/habitCounting.js";
import type * as lib_habitLedger from "../lib/habitLedger.js";
import type * as lib_habitLinks from "../lib/habitLinks.js";
import type * as lib_habitValidators from "../lib/habitValidators.js";
import type * as lib_listActivity from "../lib/listActivity.js";
import type * as lib_listMemberCompleteNotify from "../lib/listMemberCompleteNotify.js";
import type * as lib_listPublicLink from "../lib/listPublicLink.js";
import type * as lib_listShareAuthz from "../lib/listShareAuthz.js";
import type * as lib_listShareHistory from "../lib/listShareHistory.js";
import type * as lib_listSharing from "../lib/listSharing.js";
import type * as lib_mcpClerkToken from "../lib/mcpClerkToken.js";
import type * as lib_mcpHttp from "../lib/mcpHttp.js";
import type * as lib_missedHabitTargets from "../lib/missedHabitTargets.js";
import type * as lib_notificationActionToken from "../lib/notificationActionToken.js";
import type * as lib_orgVisibleTaskLoad from "../lib/orgVisibleTaskLoad.js";
import type * as lib_planningList from "../lib/planningList.js";
import type * as lib_productAnalytics from "../lib/productAnalytics.js";
import type * as lib_pushDelivery from "../lib/pushDelivery.js";
import type * as lib_receiptValidators from "../lib/receiptValidators.js";
import type * as lib_receiptWrites from "../lib/receiptWrites.js";
import type * as lib_recurrence from "../lib/recurrence.js";
import type * as lib_reminderNotify from "../lib/reminderNotify.js";
import type * as lib_reminderValidators from "../lib/reminderValidators.js";
import type * as lib_reminders from "../lib/reminders.js";
import type * as lib_reviewCardRefusal from "../lib/reviewCardRefusal.js";
import type * as lib_reviewCardSummary from "../lib/reviewCardSummary.js";
import type * as lib_reviewCompletion from "../lib/reviewCompletion.js";
import type * as lib_reviewValidators from "../lib/reviewValidators.js";
import type * as lib_sameShape from "../lib/sameShape.js";
import type * as lib_series from "../lib/series.js";
import type * as lib_seriesHead from "../lib/seriesHead.js";
import type * as lib_seriesMutation from "../lib/seriesMutation.js";
import type * as lib_seriesSlotMaps from "../lib/seriesSlotMaps.js";
import type * as lib_seriesTasks from "../lib/seriesTasks.js";
import type * as lib_slotTimeline from "../lib/slotTimeline.js";
import type * as lib_staleListDecision from "../lib/staleListDecision.js";
import type * as lib_tagNlp from "../lib/tagNlp.js";
import type * as lib_tagWrite from "../lib/tagWrite.js";
import type * as lib_taskAttachmentStorage from "../lib/taskAttachmentStorage.js";
import type * as lib_taskAttachmentWrite from "../lib/taskAttachmentWrite.js";
import type * as lib_taskAttachments from "../lib/taskAttachments.js";
import type * as lib_taskDoc from "../lib/taskDoc.js";
import type * as lib_taskDueNotificationPayload from "../lib/taskDueNotificationPayload.js";
import type * as lib_taskImageAccess from "../lib/taskImageAccess.js";
import type * as lib_taskPublicLink from "../lib/taskPublicLink.js";
import type * as lib_taskShare from "../lib/taskShare.js";
import type * as lib_taskShareAuthz from "../lib/taskShareAuthz.js";
import type * as lib_taskShareNotify from "../lib/taskShareNotify.js";
import type * as lib_taskToolArgs from "../lib/taskToolArgs.js";
import type * as lib_taskToolCatalog from "../lib/taskToolCatalog.js";
import type * as lib_taskToolExecutor from "../lib/taskToolExecutor.js";
import type * as lib_taskUnarchive from "../lib/taskUnarchive.js";
import type * as lib_taskWrite from "../lib/taskWrite.js";
import type * as lib_taskWriteValidators from "../lib/taskWriteValidators.js";
import type * as lib_teamMemberLinks from "../lib/teamMemberLinks.js";
import type * as lib_teamWrite from "../lib/teamWrite.js";
import type * as lib_toolScope from "../lib/toolScope.js";
import type * as lib_uploadRateLimit from "../lib/uploadRateLimit.js";
import type * as lib_userEmail from "../lib/userEmail.js";
import type * as lib_virtualOccurrences from "../lib/virtualOccurrences.js";
import type * as lib_weeklyReview from "../lib/weeklyReview.js";
import type * as listMemberCompleteNotify from "../listMemberCompleteNotify.js";
import type * as listMemberCompleteNotifyEmail from "../listMemberCompleteNotifyEmail.js";
import type * as listPublicLink from "../listPublicLink.js";
import type * as listSharing from "../listSharing.js";
import type * as mcpHandler from "../mcpHandler.js";
import type * as migrations_backfillListLastActivity from "../migrations/backfillListLastActivity.js";
import type * as migrations_backfillTaskAttachments from "../migrations/backfillTaskAttachments.js";
import type * as migrations_backfillTaskImageUploads from "../migrations/backfillTaskImageUploads.js";
import type * as migrations_backfillTasksUpdatedAt from "../migrations/backfillTasksUpdatedAt.js";
import type * as migrations_darkAppearanceForExistingUsers from "../migrations/darkAppearanceForExistingUsers.js";
import type * as migrations_idRewrite from "../migrations/idRewrite.js";
import type * as migrations_leftoverFieldCutover from "../migrations/leftoverFieldCutover.js";
import type * as migrations_recurrenceGlossaryCutover from "../migrations/recurrenceGlossaryCutover.js";
import type * as migrations_removeMongoId from "../migrations/removeMongoId.js";
import type * as migrations_seriesToHabit from "../migrations/seriesToHabit.js";
import type * as migrations_sweepOrphanedAttachmentStorage from "../migrations/sweepOrphanedAttachmentStorage.js";
import type * as migrations_trackingIntervalsCutover from "../migrations/trackingIntervalsCutover.js";
import type * as notifications from "../notifications.js";
import type * as orgs from "../orgs.js";
import type * as posthog from "../posthog.js";
import type * as reminderNotify from "../reminderNotify.js";
import type * as reminders from "../reminders.js";
import type * as review from "../review.js";
import type * as seed from "../seed.js";
import type * as tags from "../tags.js";
import type * as taskPublicLink from "../taskPublicLink.js";
import type * as taskReminderEmail from "../taskReminderEmail.js";
import type * as taskShareNotify from "../taskShareNotify.js";
import type * as taskShareNotifyEmail from "../taskShareNotifyEmail.js";
import type * as taskSharing from "../taskSharing.js";
import type * as tasks from "../tasks.js";
import type * as teamMemberLinksBackfill from "../teamMemberLinksBackfill.js";
import type * as teams from "../teams.js";
import type * as undo from "../undo.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accountDeletion: typeof accountDeletion;
  activity: typeof activity;
  activityRetention: typeof activityRetention;
  apiKeys: typeof apiKeys;
  attachmentStorage: typeof attachmentStorage;
  catchUp: typeof catchUp;
  contactInviteEmail: typeof contactInviteEmail;
  contacts: typeof contacts;
  crons: typeof crons;
  dashboards: typeof dashboards;
  earlyAccess: typeof earlyAccess;
  googleAccounts: typeof googleAccounts;
  googleCalendars: typeof googleCalendars;
  habitLedger: typeof habitLedger;
  habitLinks: typeof habitLinks;
  habits: typeof habits;
  http: typeof http;
  "lib/accountDeletion": typeof lib_accountDeletion;
  "lib/accountDeletionExternal": typeof lib_accountDeletionExternal;
  "lib/activity": typeof lib_activity;
  "lib/activityValidators": typeof lib_activityValidators;
  "lib/asOf": typeof lib_asOf;
  "lib/attachmentStorageRelease": typeof lib_attachmentStorageRelease;
  "lib/auth": typeof lib_auth;
  "lib/catchUp": typeof lib_catchUp;
  "lib/clerkWebhook": typeof lib_clerkWebhook;
  "lib/contactAssert": typeof lib_contactAssert;
  "lib/contactInviteRateLimit": typeof lib_contactInviteRateLimit;
  "lib/contactSync": typeof lib_contactSync;
  "lib/contactTokens": typeof lib_contactTokens;
  "lib/contactWrite": typeof lib_contactWrite;
  "lib/earlyAccess": typeof lib_earlyAccess;
  "lib/escapeHtml": typeof lib_escapeHtml;
  "lib/getDocById": typeof lib_getDocById;
  "lib/googleEventIdentity": typeof lib_googleEventIdentity;
  "lib/googleTaskSync": typeof lib_googleTaskSync;
  "lib/habitCounting": typeof lib_habitCounting;
  "lib/habitLedger": typeof lib_habitLedger;
  "lib/habitLinks": typeof lib_habitLinks;
  "lib/habitValidators": typeof lib_habitValidators;
  "lib/listActivity": typeof lib_listActivity;
  "lib/listMemberCompleteNotify": typeof lib_listMemberCompleteNotify;
  "lib/listPublicLink": typeof lib_listPublicLink;
  "lib/listShareAuthz": typeof lib_listShareAuthz;
  "lib/listShareHistory": typeof lib_listShareHistory;
  "lib/listSharing": typeof lib_listSharing;
  "lib/mcpClerkToken": typeof lib_mcpClerkToken;
  "lib/mcpHttp": typeof lib_mcpHttp;
  "lib/missedHabitTargets": typeof lib_missedHabitTargets;
  "lib/notificationActionToken": typeof lib_notificationActionToken;
  "lib/orgVisibleTaskLoad": typeof lib_orgVisibleTaskLoad;
  "lib/planningList": typeof lib_planningList;
  "lib/productAnalytics": typeof lib_productAnalytics;
  "lib/pushDelivery": typeof lib_pushDelivery;
  "lib/receiptValidators": typeof lib_receiptValidators;
  "lib/receiptWrites": typeof lib_receiptWrites;
  "lib/recurrence": typeof lib_recurrence;
  "lib/reminderNotify": typeof lib_reminderNotify;
  "lib/reminderValidators": typeof lib_reminderValidators;
  "lib/reminders": typeof lib_reminders;
  "lib/reviewCardRefusal": typeof lib_reviewCardRefusal;
  "lib/reviewCardSummary": typeof lib_reviewCardSummary;
  "lib/reviewCompletion": typeof lib_reviewCompletion;
  "lib/reviewValidators": typeof lib_reviewValidators;
  "lib/sameShape": typeof lib_sameShape;
  "lib/series": typeof lib_series;
  "lib/seriesHead": typeof lib_seriesHead;
  "lib/seriesMutation": typeof lib_seriesMutation;
  "lib/seriesSlotMaps": typeof lib_seriesSlotMaps;
  "lib/seriesTasks": typeof lib_seriesTasks;
  "lib/slotTimeline": typeof lib_slotTimeline;
  "lib/staleListDecision": typeof lib_staleListDecision;
  "lib/tagNlp": typeof lib_tagNlp;
  "lib/tagWrite": typeof lib_tagWrite;
  "lib/taskAttachmentStorage": typeof lib_taskAttachmentStorage;
  "lib/taskAttachmentWrite": typeof lib_taskAttachmentWrite;
  "lib/taskAttachments": typeof lib_taskAttachments;
  "lib/taskDoc": typeof lib_taskDoc;
  "lib/taskDueNotificationPayload": typeof lib_taskDueNotificationPayload;
  "lib/taskImageAccess": typeof lib_taskImageAccess;
  "lib/taskPublicLink": typeof lib_taskPublicLink;
  "lib/taskShare": typeof lib_taskShare;
  "lib/taskShareAuthz": typeof lib_taskShareAuthz;
  "lib/taskShareNotify": typeof lib_taskShareNotify;
  "lib/taskToolArgs": typeof lib_taskToolArgs;
  "lib/taskToolCatalog": typeof lib_taskToolCatalog;
  "lib/taskToolExecutor": typeof lib_taskToolExecutor;
  "lib/taskUnarchive": typeof lib_taskUnarchive;
  "lib/taskWrite": typeof lib_taskWrite;
  "lib/taskWriteValidators": typeof lib_taskWriteValidators;
  "lib/teamMemberLinks": typeof lib_teamMemberLinks;
  "lib/teamWrite": typeof lib_teamWrite;
  "lib/toolScope": typeof lib_toolScope;
  "lib/uploadRateLimit": typeof lib_uploadRateLimit;
  "lib/userEmail": typeof lib_userEmail;
  "lib/virtualOccurrences": typeof lib_virtualOccurrences;
  "lib/weeklyReview": typeof lib_weeklyReview;
  listMemberCompleteNotify: typeof listMemberCompleteNotify;
  listMemberCompleteNotifyEmail: typeof listMemberCompleteNotifyEmail;
  listPublicLink: typeof listPublicLink;
  listSharing: typeof listSharing;
  mcpHandler: typeof mcpHandler;
  "migrations/backfillListLastActivity": typeof migrations_backfillListLastActivity;
  "migrations/backfillTaskAttachments": typeof migrations_backfillTaskAttachments;
  "migrations/backfillTaskImageUploads": typeof migrations_backfillTaskImageUploads;
  "migrations/backfillTasksUpdatedAt": typeof migrations_backfillTasksUpdatedAt;
  "migrations/darkAppearanceForExistingUsers": typeof migrations_darkAppearanceForExistingUsers;
  "migrations/idRewrite": typeof migrations_idRewrite;
  "migrations/leftoverFieldCutover": typeof migrations_leftoverFieldCutover;
  "migrations/recurrenceGlossaryCutover": typeof migrations_recurrenceGlossaryCutover;
  "migrations/removeMongoId": typeof migrations_removeMongoId;
  "migrations/seriesToHabit": typeof migrations_seriesToHabit;
  "migrations/sweepOrphanedAttachmentStorage": typeof migrations_sweepOrphanedAttachmentStorage;
  "migrations/trackingIntervalsCutover": typeof migrations_trackingIntervalsCutover;
  notifications: typeof notifications;
  orgs: typeof orgs;
  posthog: typeof posthog;
  reminderNotify: typeof reminderNotify;
  reminders: typeof reminders;
  review: typeof review;
  seed: typeof seed;
  tags: typeof tags;
  taskPublicLink: typeof taskPublicLink;
  taskReminderEmail: typeof taskReminderEmail;
  taskShareNotify: typeof taskShareNotify;
  taskShareNotifyEmail: typeof taskShareNotifyEmail;
  taskSharing: typeof taskSharing;
  tasks: typeof tasks;
  teamMemberLinksBackfill: typeof teamMemberLinksBackfill;
  teams: typeof teams;
  undo: typeof undo;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  pushNotifications: import("@convex-dev/expo-push-notifications/_generated/component.js").ComponentApi<"pushNotifications">;
};
