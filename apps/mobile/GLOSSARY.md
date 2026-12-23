# Mobile

Mobile client language and chrome. Shared product terms live in [Backend](../back/GLOSSARY.md). Notification tokens live in [Convex](../convex/GLOSSARY.md). Product analytics contract lives in [Frontend](../front/GLOSSARY.md).

## Language

### Landing

**First screen**:
Mobile opens on its capture-first Tasks home: the Inbox with the **Capture sheet** open (**Inbox-first resume**), for every signed-in user, online or offline. Karine has no Assistant since KRN-1. Locked by the 2026-12-06 amendment to ADR-0005.
_Avoid_: Landing on a chat or any screen other than the Inbox; waiting for the profile when the device copy already knows the Inbox List.

**Inbox-first resume**:
On cold start and every real return from background, the app hard-resets to Inbox with the **Capture sheet** open. Real return means away at least 15 minutes, whether the app was backgrounded or closed. Under 15 minutes the app does not reset. A notification tap, task deep link, **App link**, or auth callback wins for that open; the next plain resume returns to Inbox plus Capture. Until the profile loads, the Inbox List comes from the device copy. After resume the Capture sheet is dismissible; the FAB remains so the user can reopen capture.
_Avoid_: Restoring last task route after resume; treating every brief inactive blip as a resume; discarding an explicit task/auth/App-link intent; locking the session so create cannot be dismissed; removing the FAB because resume already opens create.

**App link**:
An HTTPS open of `https://app.karine.invalid/org/…` that the OS hands to the installed app (iOS Universal Links / Android App Links). Path rewrite lives on `mapAppLinkPath` (web `next-7-days` → mobile `next-seven-days`; nested web task edit paths → canonical Task edit; web home → the Org, which opens on its Tasks home). Association files are Front-owned. Locked by ADR-0013.
_Avoid_: Claiming `karine.invalid` or public `/p` `/l` paths; using `karinearchive://` as the HTTPS association host; opening App links without marking resume intent.

**Tasks tab entry**:
When the user opens Tasks (Settings' back button) without a concrete list route, land on Inbox with that List’s id in the route. Do not auto-open Capture on this tab entry — only Inbox-first resume and explicit FAB/resume paths open capture.
_Avoid_: Restoring last-visited list as the tab default; auto-opening Capture when switching to Tasks from Settings; leaving Tasks on an untitled index shell.

**Org chrome**:
The org shell around Tasks and Settings. There is no visible tab bar: the Tasks drawer (Settings, then Lists) leads to Settings, and Settings' back button returns to Tasks. The tab navigator stays underneath so **Org entry** can jump between org tabs; this chrome mounts the jumper once and renders nothing. **Create panel (shell)** clears only the bottom safe area.
_Avoid_: Bringing back a bottom tab bar; copying the web icon rail; a stack replace between Tasks and Settings; re-exporting the Org entry jumper from here.

**Org entry**:
Single policy behind Inbox-first resume and Tasks tab Inbox redirect — including org tab jumps, the resume gate, and destination hrefs. Two apply surfaces: resume (cold + background, with Capture) and Tasks tab entry (Inbox, no Capture ports). Chrome mounts the jumper once; applies jump through that mount. Adapters pass org, teams, time-away, the device-copy Inbox (until the profile loads), and ports — they do not choose which gate to call. Inbox-team resolution lives in `@karine/task-logic/inbox`; resume-intent mark stays a satellite.
_Avoid_: Opening Capture on Tasks tab entry; stub Capture ports on Tasks tab apply; using a stack replace for a Tasks tab switch when an org tab jump is available; a second Inbox-first gate beside this; exporting destination builders or jumper register/unregister.

**Org entry resume**:
Cold start and real background return through Org entry’s resume apply. Cold-start **Notification ingress** consume (intent + open-Task) lives inside this apply — it calls ingress internally and runs even when resume is not ready so a notification Task open does not wait on teams or Clerk. Intent peek and the 15-minute reset gate sit inside that apply; Notification ingress still classifies the tap. The Inbox-first resume adapter injects `openTask` on cold start only.
_Avoid_: A second cold-start apply on the navigation hook; a second file that only sequences consume→apply; merging the signed-token quick-action handler into resume; peeking last-response here instead of Notification ingress; running cold-start consume on background resume.

### Habits chrome

**Habits chrome**:
Shared confirm, toast, Alert, and after-success policy for Habits Done toast, Habits Undo, and Habit lifecycle. Implementation of the view and named writes lives in `@karine/task-logic`; adapters import the package. The lifecycle intent table lives here with the named writes. The adapter-facing view returns `lifecycleState` and available writes; lifecycle-state fallback (`lifecycleState`, else archived flags, else `active` — never infers `ended` from a boolean) and lifecycle-state → available writes (`active` → Pause, `ended` → Re-enable, `archived` → Restore) are implementation of that view. Overview and detail are adapters of Habits Done and Habit lifecycle. Task edit Restore and Task edit Done go through **Task edit CTA** (Task edit actions is the named-write implementation) — they pass the row and render flags; they do not reassemble confirm→mutate, the fallback, or the CTA matrix.
_Avoid_: Reassembling confirm→mutate on a screen; a sister file for lifecycle intent; a second End / Re-attach / Restore matrix on detail or edit; deriving `lifecycleState ?? archived` on Habits detail; importing the fallback or writes resolvers from an adapter; folding Undo into Habit lifecycle writes; Undo on the Task edit page; a second Restore confirm off this; Recurrence-dirty on Habits Done; Task edit page calling Habits Done beside Task edit CTA.

**Habits overview**:
The primary mobile surface labeled Habits. Domain model is in Backend. Direct Done for the current open slot; retroactive completes live in Series detail. Mobile keeps a visible Done label. Task edit Done: when the opened task is the current open slot, Done is a primary labeled action; on success, leave the Task edit page. **Habits Done toast** applies on the edit surface only. **End** (Pause) is Task edit chrome on a live Series — labeled End, dedicated write, same as Habits detail. Ended / Archived overview rows stay history-only.
_Avoid_: A Habit-tracking toggle or Habit-only mutations; Mark Skipped; silently completing the series’ current slot while editing a different occurrence.

**Habits detail**:
The per-Series mobile surface for scheduled slots, completed Occurrences, Missed Occurrences, and retroactive completes. Calendar-style history; only scheduled slots are tappable. Tapping a scheduled slot offers Done or Undo. Backfill is one slot at a time in v1. History navigation reaches back to Tracking Start for misses. The Slot timeline month window is `localMonthBounds` on `@karine/datetime`.
_Avoid_: Multi-select or range backfill in v1; tappable future dim days for Done in v1.

**Habits Done toast**:
After Done succeeds, only the **Task edit page** shows a short success toast. Overview and detail stay quiet on success. Done still goes through Complete.
_Avoid_: Success toasts on overview/detail rows; a separate Habits-named completion mutation.

**Habits Undo**:
Undo of a completed slot on Habits detail. Quiet success; error Alert copy. Overview has no Undo. History / Undo stay on Habits, not the Task edit page. Not Unarchive; not a Habit lifecycle write.
_Avoid_: Folding Undo into Habit lifecycle or Habits Done toast; a success toast; confirming Undo.

**Habit lifecycle**:
Confirm, toast, Alert title, after-success, and available-write visibility for Pause, Re-enable, and Restore. Chrome labels stay **End** / **Re-attach recurrence** / **Restore**. Restore always confirms (Alert title Habit); Pause and Re-enable never confirm. After Restore: detail replaces Habits overview; edit dismisses the Task edit page. After Pause (End) on edit: dismiss the Task edit page; Habits detail stays. Edit Restore / Pause pending uses the same skip as detail.
_Avoid_: Renaming those buttons to Pause / Re-enable; folding Undo or Unarchive Task into this; confirming Pause or Re-enable; deriving Restore on edit from a second archived-habit flag.

### Capture

**Capture sheet**:
The mobile create surface: a thin pull-up sheet opened from the FAB and Inbox-first resume, hosted inside **Create panel (shell)**. Capture is the only create product model.
_Avoid_: Restoring Unified create chrome as a second create path; dual-mode “ask AI” capture; dropping the FAB because resume opens capture.

**Capture chrome (default)**:
One title field, an expandable `+`, and a separate submit control — no description field, no metadata icon row. Due, priority, tags, and recurrence come from **Capture NLP** on submit or from the **Task edit page**; list stays the session default.
_Avoid_: Restoring the five-icon metadata row on capture; a second description field on capture.

**Capture session**:
In-process policy for one Capture sheet compose: **Meaningful create compose work**, Capture submit (reshape of **Capture create-policy**, staged-attachment upload, then create), **Create sheet draft** (get/set/clear), one open apply (draft + baseline + form-port reset / backfill), dismiss apply (skip-draft, retain vs clear-and-reset), and Capture NLP clock/timezone. Implementation lives in `@karine/task-logic/capture`; mobile `logic/capture/capture-session` is the thin adapter (RN upload fetch default). Compose values are title, teamId, and staged attachments — not Task edit fields. NLP due / recurrence / priority are preview on **Capture create-policy**; the wire is `toCaptureCreateInput` (raw title + timezone, plus view tagIds / viewDueTimeMs). `hasDueDate` is **Task edit persist**, not Capture. Create panel and the form hook are adapters with injected Convex ports. Inbox team id comes from Org entry as an open-apply arg; Capture session turns it into baseline/backfill. Capture submit calls **Attach storage-upload** internally.
_Avoid_: A stateful session class; duplicating the submit-chrome predicate in the composer; uploading Capture picks before create submit; a Capture `hasDueDate` session; Task edit form values as Capture compose; Create panel calling draft storage; Create panel sequencing draft-open then form then apply as separate policy steps; the form hook reassembling reshape → upload → create.

**Capture attach expand (`+`)**:
Tapping `+` expands in-sheet to Camera, Photos, and Files. After each pick the expand stays open so `+` remains available in the same session; hide or a fresh open collapses it. Expand-after-pick, collapse, strip chips, and remove live here. Source buttons come from **Attach-source chrome** on **Attach pick presentation**. Chip labels call **Attach session**’s shared display name via **Attach pick presentation**, not a compose-body adapter. Capture keeps attachments local-only until create submit. Create compose body renders this chrome and injects Attach pick stage; title and submit stay on the body. Image strip thumbs: tap the image (chip body except the X) opens **Image viewer**; remove stays on the X. Non-image chips stay filename text, X-only.
_Avoid_: OS action-sheet-only attach as the primary v1 path; collapsing expand after pick; a compose-body chip-label adapter beside the shared display name; importing Capture session for strip presence; owning the shared display name here; reassembling expand cause in the compose adapter; a second Camera/Photos/Files catalog beside Attach pick presentation; tap-to-remove on a strip image; long-press to open; a dedicated expand control on the thumb.

**Attach-source chrome**:
Camera, Photos, and Files source catalog. Lives on **Attach pick presentation**. Capture attach expand and Task edit attach are adapters; they do not reassemble the three sources.
_Avoid_: Merging into Attach session; moving Capture expand-after-pick or strip here; a second Camera/Photos/Files list on edit.

**Attach session**:
Validate used by `pick` / `view` and Capture submit — caps, allowlist, remaining slots, validation copy, shared display name, effective count, and orphan legacy-image identity (when a Task still has `imageStorageId` not already in the attachments list). Caps and allowlist match Capture submit (max 10, 10 MiB, same image/PDF/text allowlist). Implementation in `@karine/task-logic/attachments`, behind **Attach pick presentation** and Capture submit, not an adapter-facing module. Sister of Attach pick presentation, not a merge. After a valid pick: Capture stages locally (upload on create submit); Task edit persist-on-pick.
_Avoid_: Validation living under Capture; diverging validation or caps; uploading Capture picks before create submit; collapsing persist-on-pick into local staging; a second pick loop on Task edit attach; folding this into Attach pick presentation; adapters importing this; exporting pick-loop / named-commit factories from here.

**Attach pick presentation**:
Shared launch-lock, permission/error presentation, and one `pick` whose host names the commit (stage, persist-on-pick) over Capture and Task edit attach. Lives in `@karine/task-logic/attachments` (`pick` / `view` / source catalog). Sister of **Attach session**. Persist vs stage is the commit, not presentation. Pick-loop is implementation behind `pick`. `view` is remaining slots, orphan identity, and chip labels. **Attach-source chrome** (Camera, Photos, and Files catalog) lives here. Photos and Files do not launch when already at cap; Camera still launches, then reports the cap. Persist-on-pick owns **Attach storage-upload** internally; Capture still stages locally until create submit. Mobile `attachPickPresentation.ts` is a thin I/O adapter (Expo pickers, toast, Alert, RN fetch). Adapters — including Expo pickers — import `pick`, `view`, and port types from the package (or that adapter) — not Attach session, not Attach storage-upload, not session helpers (slots, display name, orphan identity, validate). Launch lock and the persist busy flag live in the React adapter at this seam; Capture attach expand and Task edit attach pass ports only — they do not pass launch-lock state.
_Avoid_: Merging into Attach session; a second permission-copy path per surface; a second effect loop per surface; encoding persist-on-pick as presentation; adapters importing Attach session or Attach storage-upload (including Expo); a second generateUrl → fetch → register dance on Task edit or Capture form; adapters passing launch-lock state into `pick`; a second isLaunching / isUploading state machine per surface; re-exporting session helpers as the adapter-facing interface; inferring commit from port shape (that can upload Capture picks before create).

**Attach storage-upload**:
One generateUrl → fetch → register path in `@karine/task-logic/attachments`, behind persist-on-pick and Capture submit (internal). Not a public module — adapters and tests use presentation `pick` / `view` or Capture submit. Adapters inject fetch and register; they do not assemble the dance. Capture session still owns when (submit, never on pick).
_Avoid_: Twin upload helpers per surface; adapters importing this; uploading Capture picks before create submit; folding this into Attach pick presentation; a peer test surface beside pick / Capture submit.

**Capture sheet dismiss**:
Closing the Capture sheet uses backdrop tap and platform back only — no swipe-to-close. Create sheet draft / Meaningful create compose work still apply (staged attachments count as meaningful work).
_Avoid_: Swipe-to-dismiss on the Capture sheet; an X-only dismiss path as the primary rule.

**Capture submit**:
A circular send control, separate from `+`. Visible/enabled when Meaningful create compose work is true; otherwise a spacer reserves the slot. Attachment-only create is allowed at the chrome layer; empty cleaned title after Capture NLP persists as Untitled. Staged attach caps: max 10 per Task, 10 MiB per file; allowlist matches Attach session; reject others with toast.
_Avoid_: A text Add/Create label as the primary submit; always-visible greyed send as the v1 rule; blank stored titles when create succeeds after strip.

**Fluid task creation**:
Opening capture and finishing a new Task with minimal friction — latency and step count on create first.
_Avoid_: Using “fluid” to mean animation polish alone.

**Meaningful create compose work**:
Signals that a create session is worth retaining as a Create sheet draft. On Capture: trimmed title is non-empty; or at least one staged attachment; or Capture NLP would parse structured fields from the title.

**Create sheet draft**:
If the user dismisses create without successfully creating and there is Meaningful create compose work, the in-progress compose is retained while the app process is alive. Dismiss without meaningful work clears the draft. At most one global draft. The next open silently pre-fills from a draft that still exists. Drafts do not survive process death. An explicit Start over control is out of scope unless product revisits it.
_Avoid_: Implying drafts sync across devices or persist to server.

### Offline

**Device copy**:
The org-shell sync of Tasks, Lists, and Tags on this phone for that User and org while the session is up — every Task the User can access (active, completed, archived), every List (including Inbox and archived Lists), and every active Tag they may attach. Series heads and Materialized occurrences are on the copy; Virtual occurrences are not stored as rows, and each list read computes them on the phone from the Series heads, so Today and Next 7 days read offline. Shared Inbox stays off this sync. No expiry. A phone that has never loaded has no Device copy. The team list reads this copy, including a Create id stored before the server accepts it. Org-shell sync and a live list load both commit into the copy. Locked by ADR-0015.
_Avoid_: Cache; local mirror; offline database as the product name; treating Create sheet draft as part of the Device copy; treating a live Convex query as the list's source of truth; waiting for a list screen to open before the copy is current.

**Last org**:
The org this phone last opened for that User. With no network, cold start opens it from the Device copy, on Inbox with the Capture sheet, without a fresh session. A phone that has never stored a last User stays on the sign-in screen. A phone that has never loaded the copy still opens Inbox with Capture and says Tasks have not loaded. Sign Out, or Sign In on Settings once the session has ended, ends this open and shows the sign-in screen until a User opens an org again. The Device copy and Pending writes stay for that sign-in.
_Avoid_: Choosing the org from the first team on the profile; treating a fresh token as what allows open; deleting Pending writes on Sign Out; a session end with no way to reach the sign-in screen.

**Create id**:
Phone-generated identity of a Task, List, or Tag until the server accepts that create. The row becomes the server id when the create is accepted. A screen that still holds the Create id after that writes to and opens the server id, for 30 days after accept. Convex create stores that id for a Task, List, and Tag. If this user already has a Task / List for it, create returns that record and does not rewrite its fields. A Tag create also returns an existing Tag the user may use when the title matches.
_Avoid_: Client id; local id; optimistic id; temporary id; letting the phone choose the Convex document id.

**Pending write**:
Each task-loop write from the user action until the server accepts or refuses it, including a write still on the phone and one already sent with no answer. The unaccepted create is one. A field edit is another, on that same outbox. Complete, Archive, Unarchive Task, hard delete, List/Tag create edit and delete, Habits Done / Undo / End / Re-enable / Restore, and Catch Up Today / Delay / Done / Archive are also Pending writes on that outbox (Device-copy patch + vacuum apply). Filters and attachment bytes stay online. An edit or named status write aimed at a Create id stays pending until that create is accepted; a refused create leaves the follower unsent. After accept it is the record. While the session is live and the app is awake, the Pending-write vacuum drains pending writes in order through the existing Convex mutations: upload staged attachments, send the Create id, and remap the row to the server id when Convex accepts. A follower aimed at that Create id then aims at the server record. A Tag create that title-matches an existing Tag drops color / archive / delete followers aimed at the create. On one already-accepted target, a later Pending delete drops earlier unsent edits, and a later edit drops an earlier unsent delete (device-clock `createdAt`). Offline holds the drain. A hard delete before accept drops the Create id and every write aimed at it. A refused write is not sent again. A missing session waits.
_Avoid_: Queued mutation; outbox entry; optimistic update; unsynced change; a flush the Capture sheet awaits.

**Refused write**:
A Pending write after the server refuses it. It stays on the row with a didn't-save mark. The app-wide Alert says so once, when it is refused, except for a Review decision an open Review screen shows under its card.
_Avoid_: Failed sync; rejected mutation; conflict as the name for a refused write.

**Write intent**:
One user action handed to the Device copy as a value: capture, edit, complete, archive, delete, a List or Tag write, a Habit or Catch Up action. `@karine/device-copy` takes it through one `write(intent)`. It paints the row and enqueues the Pending write. Hooks never call Convex for a task-loop write. Locked by ADR-0018.
_Avoid_: Mutation; command; action as the name for the value a hook hands over.

**Create trimmed-empty dismiss**:
When the client clears compose after a dismiss with no meaningful work, List and every other reset field use the same merged defaults as opening create fresh from that entry point.
_Avoid_: A different app-wide baseline for empty dismiss vs fresh open.

**Create sheet presentation**:
Opening capture uses minimal or no open animation so the sheet and software keyboard feel like one gesture.
_Avoid_: Promising frame-perfect keyboard sync with the OS.

**Create sheet focus**:
Whenever capture opens — including when a Create sheet draft silently pre-fills — the title field receives focus and the software keyboard is part of the same open gesture.

**Capture Latency Telemetry**:
Client-side, non-authoritative performance telemetry for Fluid task creation. Canonical metric: create tap → title focus. Tag only a coarse entry-point enum. No route names or task content. One summary event per create open after title focus is confirmed. Headline metric filters to fresh opens (had draft false). North star: sub-100ms typing readiness; production targets for fresh opens on real devices: p50 under 100ms, stretch p95 under 150ms, failure p95 over 250ms. Exclude development builds and simulators from product claims.
_Avoid_: Treating full keyboard visibility as the canonical success endpoint; using this telemetry to infer whether a Task was created.

**Create panel (shell)**:
The always-mounted host for the Capture sheet. Backdrop dismiss, keyboard avoidance, and controlled slide — not sheet drag/snap. Open sets the panel visible and focuses title on tap without waiting for slide completion. Capture session owns one open apply and dismiss apply; the panel keeps keyboard, title focus, Capture Latency Telemetry, and slide. Inbox team id from Org entry is an open-apply arg. Dismiss is backdrop tap and platform back only. Motion: about 120ms open, 100ms close; reduced motion skips the slide. Height content-measures Capture, capped by viewport minus keyboard and Org chrome clearance.

**Create compose body**:
The Capture sheet UI bundle: title input, Capture attach expand, and submit — rendered inside Create panel (shell). Title and submit stay on the body; expand, picker buttons, strip, and chip labels come from Capture attach expand.

**Create entry routing**:
Every create entry point (FAB, team/today/catch-up screens, Inbox-first resume) opens the same Capture sheet via Create panel (shell).

**Create panel pre-mount**:
Create compose body stays mounted for the authenticated app session (hidden until open) so any entry point gets a warm tap → focus path.

**Create open latency (focus gate)**:
On create tap, title focus must not wait on Teams, Tags, network, or draft disk read. Async data may backfill after focus. Capture submit writes the Task on the Device copy and enqueues a Pending write before any cloud call. Flush is a nudge and does not block the sheet. The List is the compose team, then the sheet baseline, then Last org Inbox, then a Device copy Inbox list. When none of those resolve, submit is blocked with a message and nothing is written.
_Avoid_: A silent skip when the List is empty; awaiting the Convex create on submit; uploading attachments before the local commit.

**Create submit (tags)**:
The mobile client does not send an explicit tags collection on create. Edit Tag picker is title-hash aligned (**Tag affordance**); persist still receives `tagIds` derived from the title.
_Avoid_: Treating client `tagIds` as required on create; a List-filtered tagIds catalog on edit.

**Due date panel**:
The nested due / time / recurrence flow opened from the Task edit page. Same slide-up panel primitive as Create panel (shell), full viewport height. Create does not open it — due/recurrence on create come from Capture NLP. Adapter of **Due date staged draft** on `@karine/task-logic/composer`: injects the form target and keeps native date/time pickers here. Reduced motion: appear at full height instantly.
_Avoid_: A third “Update all events” Recurrence edit choice on this panel; snapshot/restore policy in the panel; sequencing begin / discard / commit in the panel.

**Due date staged draft**:
Date, time, and Recurrence are one staged draft until Save. Lives on `@karine/task-logic/composer` (`createDueDateSession`, `applyDueDateOpen` / `applyDueDateDismiss` / `applyDueDateCommit`). Open / dismiss / commit apply are Capture-peer session apply; staged mutations stay on the draft. Begin-draft is implementation of open apply — not a public peer. Save commits internal staged; Dismiss without Save restores the snapshot. Save without adjusting pickers commits today as a day-level due. Opening with no due seeds **Due date picker “today”** without writing the form until Save. The Due date panel is the adapter. End (Pause) stays Task edit chrome. `hasDueDate` is Task edit persist, not Capture.
_Avoid_: A parallel Recurrence draft beside due/time; a four-field staged mirror on the Due date panel as source of truth; writing the form on open when the Task had no due; folding this session into Capture session; a public begin\* beside apply; naming `logic/dueDateDraft` as the home.

**Due date picker “today”**:
The default selected calendar day when opening the due date flow is the current day in the device’s local timezone.
_Avoid_: Defining “today” from org or server calendar unless product explicitly adds that on mobile.

**Due calendar affordance**:
When a Due scheduling value is applied, the calendar icon uses Today or Tomorrow when the selected due day matches those labels in the device timezone; otherwise the system short date. Time-specific dues also show compact time.

**Tag hash autocomplete**:
Once the title contains `#` plus at least one character in the active token, show Tags that match the typed query (case-insensitive prefix over all Tags the user may use). Choosing a row completes the token to the Tag’s canonical stored title. The popup closes when the token ends, the user deletes the `#`, or the user picks a row.
_Avoid_: Filtering autocomplete by the selected List.

**Tag affordance**:
The `#` key path and the tag icon path both edit the title — not a parallel compose-only tag list. Both present all Tags the user may use, not filtered by List.
_Avoid_: A compose-only tag list submitted separately from the title.

**Tag picker**:
Each time the user opens the tag affordance they add at most one Tag via the list; choosing a Tag appends the `#…` fragment to the title and closes the picker. Catalog is all Tags the user may use, not filtered by List. Create-tag skip/error and pick→append live on **tag chrome**; `teamId` is injected only for create. Edit persist still gets `tagIds`, derived from the title.
_Avoid_: Multi-select tag lists that stay open until Done unless product revisits this flow; filtering the picker by List.

**tag chrome**:
Create-tag skip/error and Tag picker pick→append (`#Title`) for the edit Tag affordance. Lives on `@karine/task-logic/title-tags`. Public interface is `createTagChrome` (`view` / `pick` / `create`); prefix filter uses titleTags. Create-error Alert copy stays on create. `presentTagIdsSyncFromTitle` is implementation **Task edit persist** calls from `note` — not an adapter write. The TagsInput is the adapter.
_Avoid_: Filtering the catalog by List; a second hash parser beside titleTags; create-tag Alert copy in the picker; twin-writing title and tagIds in edit-form; sequencing present\* helpers on the adapter.

**Tag icon highlight**:
The tag icon is active when the title contains at least one `#` token that would uniquely resolve to exactly one Tag on create.
_Avoid_: Highlighting arbitrary text after `#` or prefixes that still match zero or multiple Tags.

**Tag removal**:
The user removes a Tag by editing the title to delete or change the corresponding `#…` token.

### Task edit

**Task edit page**:
The full-screen stack screen for editing an existing Task. Owns the opened Task — one Convex row. One subscribe uses **Opened-Task load** for **formRow** (Virtual occurrence overlay) and **seriesHead** (mapped series). `createTaskEditPage` assemble consumes formRow / seriesHead, the share-state query view, habit edit, and unarchive scope. The page host is `useTaskEditPage`; it injects persist + CTA ports into `createTaskEditPage` (`@karine/task-logic/edit`) — one copy shared with web. `useTaskForm` stays the persist adapter. edit-form binds chrome and widgets. persist.opened, the form, and Task edit attach consume formRow; the Task share sheet consumes seriesHead and share state — it does not load Task. Canonical route is a sibling to Catch Up and Habit detail on the tasks stack, not nested under each list path. All open-edit entry points land here. In-app opens push so Back returns to the prior screen; cold deep link / notification with no history: Back goes to Inbox without auto-opening Capture. Habit Series history stays on Habits detail; Habit Task metadata/Done edit uses this page. Description uses a capped max height with internal scroll. Complete / Archive stay out of the form hook. edit-form maps the **Task edit CTA** render plan from the page factory; chips overflow items come from that plan and named writes from the same assemble. Locked by ADR-0006.
_Avoid_: Per-list nested edit screens; keeping edit on a bottom sheet; conflating this with Habit detail; auto-opening Capture when leaving edit after an intent open; unbounded multiline description; a form-assembled overflow boolean; fanning four show\* booleans (flags object already); hopping flags into a chrome render-plan assemble; a second Task subscribe on the form adapter, Task edit attach, or the Task share sheet; passing formRow into Task-share chrome; assembling share → opened bag → CTA on the page or edit-form; remapping seriesHead through `fromConvexTask`.
_Avoid_: Per-list nested edit screens; keeping edit on a bottom sheet; conflating this with Habit detail; auto-opening Capture when leaving edit after an intent open; unbounded multiline description; a form-assembled overflow boolean; fanning four show\* booleans (flags object already); hopping flags into a chrome render-plan assemble; a second Task subscribe on the form adapter, Task edit attach, or the Task share sheet; passing formRow into Task-share chrome.

**Opened-Task load**:
Raw Convex row plus opened route id → domain-shaped `{ formRow, seriesHead }`. Mapping (`fromConvexTaskClient`) and **Opened-Task projection** live inside this module (`loadOpenedTask`). Mobile `useTask` is an adapter and returns `formRow` and `seriesHead`.
_Avoid_: Projecting the raw Convex row in the mobile subscribe; overlaying the Slot onto the Series head; a second overlay in the mobile subscribe.

**Opened-Task projection**:
When the opened Task is a Virtual occurrence, projects that Slot onto the form row (`dueTime` / `endTime` / `originalOccurrenceDueTime` / identity) while the Series head stays the mapped persisted Task. Implementation of **Opened-Task load** (`projectOpenedTask`).
_Avoid_: Overlaying the Slot onto the Series head; a second overlay in the mobile subscribe.

**Task edit persist**:
The form-facing session for field persist on the Task edit page: opened identity, share-gated save mode, dirty, leftover Recurrence-dirty chrome, autosave on the Series head, Virtual occurrence, and non-recurring Tasks, leftover Recurrence edit save chrome, scope, Discard, clear-due, queued flush, and leave flush. The public file is the catalog (`createTaskEditPersist` plus page-facing types). Live session is implementation; adapters and tests import the catalog, not live or impl. `opened` takes the opened Task the page owns (Convex row / mapping source) — callers always pass that row on subscribe; same-identity live patches absorb inside persist without wiping a dirty form; a missing Task maps to empty form values. Callers use note / opened / share / save / scope / discard / discardRecurrence / clearDue / setHasDueDate / flush / view / bindLeave / attemptLeave / beforeRemove — live stays opaque (implementation, not the adapter seam). `note` owns title→tagIds (`presentTagIdsSyncFromTitle` plus catalog); edit-form writes title only. Apply carries `formSync` for form reset/patch. Tests use this interface; they do not import leave, save, mapping, or persist’s internal seam. Re-exports are page-facing types only. `hasDueDate` lives in the persist snapshot. `setHasDueDate` lives on persist (note vs clearDue, including Recurrence-rrule clear). Apply returns `formSync` (reset or patch) so the form hook writes the form without naming title / tagIds / rrule. The form hook is the React debounce adapter of persist. Mobile field commit is **Task edit imprint**. Virtual occurrence field persist matches the Series head (mobile autosave). **Task edit leave** owns the controller implementation as an internal seam; this module owns controller lifecycle at the page-facing interface. `bindLeave` takes navigateAway, presentAlert, presentConfirm, and beforeRemove once; flush is persist’s own from the last `note`. Discard confirm copy and present live on persist — adapters do not inject presentConfirm or assemble confirm. Owner-loss copy stays on persist `bindLeave`; Inbox fallback stays on the page’s navigateAway. **Task edit save** and form-value mapping stay implementation behind persist — not public modules. Leftover Recurrence Save / Discard / scope on the form use persist save / scope / discardRecurrence; adapters do not import **Task edit leave**, **Task edit save**, mapping, or a leave host factory.
_Avoid_: Peeking persist live; mapping Convex rows in the form hook; persist.opened taking a pre-mapped snapshot; a parallel hasDueDate / dirty / scope session on the form hook; sequencing note vs clearDue or naming title / tagIds / rrule in the form hook; twin-writing title and tagIds in edit-form; blocking autosave on a Virtual occurrence; reassembling save then leave flush on the page or form hook; page↔form leave registration refs; creating a leave controller on the page; owner-loss copy on the page; folding Inbox-team fallback into persist; adapters or tests importing leave/save/mapping/impl/live; a public leave host factory beside persist; a second dirty check beside persist view; hoisting Recurrence-dirty onto the page; moving Complete / Archive into the form hook; writing opened-task identity on every form-hook render; an opened-id latch beside persist; a public leave / save / mapping module beside persist.

**Task edit session**:
Implementation of the page factory `createTaskEditPage` (`@karine/task-logic/edit`): persist ports and CTA mutate/present ports in → `{ shareRole, showShare, persist, cta, opened }`. Wires Opened-Task load output, the share-state query view, persist Recurrence-dirty, and **Task edit CTA**. Share assemble is an internal seam (`assembleTaskEditShare` stays page-facing). CTA stays form-facing. Recurrence-dirty is read from persist inside the session — adapters do not re-thread it. `createTaskEditSession`, `assembleTaskEditPage`, `toTaskEditPageAssembleInput`, `projectOpenedTask`, `assembleTaskEditShare`, and `assembleTaskEditChromeRenderPlan` stay implementation; tests and adapters use `createTaskEditPage`, `loadOpenedTask`, and `createTaskEditCta`. **Task edit page** (`useTaskEditPage`) is the mobile page host; `useTaskForm` stays the persist adapter; `useTaskEditCta` stays the CTA adapter. Locked by ADR-0006.
_Avoid_: Assembling share → opened bag → Recurrence-dirty → CTA on the page or edit-form; merging Share assemble into **Task edit CTA**; remapping seriesHead through `fromConvexTask`; re-threading Recurrence-dirty into CTA from the form; assembling session+remap on the page host.

**Recurrence edit save**:
Superseded. Virtual occurrence field persist matches the Series head (mobile autosave) — not an explicit Save, not a this-vs-following confirm. **End** on Task edit is Pause.
_Avoid_: Blocking autosave on a Virtual occurrence; asking Recurrence edit scope on field save; offering No recurrence on an existing Series (Pause is **End**).

**Task edit imprint**:
The mobile field commit on the Task edit page. It patches the Device copy and enqueues one Pending write on the same outbox as create, then nudges the drain. Leave resolves from that local commit and does not wait on Convex. An edit aimed at a Create id keeps that id until the create is accepted; the drain then retargets the edit and sends the field update. A later edit of fields still pending replaces that unsent write. The Device copy refuses a recurrence edit without a scope (`scope_needed`); `useTaskForm`, the adapter, always sends one, so leave never waits. Web field save stays on Convex. Locked by ADR-0016. Complete / Archive / Unarchive use the sibling named-status write intents (`completeTask`, `archiveTask`, `unarchiveTask`) on the same outbox — not this field imprint.
_Avoid_: A second queue for edits; awaiting Convex on leave; sending the edit while its create is still pending; folding Complete / Archive into this field imprint.

**Task edit leave**:
When the user leaves the Task edit page with unsaved changes: allow-leave, stay-for-failed-save, blocked-share-flush, or confirm-partial-flush — including a bounded pending-share-flush timeout. Internal seam of **Task edit persist**, not the same session as note. Owns the leave controller implementation; persist’s page-facing interface owns controller lifecycle. Adapters and tests still import persist, not this module. Virtual occurrence leave flushes like the Series head. Same as web. On mobile the field write inside that leave is **Task edit imprint**, so leave does not wait on Convex.
_Avoid_: Folding leave into the form persist session; adapters or tests importing this module; a public leave host factory beside persist; a Recurrence edit scope modal on leave; moving Complete / Archive into the form hook.

**Task edit save**:
When the Task edit page persists field changes: Convex args and the post-response snapshot from a save decision, form values, and the opened Task id. Failed Recurrence-scope confirm is the same error outcome as any other failed save. Not a public module or test surface — sits behind persist, as does form-value mapping.
_Avoid_: A second payload path for Recurrence-scope confirm; adapters or tests importing this module.

**Task edit chrome**:
Share assemble, the share-state query view, share role types, and Google-lock identity (`isGoogleLockedTask`) on the Task edit page. Public interface is `resolveShareStateQueryView`, `deriveShareStateQueryStatus`, `ShareStateQueryStatus`, `TaskEditShareRole`, `TaskEditShareState`, `isGoogleLockedTask`, plus render-plan types (`TaskEditChromeRenderPlan` and row/group/overflow/field-lock) that adapters use to map rows. `assembleTaskEditShare` is implementation of **Task edit session**. Share stays page-facing; no Recurrence-dirty. The **render plan** (grouped present rows: which chrome rows exist) is form-facing implementation of **Task edit CTA** — not a public chrome assemble. edit-form maps groups/rows from CTA’s `renderPlan` and does not assemble which rows, chips, or groups show. Overflow items live on the chips group. Display labels stay at read time in the adapter. Hide is an internal seam of **Task edit CTA** (implementation sits in the CTA module). Implementation lives in `@karine/task-logic`; mobile adapters import the package. Share assemble is not `resolveTaskEditCtaFlags` and not flag types. Do not call **Task edit CTA** flags a chrome type. Google-lock identity is one fact used by Share assemble and **Task edit CTA** flags. Share sheet uses `assembleTaskEditShare` (that fact inside). Chrome flags omit `showShare`; form header Share is `headerTrailing` `'share'` from **Task edit CTA**, projected onto the render plan header. Share role derives here. **Task edit session** assembles shareRole and Share without Recurrence-dirty; it also assembles **Task edit CTA** with Recurrence-dirty from persist. `DateLockedAlert` lives on CTA, not here.
_Avoid_: A public chrome render-plan assemble; assembling which rows/chips/groups show in edit-form; encoding Save-beats-Share in an adapter; a two-pass Recurrence-dirty overlay after assembly; a second Share formula on `resolveTaskEditCtaFlags` or **Task edit CTA**; a second eventId path on CTA; merging Share assemble into **Task edit CTA**; adapters conjuncting Google onto showShare; a second share query on the form; a sister share-gate module; the page hand-mapping ownerId; exporting flag types or `DateLockedAlert` from this module.

**Task edit CTA**:
Form-facing assemble of outcome / Google-lock / header-trailing flags, the form **render plan**, and named writes (Archive, Complete, delete, Unarchive, Restore, Done, My Done), the Restore / Done / My Done pending lock (`createTaskEditCta`), and the React adapter (`useTaskEditCta`). Named writes are **Task edit actions** — implementation of this assemble, not a sibling public file. Assemble input is `TaskEditCtaInput`. Adapter-facing ports are `TaskEditCtaPorts` (named mutates + `present`: alert / confirm / toast / dismiss). `TaskEditCtaFlags` and `DateLockedAlert` live here next to hide. Implementation lives in `@karine/task-logic`; mobile adapters import the package. Mobile and web are adapters of that assemble. Assemble takes ports once; named writes are zero-arg. Recurrence-dirty hide and refuse are closed over at this assemble — outcome CTAs hide, and those writes refuse, until Recurrence edit save or Discard. The form and hook do not re-thread Recurrence-dirty into flags and actions. Google-lock identity is one fact (`isGoogleLockedTask` on **Task edit chrome**) used by Share assemble and these CTA flags — not a second `googleEvent.eventId` path here. Convex row mapping for those flags lives here (habit row, Restore via Habits chrome view) — not on the page. Place-sheet overlay comes from `parseTaskId` inside assemble; adapters do not pass `hasBaseTaskId`. Header trailing is one slot: Recurrence-dirty occupies it with Recurrence edit save (save still beats share); otherwise owner-visible Share that is not Google-locked; otherwise empty. Google occupies empty, not share. Discard stays a leading control (`showRecurrenceDiscard`). Adapters render that slot. Google-lock is one view here: field lock, Date-locked copy, Delete hide, Unarchive hide, and the sync banner. Adapters consume that view; they do not re-derive `googleEvent.eventId`. Restore visibility comes from the Habits chrome view (lifecycle-state fallback + available writes) on the Habits chrome row — not a reconstructed `isArchivedHabit` boolean, and not a second fallback beside the view. Done and Complete are never both shown; Recurrence-dirty hides outcome CTAs; loading habit-actions hides outcome CTAs; pending share hides owner actions; an archived habit shows Restore not Unarchive. Tests use this assemble for Recurrence-dirty hide, refuse, header trailing, and the render plan; pending lock tests use `createTaskEditCta`. The adapter `useTaskEditCta` injects named mutates and `present` (alert / confirm / toast / dismiss) — not pending getters. Pending lock lives on `createTaskEditCta`. Assemble returns the My Done snapshot (`myDone`) and `renderPlan`; adapters pass them through; the form does not map My Done from shareState and does not assemble which rows show. Adapter return matches assemble: flags, renderPlan, myDone, named writes, and pending — not chrome. Do not call CTA flags a chrome type. Chips on the edit form map overflow items from this assemble’s render plan and named writes from this assemble. edit-form imports this module only for action CTAs and the render plan and gets `showRestore` plus `restore()` from that one import — not a Restore session. **Task edit session** assembles shareRole / Share via Task edit chrome without Recurrence-dirty. Complete / Archive stay out of the form hook.
_Avoid_: A public `bindTaskEditNamedWrites`; a sibling public named-writes file; a public `useTaskEditActions` hook beside this; pending lock refs in the adapter; threading pending getters from the form; threading Recurrence-dirty into flags and actions separately on the form or hook; a skipWrites alias of Recurrence-dirty; a second eventId path on CTA; merging Share assemble into this; a public chrome render-plan assemble; hopping flags into chrome to build the plan; folding Complete / Archive into the form hook; merging hide into persist; a second Restore confirm off Habits chrome; claiming Restore visibility and Restore write meet here as one policy; a Recurrence-dirty hide, refuse, header-trailing, or render-plan test on flags or actions as a peer of this assemble; adapters importing hide or refuse runners; showing Done / Archive / Complete while Recurrence-dirty; treating hide as the write refuse; deriving Restore from `isArchivedHabit` beside Habits chrome; hand-mapping habit/share rows on the Task edit page; mapping My Done from shareState on the adapter or the form; a form-assembled overflow boolean; fanning four show\* booleans (flags object already); Google-lock booleans on the form hook; Date-locked copy in chips; mapping habit/Restore Convex rows in Task edit chrome; a second `showShare` flag on CTA flags; calling CTA flags a chrome type.

**Task edit actions**:
Named-write implementation of **Task edit CTA** (Archive, delete, Unarchive, Complete, My Done, Restore, Done): plan → present → mutate → leave. Not a sibling public file. Delete confirm lives here (same presentConfirm as Unarchive). Archive and Complete have no confirm. Restore is Habit lifecycle via Habits chrome; Done is Habits Done via Habits chrome; Unarchive is neither. Complete stays out of the form hook. Recurrence-dirty refuses these writes until Recurrence edit save or Discard — hide is not refuse. Edit Restore pending and Done pending use the same pending refuse as Habits detail / Habits Done. Slot identity for Done is the Habits presentation (`habitTaskId` + current open slot), not the opened route id. Alert, toast, and confirm stay on the Task edit CTA adapter (`useTaskEditCta`). Pending lock for Restore / Done / My Done lives on `createTaskEditCta`. Refuse is an internal seam of Task edit CTA, not a peer test surface.
_Avoid_: A public `bindTaskEditNamedWrites`; a sibling public named-writes file; a public `useTaskEditActions` hook beside Task edit CTA; pending lock refs in the adapter; threading pending getters from the form; folding these writes into the form hook; inline mutate→toast on the form; Delete confirm in chips; a Recurrence scope modal on Archive/delete; outcome writes while Recurrence-dirty; a second Restore confirm off Habits chrome; hardcoding Restore or Done pending false on edit; a generic runWrite kind table for these named policies; edit-form importing actions beside flags; edit-form calling Habits Done; Recurrence-dirty on Habits Done; a Recurrence-dirty refuse test beside assemble.

**Task edit destructive scope**:
Archive or delete on the Task edit page uses the opened Task id (Series head or Virtual occurrence) with no Recurrence scope modal — same as web. Unarchive / Restore / Done stay out of that scope modal; they are still Task edit actions.
_Avoid_: A Recurrence scope modal on Archive/delete.

**Task edit unarchive**:
Unarchive on the Task edit page: skip, confirm-series (Restore series), or run-direct. Sister to Task edit destructive scope and Habit lifecycle — not a mode of either.
_Avoid_: Folding Unarchive Task into Habit lifecycle or Task edit destructive scope.

**Task edit attach**:
Persist-on-pick on the Task edit page. Same pick → validate as Attach session, then upload and attach immediately. Capture stages locally; edit persists on pick. Remaining slots / legacy-image preview use effective count + orphan identity via Attach pick presentation. Orphan / legacy-image identity comes from the opened Task the page owns; attach does not load the Task. Chip labels use the shared attachment display name from there. Save task image / Share task image require Task image export to succeed first and live in **Image viewer**, not on the chip. The chip inherits tap-to-view; remove stays on the X. Present and pending live on Task image export.
_Avoid_: Staging locally on edit; Save/Share before the export mutation; Save/Share icons on the edit-form preview; a second pick→cap loop; present or pending flags on this adapter; importing Task image export for slot identity; importing Capture attach expand for labels; a second Task subscribe.

**Save task image**:
Persist a Task’s attached image to Photos. Same product meaning as web Save; mobile also offers **Share task image**. Lives in **Image viewer**, not on the edit-form preview. Enabled only for a persisted image — hide the action otherwise. Filename is synthetic. If Photos permission is denied, tell the user to enable it in Settings — do not silently substitute Share. Await Task image export, then write via the signed URL. Present and pending live on Task image export.
_Avoid_: Download alone when product copy can say Save; Save icons on the crop or list rows; Save on staged local images.

**Share task image**:
Hand the Task’s attached image to the OS share sheet. Lives in **Image viewer** next to Save. No success toast if the sheet opened; errors still surface. Call Task image export with action share only after the mutation succeeds, then open the sheet. Present and pending live on Task image export.
_Avoid_: A success toast once the OS sheet opens; Share on the crop or on staged local images.

**Task image export**:
Client chrome in `@karine/task-logic/image-export-chrome`: gate, Convex export mutation, and present table. Mobile delivery is Photos / share sheet I/O. Permission-denied prompts Photos Settings — never silent Share. Share presents nothing on success; Save presents saved-to-Photos. Pending save/share stays on the mobile adapter. **Image viewer** chrome in `@karine/task-logic/image-viewer-chrome` calls it with injected Photos / share for a persisted Task image.
_Avoid_: Present or pending flags on Task edit attach; substituting Share when Photos is denied; a success toast after the OS share sheet opens; owning orphan-image identity; putting Photos or the share sheet inside the package.

### Lists and chrome

**Tasks drawer selected List**:
The one highlighted row in the Tasks drawer: the active List / Inbox / filter / tag, or drawer-only focus on Catch Up / Habits (those two are not list context). Inbox is the non-deletable List. Matching and delete confirm copy (title, message, Cancel / Delete) plus leave destination live on `@karine/task-logic/tasks-drawer-chrome`: selected List → Inbox; selected Filter or Tag → Today. `resolveTasksDrawerSelectedList` stays the Expo path adapter. The **Tasks drawer delete chrome** consumes that plan; the drawer and Manage are its adapters, and leave navigation fires only when the deleted item is the selected one.
_Avoid_: Widening list context with Catch Up / Habits; diverging selected chrome from web without an intentional split; a second Delete List / Filter / Tag Alert beside this; Manage starting a leave navigation when it has no selected List.

**Tasks drawer delete chrome**:
One present→mutate chrome for List / Tag / Filter delete (`createTasksDrawerDeleteChrome` on `@karine/task-logic/tasks-drawer-chrome`), twin of **Manage catalog save**. `deleteList` / `deleteTag` / `deleteFilter` take the call site's write plus selection context and own confirm (copy from `planTasksDrawerDelete`) → mutate → success toast / error Alert → leave intent. The drawer (`presentDelete`) and the Manage lists / tags / filters screens bind present (Alert, toast) and route the leave intent through `leaveRoute(router)`, the one adapter that maps every chrome's leave intent onto `getTaskListRoute`.
_Avoid_: Reassembling confirm→mutate→toast→leave on a screen; delete on a Manage screen without the leave/toast recipe; hardcoding Inbox vs Today outside the plan.

**Tasks drawer planning nav**:
The catalog of planning rows (Shared Inbox, Today, Next 7 days, Catch Up, Habits) plus the navigate plan (replace for list rows, push for Catch Up and Habits). Habits is a route peer of Catch Up, not list context. The drawer applies that plan; it does not re-switch on row id.
_Avoid_: A private Habits href beside routes; switching planning rows on id after the catalog already carries a route; widening list context with Habits.

**Tasks drawer header**:
The always-on header on Tasks list surfaces (Inbox, Today, Next 7 days, Archive, Completed, tag lists, Dashboard, Shared Inbox): menu, screen title, Catch Up bell. Bell attention is overdue plus due today, badge capped at 99+. Catch Up, Habits, and the Task edit page keep their own headers. Manage keeps its own stack header (create action, not the bell).
_Avoid_: Copying the Catch Up bell into nested list layouts; putting Manage Plus and the bell in the same right slot.

**Review picker**:
What the header bell opens once **Review** ships (Backend ADR-0032): a sheet listing all three **Review kinds** — Start the day, Close out, Weekly review — with card counts, in-season kinds first and marked. The bell badge is the in-season kind’s card count and clears on its **Review completion**. The Review screen has tabs for the three kinds, opens on the picked one, and switches freely.
_Avoid_: Hiding a Review outside its time; the bell jumping straight into one kind; Catch Up as a UI label.

**Catch Up chrome**:
Stack present / hide / exhaust for Catch Up cards. Lives on `@karine/task-logic/catch-up-chrome` (`createCatchUpStackSession`, `catchUpStackView`, card actions, due-status labels). Facts stay on `@karine/types/catch-up`. Decision assemble/apply stays Convex `lib/catchUp.ts` (`loadCatchUpBacklogForUser` / `assembleCatchUpBacklog` / `applyCatchUpDecisionForUser`). The screen hook injects orgId / tasks / mutate ports; it does not reassemble hide / settle / exhaust. Due summaries and priority paint stay on `@karine/task-logic/pipeline`.
_Avoid_: Folding Decision apply into this chrome; a presentation door; folding into the Series port; duplicating Decision facts.

**Catch Up stack hide (optimistic)**:
On a Catch Up Decision tap, the current card leaves the stack immediately. A Pending write (Device-copy patch + vacuum) runs after that hide; a decision the Device copy refuses up front returns the card at once. The card stays left while the write is pending (ADR-0012). If the write fails or is refused, the card returns and the decision is undone (ADR-0010). Exit animation is chrome only. One decision stays in flight. Hide / settle / exhaust is one in-process session on **Catch Up chrome**; the screen hook is the Device copy + Alert adapter and restores a refused card from the Device copy's refusal feed. While the Review screen is open, its refused decisions show under the card instead of the app-wide Alert; it claims them on leave.
_Avoid_: Waiting for the mutation or the exit animation before hide; queuing parallel 4D writes on successive cards in v1; reassembling handled ids, in-flight lock, and exhausted latch on the hook.

**Catch Up excluded-List chrome**:
Which Lists are out of Catch Up for the org. Next excluded ids are this org’s Lists ∩ current excluded, then add or remove the toggled List. Lives on the Settings sheet; still writes via updateExcluded. Not **Catch Up stack hide (optimistic)**.
_Avoid_: Folding hide / settle / exhaust into this; a second excluded-ids module beside the sheet.

**Due date list buckets**:
Same canonical buckets as web (Backend Due scheduling, local calendar midnight). Overdue is before local start of today. v1: flush section headers (no card fill or border) only where bucketed lists already exist; whole header row toggles; 44px minimum touch height; auto-expand the bucket for a focused Task on first paint. Local start of day and local month bounds live on `@karine/datetime`.
_Avoid_: Forking ad hoc splits per app; walking parentId while Subtask is disabled.

**Task list surface**:
Title, empty copy, query, pipeline config, view (bucketed vs flat), and data source (list-for-current-user vs Shared Inbox) for a List context. `resolveTaskListSurface(kind, chrome)` on `@karine/task-logic/pipeline` owns shared chrome. The mobile adapter maps context type → kind and injects query (`orgId` / `status` / `tagIds` / `teamIds` / `'skip'`). Mobile chrome: per-kind empty copy (Today / Next 7 days / Archive / Completed / Shared Inbox / tag; dashboard and team omit empty); Archive / Completed / Shared Inbox are **flat**. Route files name the context and render. Shared Inbox is a pipeline peer, not a hand-built tree. `useTaskListProjection` honors `dataSource` (Shared Inbox skips `listForCurrentUser`). Dynamic titles (tag, team, dashboard) stay on adapters. Team List still applies Org entry on that screen.
_Avoid_: Reassembling list chrome per route; a second Shared Inbox tree; moving processTaskPipeline into mobile; folding Org entry into this surface; calling processTaskPipeline from a route; flattening web Archive to match mobile without an explicit split lock.

**Public Task link (mobile)**:
Opens the web `/p/:token` URL in the system browser — not in-app, no App Links this map. Domain in Backend. Owner Share chrome on task edit. Enable / disable / copy / open outcomes live on **Task-share chrome**; the Task share sheet presents them.
_Avoid_: Universal-linking public Task pages into the app without an explicit App Links decision; a second public-link outcome path on the sheet.

**Public List link (mobile)**:
Opens the web `/l/:token` URL in the system browser — same rules as Public Task link. Domain in Backend. Owner Share chrome on List settings. Enable / disable / copy / open outcomes live on **List-share chrome**; the List share sheet presents them.
_Avoid_: App Links for public List pages without an explicit decision; a second public-link outcome path on the sheet.

**Contacts / Shared Inbox (mobile)**:
Contacts (plus shareUpdateChannel) on Settings. Shared Inbox in the Tasks drawer after Inbox — same user-global content as web; place via org→List picker. Contact List share is Team membership on List settings, not Shared Inbox. Domain in Backend.
_Avoid_: Org-scoped Shared Inbox; Contacts as a Tasks-tab destination; List shares landing in Shared Inbox.

**Shared Inbox place chrome**:
Place present→mutate for putting a Shared Inbox Task onto a List via the org→List picker. Implementation lives in `@karine/task-logic/place-chrome`. Injected `present` (alert / toast / dismiss); named write `place` returns skip/done. Skip, success toast, Place failed Alert copy, and org grouping of Lists live here. Public interface is `place` plus `resolvePlaceChromeView` (org groups). The Place membership sheet is the adapter; Convex placeMembership is an injected port. Sister of Contacts chrome / List-share chrome.
_Avoid_: Outcome copy or present switches in the sheet; Org-scoped Shared Inbox; merging this with Task-share chrome; grouping Lists in the sheet.

**Contacts chrome**:
Invite / accept / refuse / resend / cancel / remove / shareUpdateChannel present→mutate for Contacts on Settings. Implementation lives in `@karine/task-logic`. Injected `present` (alert / confirm / toast); named writes return skip/done. Confirm copy, toast vs Alert, cooldown formatting, and outbound partitioning live here. Channel labels are Push / Email / Both. Public interface is named writes plus `resolveContactsChromeView` (accepted / pending / refused, cooldown labels, channel options). The Settings screen is the adapter; it imports the package entry points. Convex writes are injected ports. Web `ContactsSettings.vue` is the same chrome with `webSharePresent`.
_Avoid_: Outcome copy or present switches in the screen; merging this with List-share chrome; partitioning or cooldown copy on the screen.

**List-share chrome**:
Share-to-contact / unshare / Public List link present→mutate on List settings. Implementation lives in `@karine/task-logic/share-chrome` (`createListShareChrome`, `resolveListShareChromeView`) — same entry point as **Task-share chrome**. Injected `present` (alert / confirm / toast / clipboard / openUrl); named writes return skip/done. Available vs already-shared contacts, empty copy, and public URL resolution live here. Public interface is named writes plus `resolveListShareChromeView`. The List share sheet is the adapter; it imports that entry point. Convex writes are injected ports. Web `ListShareSheet.vue` is the same chrome. Present→mutate write, public-link copy/open, and available-contact partition are an internal seam shared with **Task-share chrome** — not a public module.
_Avoid_: Outcome copy or present switches in the sheet; splitting Task-share and List-share back into two package entry points; merging Contacts chrome into Share; treating Public List link as a second module; assembling shared/available contacts or public URL in the sheet; adapters or tests importing the share-chrome internal seam.

**Task-share chrome**:
Share-to-contact / unshare / Public Task link present→mutate on the Task share sheet. Implementation lives in `@karine/task-logic/share-chrome` (`createTaskShareChrome`, `resolveTaskShareChromeView`) — same entry point as **List-share chrome**. Unshare confirms (same as web). Injected `present` (alert / confirm / toast / clipboard / openUrl); named writes return skip/done. Available vs already-shared contacts, empty copy, and `/p/:token` public URL resolution live here. Public interface is named writes plus `resolveTaskShareChromeView`. The Task share sheet is the adapter; it imports that entry point. It receives seriesHead and share state from the Task edit page and does not load Task. Convex writes are injected ports. **Task edit chrome** owns Share assemble (visibility). Present→mutate write, public-link copy/open, and available-contact partition are an internal seam shared with **List-share chrome** — not a public module; adapters and tests import this face. Chrome adapters share one RN present adapter (alert / confirm / clipboard / openUrl) of those `present` ports; toast stays showToast. Web `TaskShareSheet.vue` is the same chrome with `webSharePresent`.
_Avoid_: Outcome copy or present switches in the sheet; splitting Task-share and List-share back into two package entry points; merging Contacts chrome into Share; treating Public Task link as a second module; assembling shared/available contacts or public URL in the sheet; adapters or tests importing the share-chrome internal seam; a second Task subscribe on the sheet; cloning Alert.alert per chrome hook.

**Manage catalog save**:
List / Tag / Filter create and edit: trim → skip → injected write → error or navigate. Implementation lives on `@karine/task-logic/manage-save-chrome`. Injected `present` (alert / navigate); `save` returns skip/done. Error copy is “Could not save. Please try again.” New List → team tasks; New Tag → tag list; New Filter → dashboard; edits replace to the same list surfaces. Screens keep field chrome (name, color, team pickers) and inject writes; `leaveRoute(router)` maps the leave intent onto `getTaskListRoute`. Manage hrefs live on routes; the Tasks drawer and Manage indexes consume those. Delete runs through **Tasks drawer delete chrome** with confirm copy from **Tasks drawer selected List**.
_Avoid_: A generic CrudList; moving delete into this module; a second Delete Alert beside Tasks drawer selected List; hardcoding Manage pathnames in the drawer or Manage indexes; putting the Catch Up bell on Manage headers; Alert/navigate switches on the six Manage screens.

**Archive List**:
A List owner archives a List from its Edit List screen (confirm, then back to Manage Lists) and restores it from the Archived section of Manage Lists. Same rules as web Settings → Lists and the server: owner only, never the Inbox; a member who does not own an archived shared List sees it under Archived without Restore. Confirm (archive only) → write → toast / error Alert lives on `createListArchiveChrome` (`@karine/task-logic/manage-save-chrome`); the two screens inject present and the write. Both writes are Device copy writes (`archiveList` / `unarchiveList`) that paint the List's `isActive`, so the drawer drops or regains it at once, offline too. An archived List keeps its Tasks.
_Avoid_: Calling Convex from the screen instead of the Device copy; reassembling confirm→write→toast on a Manage screen; offering Archive on the Inbox or to a non-owner; treating Archive as Delete.

**Settings chrome**:
Profile save and Sign Out confirm present→mutate on Settings. Injected `present` (alert / confirm); named writes return skip/done. Confirm copy, success/error Alerts, skip when there is no user or no profile changes, and Clerk error mapping live here. The Settings screen is the adapter; Clerk profile/sign-out writes are injected ports. Settings has a back control to Tasks.
_Avoid_: Outcome copy or present switches on the screen; merging this with Contacts chrome.

**Task row priority**:
Same as web: checkbox tint, no flag glyph on the row. See Frontend.
_Avoid_: Restating priority with a flag next to due or Recurrence.

**Tag chips on task rows**:
Same as web: “loading…” only while tags are pending. See Frontend.
_Avoid_: Assuming “Unknown” until the load path is diagnosed.

### Notifications

**Notification quick action**:
On iOS only (v1; Apple Watch is the driving surface), task push notifications carry Mark Done and Archive as background actions so the user can resolve from the watch without opening the phone app. Archive uses destructive styling even though it is recoverable via Unarchive Task. Mark Done maps to Complete; Archive maps to archive — same 4D vocabulary as Catch Up. Android quick actions are out of scope for v1.
_Avoid_: Making quick actions foreground actions that launch the app.

**Task action category**:
The iOS notification category defining Mark Done and Archive (`task_actions` on `@karine/types/notification-action`). Non-Owner **List-member due notify** uses `task_done_actions` (Mark Done only). Only notifications about a specific Task use these categories and carry a Notification action token; generic notifications stay plain. Category registration reads ids from that contract. Owner due keeps both actions.
_Avoid_: Showing Archive on a member due ping.

**Notification default tap**:
Tapping the notification body (not a button) opens the target Task, including cold launch from a notification. Buttons act; body opens.

**Quick action feedback**:
Success is silent — iOS clears the delivered notification once its action is handled. Failure is swallowed silently in v1; the un-actioned Task remains. No follow-up notification.
_Avoid_: A “couldn’t complete” follow-up from the cold handler.

**Notification ingress**:
Classification of a notification response as quick-action, body-tap, or ignore; one cold-start apply (`applyColdStartNotificationIngress`) that classifies once then either marks resume intent for Org entry or opens the Task; the body-tap plan; and the silent signed-token POST for quick actions. Reads the push **wire contract** from `@karine/types/notification-action` (category id, Done/Archive action ids, per-action token fields). **Org entry resume** is the cold-start consumer (injects `openTask`); ingress stays implementation of that consume. The notification navigation hook keeps the live body-tap listener only. Org entry does not peek last-response. v1 failure stays silent.
_Avoid_: Clerk or router in the cold handler; treating Android quick actions as in-scope for v1; a second peek of last-response outside this module; a second cold-start apply on the navigation hook; folding signed-token quick actions into Org entry; a second copy of the wire strings beside the contract.

### Ship

**JS update (OTA)**:
JavaScript and bundled-asset ships go through EAS Update. `preview` builds pull the `preview` channel; App Store binaries pull `production`. Compatibility is fingerprint-based: a bundle that needs new native code does not land on an older binary. Native module, permission, plugin, or Expo SDK changes still go through EAS Build (and store submit for production). Check on launch; the downloaded bundle applies on the next process start — Inbox-first resume still owns that open. Development client stays Metro.
_Avoid_: Shipping a new native module or permission string as an OTA; using appVersion as runtime while `version` stays `1.0.0`; reloading mid-session; treating the development client as an OTA target.

### Image viewer

**Image viewer**:
Same as web: the shared full-bleed overlay for a shown user-content image. Opens on the tapped image; when that host has more than one image (Task attachments or the Capture strip), pages those images in on-screen order with swipe plus prev/next and stops at the ends. Close stays pinned on the leading side; **Save task image** and **Share task image** stay pinned trailing, only for a persisted Task image. Chevrons and the count hint may hide. Dismiss is that Close, Escape, and swipe-down; backdrop tap may close. Zoom is pinch and double-tap with a control fallback; zoomed pans instead of paging. A revoked or failed URL stays open with copy. Honor reduced motion: no zoom/slide animation, and chrome does not auto-hide. The host stays underneath and inert. Staged local images are look-only. Mobile Task description stays a plain input. Save/Share gating and dismiss live in `@karine/task-logic/image-viewer-chrome`; it reuses **Task image export**. Photos / share sheet stay I/O adapters. Pending save/share stays on the mobile adapter.
_Avoid_: Preview for the overlay; lightbox; fullscreen viewer; in-surface image viewer; photo viewer; gallery or filmstrip as a named overlay; wrapping; OS-switched Close; hiding Close with the chrome; an inset dialog frame; Save/Share on staged local images; reassembling Save/Share gates in the overlay.

### Design tokens

**Design token**:
Same roles and palette as web, from `@karine/design-tokens` (dark theme) — ADR-0001. JS styles read `colors` in `lib/design-tokens.ts` (`colors.bgApp`, `colors.text`, `colors.textSecondary`, `colors.accent`, …). Class names follow web utilities (`bg-app`, `bg-card`, `bg-selected`, `text-primary`, `text-secondary`, `border-line`, `bg-accent`, `text-danger`); `global.css` holds the same values for Uniwind and `logic/__tests__/globalCssTokens.test.ts` fails when they drift from the package. Tags render at a 36% tint of the tag colour with primary text (`tagTint`), same as web.
_Avoid_: Rose / plum (`coralAccent`, `surfaceDeep`, …); `primary` meaning the accent (it is the main text colour, like web); a hex in a component; adding a `--color-*` to `global.css` without a package token.

## Relationships

- **Tasks drawer header** pairs with **Tasks drawer selected List** and opens Catch Up from the bell; it does not apply to Manage, Catch Up, Habits, or the Task edit page
- **Tasks drawer planning nav** owns the planning catalog and navigate plan; Habits is a route peer of Catch Up and stays drawer-only focus on **Tasks drawer selected List**, not list context
- **Task list surface** owns list title/empty/query/pipeline/view/source; `resolveTaskListSurface(kind, chrome)` on `@karine/task-logic/pipeline`; mobile adapter maps context → kind and injects query; mobile keeps Archive / Completed / Shared Inbox **flat**; Shared Inbox is a pipeline peer; every list screen, Shared Inbox included, reads the Device copy through `useTaskListProjection`, which honors `dataSource` (ADR-0015); route files are adapters; Team List still applies Org entry on that screen; date context, overdue, and due summary live on `@karine/task-logic/pipeline`; priority paint lives on `@karine/task-logic/pipeline`
- **Tasks drawer selected List** owns delete confirm copy plus leave destination on `@karine/task-logic/tasks-drawer-chrome`; **Tasks drawer delete chrome** runs confirm→mutate→toast→leave from that plan; the drawer and Manage screens are present adapters (`getTaskListRoute`)
- **Manage catalog save** owns List / Tag / Filter create and edit skip / error / navigate on `@karine/task-logic/manage-save-chrome` plus Manage hrefs; screens keep field chrome; delete runs through **Tasks drawer delete chrome**
- **Contacts chrome** owns Contacts present→mutate on Settings plus `resolveContactsChromeView`; **List-share chrome** owns share-to-contact / unshare / **Public List link** on List settings plus `resolveListShareChromeView`; **Task-share chrome** owns share-to-contact / unshare / **Public Task link** on the Task share sheet plus `resolveTaskShareChromeView`; they keep two public faces and share an internal present→mutate / public-link copy-open / available-contact partition seam that adapters and tests do not import; **Settings chrome** owns profile save / Sign Out on Settings; each chrome injects `present` and named writes return skip/done; the Settings screen, List share sheet, and Task share sheet are adapters. **Task edit chrome** owns Share assemble (visibility); Task-share chrome owns the share sheet’s present→mutate
- **Shared Inbox place chrome** owns place present→mutate and `resolvePlaceChromeView` (org grouping of Lists) on `@karine/task-logic/place-chrome`; the Place membership sheet is the adapter
- **Manage catalog save** owns List / Tag / Filter skip / error / navigate on `@karine/task-logic/manage-save-chrome` via injected present; screens keep field chrome
- **Catch Up chrome** owns stack present / hide / exhaust on `@karine/task-logic/catch-up-chrome`; **Catch Up stack hide (optimistic)** is that session (hide / settle / exhaust); Decision walk stays Convex `lib/catchUp.ts`; server Catch Up Attention State still comes from the 4D write; **Catch Up excluded-List chrome** owns next excluded ids on the org Settings sheet
- **Org chrome** has no visible tab bar (the Tasks drawer leads to Settings, Settings goes back to Tasks) and mounts the Org entry jumper; **Org entry** owns tab jumps, destinations, resume gate, hrefs, and two apply surfaces (resume vs Tasks tab)
- **Attach session** owns validate (caps, allowlist, slots, copy), shared display name, effective count, and orphan legacy-image identity as implementation behind presentation and Capture submit — not an adapter-facing module; **Attach pick presentation** owns launch-lock, permission/error, `pick` (host names the commit; pick-loop is implementation behind it), `view` (remaining slots, orphan, labels), and **Attach-source chrome** (Camera/Photos/Files catalog) — they stay sisters with Attach session; the React adapter owns lock state so Capture and Task edit attach pass ports only; **Attach storage-upload** owns generateUrl → fetch → register behind persist-on-pick and Capture submit (internal), not a public module; Capture, Task edit attach, Expo pickers, and the lock hook are adapters of presentation, not of session-plus-pickers and not of storage-upload; **Capture attach expand** owns expand-after-pick, collapse, strip chips, and remove — source buttons come from Attach-source chrome on presentation; chip labels call `view`; Create compose body renders it and injects stage (title + submit stay on the body); staged list stays Capture session compose values; Capture session owns Capture submit-failure copy; **Task image export** chrome lives in `@karine/task-logic/image-export-chrome` (gate, record, present table); Photos / share sheet stay delivery adapters; pending stays on the mobile adapter — not orphan identity; **Image viewer** chrome in `@karine/task-logic/image-viewer-chrome` calls it with injected Photos / share for a persisted Task image
- **Notification ingress** owns classify, one cold-start apply (intent vs open Task), and body-tap vs quick-action; it reads `@karine/types/notification-action` for the push wire; **Org entry resume** consumes that apply internally (open-Task port) and still owns destinations; the navigation hook keeps the live body-tap listener; quick action reuses Complete / Archive; ingress is not a face of Org entry
- **App link** owns HTTPS `app.karine.invalid/org/…` opens via Universal / App Links; `mapAppLinkPath` and `+native-intent` rewrite paths and mark resume intent; Front owns the well-known association files (ADR-0013)
- **Opened-Task load** is shared with web; mobile `useTask` is the adapter and returns `formRow` and `seriesHead`; **Opened-Task projection** is implementation of that load
- **Refused write** routing lives in one module, `apps/mobile/logic/refusalRouting.ts`, over the Device copy's refusal feed: each Review stack opens on it and shows the refusals it matches under its cards, and the app-wide Alert says the rest once; a stack seeds what was already refused when it opens and claims what it showed when it closes, unless another open stack still shows it
- **Task edit imprint** owns the mobile field commit: Device copy patch plus one Pending write on the create outbox (ADR-0016); leave does not wait on Convex; an edit aimed at a Create id stays until that create is accepted; `useTaskForm` is the adapter; web field save stays Convex
- **Task edit page** owns `createTaskEditPage` assemble on mobile (`useTaskEditPage`), not session+remap; persist and CTA inject via ports; **Task edit session** is implementation of that factory; the Task edit page loads; edit-form, `useTaskForm`, and `useTaskEditCta` inject platform ports
- **Image viewer** chrome lives in `@karine/task-logic/image-viewer-chrome` (open/page/dismiss, Save/Share gating); Close is leading, Save/Share trailing, chevrons may hide; it pages that host’s images in on-screen order and stops at the ends; **Save task image** / **Share task image** live there for a persisted Task image; mobile overlay is render + gesture + Photos/share I/O; **Capture attach expand** strip thumbs tap-open the same overlay, X removes, look-only
- **Capture session** owns Meaningful create compose work, Create sheet draft, one open apply (draft + baseline + form-port reset / backfill), dismiss apply, and Capture submit (reshape, staged-attachment upload via Attach storage-upload, create) on `@karine/task-logic/capture`; compose values are title, teamId, staged attachments; mobile `logic/capture/capture-session` is the thin adapter (RN fetch); Create panel and the form hook are adapters; **Capture NLP** and **Capture create-policy** live in Backend; **Capture attach expand** owns expand-after-pick, collapse, strip chips, and remove — Create compose body renders and injects stage
- **Task edit persist** owns field save, opened(Task) form-value mapping, opened-task identity, title→tagIds on `note`, note / save / scope / discard / discardRecurrence / clearDue / setHasDueDate / formSync / flush / view / bindLeave / attemptLeave / beforeRemove (live opaque implementation), autosave on the Series head and non-recurring Tasks, Recurrence-scope confirm, Recurrence-dirty Save / Discard (including Discard confirm copy and present), leave-controller lifecycle at the page-facing interface (`bindLeave` takes navigateAway / presentAlert / presentConfirm / beforeRemove; flush is persist’s), and owner-loss copy on persist `bindLeave` (Inbox fallback stays on the page); tests and adapters use this interface only; **Recurrence edit save** is the Virtual occurrence persist chrome (same as web); **Task edit leave** owns the controller implementation and hard-blocks dirty Virtual occurrence leave until Recurrence edit scope or Discard and stays an internal seam of persist, not the same session as note; adapters and tests import persist, not leave, not a leave host factory; **Task edit save** and form-value mapping sit behind persist as persist implementation, not public modules; Google-lock identity is one fact (`isGoogleLockedTask`) used by Share assemble and **Task edit CTA** flags; Convex row mapping for remaining outcome / header-trailing flags stays on **Task edit CTA** (habit row, Restore via Habits chrome view); **Task edit chrome** owns Share assemble on the page, the share-state query view, share role types, and `isGoogleLockedTask`; **Task edit CTA** owns outcome / Google-lock / header-trailing flags (`TaskEditCtaFlags`, `DateLockedAlert`), the form render plan, hide, named writes, the Restore / Done / My Done pending lock (`createTaskEditCta`), and that Convex row mapping — assemble takes ports once, named writes are zero-arg, Recurrence-dirty hide and refuse are closed over at that assemble, not re-threaded into chrome and actions; tests use this assemble for Recurrence-dirty hide, refuse, header trailing, and the render plan; pending lock tests use `createTaskEditCta`; adapters inject mutate + present, not pending getters; **Task edit actions** is the named-write implementation of Task edit CTA (Archive / delete / Unarchive / Complete / My Done / Restore / Done, including Delete confirm, destructive mutation args, unarchive plans, and Habits Done on edit) — not a sibling public file; Complete / Archive stay out of the form hook; implementation of Task edit CTA (named writes) / chrome and Habits chrome view+writes lives in `@karine/task-logic`; mobile adapters import the package; mobile and web are adapters
- **Habits chrome** owns Done toast, Undo, Habit lifecycle intent plus named writes, and the adapter-facing view (`lifecycleState` + available writes); fallback and the writes matrix are implementation of that view; overview and detail are adapters; Task edit Restore and Task edit Done go through Habits chrome via Task edit CTA (Task edit actions is the named-write implementation), not a second confirm path, a second CTA matrix, or a Recurrence-dirty fact on Habits Done; Habits Done toast is edit-surface-only; Habits Undo is detail-only
- **Create sheet draft** pairs with **Meaningful create compose work**; **Capture Latency Telemetry** measures whether presentation and focus feel immediate
- **Due date staged draft** lives on `@karine/task-logic/composer` (`createDueDateSession`, `applyDueDateOpen` / `applyDueDateDismiss` / `applyDueDateCommit`); the Due date panel is the adapter and keeps native pickers; begin-draft is implementation of open apply; **Due date picker “today”** and **Due scheduling** (Backend) share one stored instant: midnight encodes a date-only obligation

## Example dialogue

> **Dev:** “Should the nested date sheet and tag-close behavior ship for edit at the same time as create?”
> **Product:** “Ship create first; mirror shared components on edit when it falls out naturally.”

> **Dev:** “User was on Habits, switched to Messages for 15s, comes back — where do they land?”
> **Product:** “**Inbox-first resume** — Inbox with Capture open. Under 10s away, leave them where they were.” (Since raised to 15 minutes, cold start included: ADR 0005.)

> **Dev:** “They edited a Virtual occurrence and hit Back without picking this vs following — leave or modal?”
> **Product:** “Leave after flush, same as the Series head. No this-vs-following confirm. **End** stops the Series. Resume still wins.”

> **Dev:** “Tap a Capture strip thumb — remove or enlarge?”
> **Product:** “**Image viewer**. The X removes.”

> **Dev:** “Save from the task-edit chip?”
> **Product:** “Open **Image viewer**. Save and Share live there. X on the chip still removes.”

> **Dev:** “Three photos on a Task — swipe to the next, or close and tap?”
> **Product:** “**Image viewer** pages that Task’s images, on-screen order, stop at the ends.”

> **Dev:** “Close on the right, or Mac left / Windows right?”
> **Product:** “Leading. Overlay, not a window. Don’t switch by OS.”

> **Dev:** “Chrome auto-hides — including Close?”
> **Product:** “Close and Save stay. Chevrons may hide.”

> **Dev:** “Keep the priority flag on the Task row, or is the checkbox enough?”
> **Product:** “Checkbox. Priority is already on that control. No flag on the row. Same as web.”

## Flagged ambiguities

- Nested sheet primary button: product term Save — implemented on the nested due panel; reopen this if copy changes.
- Tag archive/delete vs task `tagIds` — deferred; diagnose stuck “loading…” first — see Frontend.
