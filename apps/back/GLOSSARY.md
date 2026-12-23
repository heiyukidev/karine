# Backend

Shared product glossary for karine.invalid. Clients and Convex use these terms; they do not redefine them.

## Language

### Tasks

**Task**:
The central entity. It has a title, description, status, priority, owner, team, optional **Due scheduling**, and optional **Recurrence**. Product UI treats Tasks as flat.
_Avoid_: Nesting Tasks in lists while **Subtask (disabled)** is on; treating `parentId` as live chrome.

**Subtask (disabled)**:
A parent/child Task link. Disabled across web, mobile, and MCP: no create/reparent chrome; lists flatten so every Task is a top-level row. Stored links stay so the feature can return without data loss.
_Avoid_: Clearing `parentId` as part of the disable; hiding children so they vanish; keeping nest chrome while the feature is off.

**Unarchive Task**:
The inverse of Task soft-delete (archived → active). Exposed on archived task edit in **Tasks → Archive** (web and mobile) alongside hard delete. If every Series member is archived, Unarchive restores the whole Series (confirm); otherwise it restores that row only. After Series-wide Unarchive the Series is active if Recurrence is on, or **Paused** if it was paused / off.
_Avoid_: Treating hard delete as reversible; always unarchiving an entire Series when only one Occurrence was archived; opening a new **Tracking Interval** from Tasks Archive Unarchive; Unarchive / Restore for Google Calendar–linked Tasks in this pass.

**Restore**:
Brings an archived **Habit** back as the same Habit: **Ended** if it was paused when archived, otherwise active.
_Avoid_: Series-wide **Unarchive Task**; opening a **Tracking Interval**; a new Habit identity.

**Due scheduling**:
The Task’s optional single **start** instant (stored as `dueTime`; optional `endTime` is the end). Local midnight on a calendar day is a day-level start; any other wall-clock time is a time-specific start. It is when the Task starts, not a deadline — a Task has no deadline yet (ADR-0031). UI and MCP tool descriptions say “start”. It is for planning (Today, **Review**, lists). It does not fire time-of-day push — Task nags are **Reminders**.
_Avoid_: Storing “due date” and “due time” as separate fields — UX distinguishes them from the same value; treating Due as a notify schedule; auto-creating a Reminder from Due; “due” or “deadline” in user-visible copy for this value; a second date field before the deadline concept is designed.

**Late**:
An open Task whose start is before local start of today. Replaces “Overdue” in bucket titles, chips, and Review chrome (“Late 2d”).
_Avoid_: Overdue (implies a deadline); Missed (that is **Missed Occurrence**).

**Untitled**:
The persisted title when create (or title update after **Capture NLP**) would otherwise store an empty cleaned title.
_Avoid_: Blank stored titles when create succeeds after token strip.

### Recurrence and Habits

**Recurrence**:
An RRULE on a Task that makes it repeat. It remains the model for repeating work that is not a **Habit**, including new creates after **Series to Habit migration** (sub-daily included; **Google Event** Series stay off **Habits**; off after `endAt`).
_Avoid_: Treating Recurrence as a **Habit**; retiring Recurrence when Habits ship; a Habit-tracking flag or `isEnabled`; listing Google-synced Series on Habits; clearing RRULE as the default off path.

**Habit**:
A first-class entity, separate from **Task** and from **Recurrence**. It belongs to one user in one org. It may exist with zero Tasks. It is not a List item and not a share target. It has an RRULE that selects its **calendar period**, one **Habit target**, and is marked with **Habit checks**. Lifecycle verbs are **Pause**, **Resume**, **Archive**, and **Restore**. Its name, **Habit target** and calendar period stay editable: from **Edit** on its Habits page row, or through MCP (`edit_habit`).
_Avoid_: A product alias for a Karine-owned Series; calling the Habit’s RRULE **Recurrence**; Slot, Occurrence, **Missed Occurrence**, or **Tracking Interval** as Habit words; a nested Habit document on Task.

**Habit check**:
One timestamped mark, in the user’s timezone, that the user did the **Habit** once. Its source is **Done** on the Habit, or one counting **Complete** of a Task. It counts toward the **calendar period** that contains that time until it is reversed. A reversed check stays in the history and does not count. Checks are positive only. Further checks in a period still count past the **Habit target**. **Done** stamps the current time. A check may also be placed at an earlier time in the current calendar period. A secondary action, not the primary **Done** control, adds one check to one current or past calendar period; that check’s time is the start of the period in the user timezone. A future period cannot be named. An **Ended** or archived Habit does not take new checks. A reversal of an existing check is still allowed.
_Avoid_: Occurrence; calling the check a Task **Complete**; deleting a check to undo it; a minus or avoid-habit; treating the target as a cap; making period-add the primary control; a new check on an **Ended** or archived Habit.

**Habit link**:
A many-to-many relation between one Karine-owned **Task** and one **Habit**, including a **Series**. Either side may have many, including zero. One pair has one link. The Task owner creates it, turns counting on or off, and unlinks it, and only for their own Habits in that org. Each link is counting or not, and a new link is not counting. On a **Series** the links belong to the Series identity and stay when the head advances. An **Occurrence** has none of its own. Only the Habit owner sees the link.
_Avoid_: One Habit per Task; a Habit nested on the Task; a Habit link on a Google-linked Task; a List member linking their own Habit; a **Reminder** owned by the link; per-Occurrence Habit links; showing the link to a List member or on a public link.

**Habit target**:
The count of **Habit checks** required in one **calendar period**. “Twice a day” is 2 on a daily RRULE. “Three times a week” is 3 on a weekly RRULE, on any days. “Once a month” is 1 on a monthly RRULE. The current target applies to the open calendar period only. Closed periods keep their checks and do not store a met or missed result.
_Avoid_: Reminder cadence; pinned weekdays as slots; measurable units (pages, steps); Series slots as the target; a sub-daily RRULE; rewriting closed periods when the count changes.

**Calendar period**:
The window a **Habit**’s RRULE selects, in the user’s timezone. Daily is the local day. Weekly, including a biweekly interval, is the ISO week (Monday–Sunday). Monthly is the calendar month. Monthly with interval 3 is the quarter. Yearly is the calendar year. A **Habit check** counts in the period that contains its time. Changing the RRULE does not freeze earlier windows: each check sits in the period the current RRULE assigns to its time.
_Avoid_: A separate day-or-week enum; BYDAY or a sub-daily rule as extra periods; a Sunday-start week; Series slots as periods; calling this RRULE **Recurrence**; snapshotting the old window when the RRULE changes.

**Reminder**:
A first-class prompt schedule owned by exactly one **Task** or one **Habit**, with one **Reminder cadence**; an owner may have many, including two at the same clock. A Task Reminder fires while that Task is not archived and not **Complete** (Uncomplete and **Unarchive Task** arm it again, except a **Rung Reminder**); a Habit Reminder follows **until target met**. On a **Series**, Task Reminders belong to the Series identity, and a ring belongs to the latest Slot of its local day at or before it, or to that day's first Slot when it rings ahead of them all, and stays quiet when that Slot is **Complete**. A moved Slot counts where it now sits. Only the Task Owner configures Task Reminders.
_Avoid_: **Due scheduling**; **Recurrence**; calling one ring an **Occurrence** or **Slot**; one Reminder owned by both a Task and a Habit; a Task Reminder that reads a **Habit target**; Google Calendar `legacyReminderLastSentAt`; List members editing Task Reminder schedules.

**Reminder cadence**:
When a **Reminder** rings. A Task Reminder rings once at a date and wall-clock time, and may opt in to **until done**. A Habit Reminder rings at one wall-clock time every day or on one or more weekdays. A Reminder on a **Series** Task is meant to be relative to each Occurrence's start; until that is built it keeps the Habit form. All times are in the user timezone.
_Avoid_: The Habit’s calendar-period RRULE; **Recurrence**; a day-level Reminder with no clock time; a Task Reminder that leads with weekdays; every-N-days, monthly, or a full RRULE.

**Until done**:
An opt-in on a Task **Reminder**: after its first ring, it rings again at the same clock every day, or on the weekdays the user picks, until the Task is **Complete** or archived. It is a nag, not **Recurrence**: the Task does not repeat.
_Avoid_: Reading it as a repeating Task; the default for a new Task Reminder.

**Rung Reminder**:
A one-shot Task **Reminder** whose time has passed. It never rings again and shows struck through wherever its Task is shown, including after Uncomplete and on a reopened Complete or archived Task. Moving its time into the future arms it again. An **Until done** Reminder on a Complete or archived Task is muted, not struck through, because Uncomplete arms it again.
_Avoid_: Hiding it once rung; re-firing it on Uncomplete or **Unarchive Task**.

**Until target met**:
The rule on every **Habit** **Reminder**: it fires on its **Reminder cadence** while the open **calendar period** has fewer unreversed **Habit checks** than the **Habit target**, stays quiet for the rest of that period once the count meets the target, and fires again in that period if the live count drops below the target. The next period starts the count over; an **Ended** or archived Habit does not fire, and **Resume** and **Restore** keep the same Reminders.
_Avoid_: A choosable stop on the Reminder; nag-until-handled; a Task Reminder reading a Habit target; a stored met or missed flag on the period.

**Habits**:
The org surface for **Habit** (overview plus detail). Not a Task list, and not a section of Today, Catch Up, or a List. Google-synced Series are not on Habits. After **Series to Habit migration**, Habits shows Habit rows only — leftover Series stay on Task Recurrence.
_Avoid_: Treating Habits overview as a Task list; Series slot chrome as the Habit model; listing the same Habit in more than one of active, **Ended**, or archived; a legacy Series bucket on Habits.

**Series to Habit migration**:
Forward-only cutover of eligible Karine-owned Series into **Habit**. Eligible: active with a current or future open slot, or **Paused Series** with RRULE intact; not capped (`endAt` / RRULE `UNTIL` / `COUNT`); not an **Archived Series**; not Google; not sub-daily. Missing **Tracking Intervals** does not block. Period FREQ daily / weekly / monthly / yearly (including biweekly and quarterly) migrate; `BYDAY` pins drop. Paused → Habit **Ended**. Peel creates the Habit (target 1, no check import), strips Recurrence and tracking from the live head only, and adds a non-counting **Habit link**. Deploy-gated batch, idempotent by Series root, with a short Series write freeze in the job window. Non-migrated Series leave Habits and stay Task Recurrence.
_Avoid_: A permanent dual Recurrence-as-Habit model; lazy or dual-read cutover; importing Occurrences as Habit checks; rewriting sub-daily into daily target N; inventing Reminders here; moving Tracking Intervals onto Habit.

**Pause**:
Temporary stop on a **Habit**. The Habit stays itself, check history stays, and it does not take new checks until **Resume**. Chrome for this write is **End**. An archived Habit does not take checks until **Restore**.
_Avoid_: Clearing Recurrence; deleting check history; Archive.

**Ended**:
A paused **Habit**. Distinct from an archived Habit.
_Avoid_: A capped Series; merging Ended and archived into one inactive bucket.

**Resume**:
The inverse of **Pause** on a **Habit**. The same Habit continues. Chrome label **Resume**.
_Avoid_: Re-enable; Re-attach recurrence.

**Paused Series**:
A Karine-owned Series whose Recurrence is off while RRULE and Series membership remain. Slot generation stops; history stays on the same Series. Pause and Re-enable are dedicated writes, not Task update. Task edit **End** pauses that Series. Task edit may attach Recurrence or change the RRULE on an active Series; it must not Pause via Update or clear RRULE.
_Avoid_: Habit `isEnabled`; clearing Recurrence as the default off path; Pausing via Task update; counting **Missed Occurrences** inside a pause gap; hiding End on Task edit so Series Pause exists only on Habits.

**Archived Series**:
A Series with no non-archived member left. Archive of the current open slot peels a new live head (same Series continues); only this-and-following or Archive of a Paused Series makes an Archived Series. Active / Paused / Archived each show a Series at most once.
_Avoid_: Listing a Series as Archived when only one Occurrence was archived and a live member remains.

**Tracking Interval**:
A half-open time range on a Karine-owned Series during which uncompleted closed slots count as **Missed Occurrences**. First attach opens `[attachTime, ∞)`. Pausing a Series sets **Tracking End**; Re-enable opens a new interval. Uncompleted slots outside all intervals are not misses.
_Avoid_: A lone Series-wide Tracking Start that cannot express pause gaps; backfilling a guilt month before a new interval.

**Tracking Start**:
The start bound of a **Tracking Interval**. Colloquial shorthand for when miss-counting began for this stretch.
_Avoid_: Assuming one Tracking Start per Series for its whole life; Habit Tracking Start; a leftover Series-wide Tracking Start scalar beside **Tracking Intervals**.

**Tracking End**:
The end bound of a **Tracking Interval** (exclusive). Set when the Series is Paused. Absent on the current open interval.
_Avoid_: Using Tracking End to mean Series deletion or archive.

**Schedule History**:
Outcomes already recorded on a Series. Changing Recurrence on the series head mutates the same Series; future slots use the new rule; past completed and **Missed Occurrences** are not recomputed. Explicit this-and-following **splits**; explicit single-occurrence edit **detaches**. Holiday off is a **Paused Series**, not a rule change.
_Avoid_: Rewriting old slots when the schedule changes; starting a new Series on every head RRULE edit; automatic Series rejoin; using **Skip Before** to hide misses.

**Slot**:
The scheduled coordinate of a Recurrence — Series plus timestamp. It exists whether an **Occurrence** is still future, pending, missed, excepted, Virtual, or Materialized. Generation, **Exception Occurrences**, and completion windows talk about Slots.
_Avoid_: Treating Slot as a persisted Task; Missed Slot (say **Missed Occurrence**); using Slot when Virtual vs Materialized or a write is in play.

**Missed Occurrence**:
A scheduled **Occurrence** of a Karine-owned Series whose local completion window has ended with no completion, inside a **Tracking Interval**. Informal speech may say “skipped”; domain language does not. Daily: pending until that local day ends. Weekly / biweekly: pending until that local ISO week ends. Monthly or coarser: pending until that local calendar period ends. Sub-daily: pending until the next scheduled slot’s start. Retroactive complete of a missed slot is allowed.
_Avoid_: Requiring an explicit missed record; one outcome per local day on a sub-daily rule; opening multiple overdue sub-daily cards in Catch Up; Missed Habit Slot or Skipped as domain terms.

**Pending slot**:
A **Slot** whose local completion window has started and not yet ended, with no completion yet. Day-or-coarser windows start at local start of the scheduled calendar day. Sub-daily windows start at the exact scheduled instant. Future Slots (window not started) are not pending.
_Avoid_: Painting tomorrow as pending-yellow; counting future slots as pending; early-completing a future slot from the calendar in v1; treating Monday as pending for a weekly Wednesday slot before Wednesday starts.

**Current open slot**:
Catch Up / planning name for the single **Occurrence** a Karine-owned Series may surface: the latest **Slot** whose completion window is still open. Older closed Slots are history only.
_Avoid_: Emitting every overdue virtual as its own planning card; surfacing next week’s weekly slot before its scheduled local day.

**Habits overview strip**:
Series-slot history chrome: about the last 14 scheduled slots inside **Tracking Intervals**, plus the current open slot when pending. In-interval uncompleted past slots are **Missed Occurrences**, never omitted empties. A **Habit** is not this strip.
_Avoid_: Filling the strip with pre-interval completions so it reads as all Done; showing pause-gap empties as misses; calendar semantics that disagree with the strip; using the strip as **Habit check** history.

**Undo**:
On a **Habit**, reverses one **Habit check**. The check stays in the history and stops counting. It does not **Pause**, **Archive**, or **Uncomplete** a Task. With no check specified, it reverses the latest check in the current **calendar period**; a check in another period is reversed only when that check is specified. On a Series, reverses a completed scheduled slot so it is no longer Done. The slot returns to pending or **Missed Occurrence** by its local window — never an omitted calendar cell. Undoing does not open a **Tracking Interval**.
_Avoid_: Treating Undo as archive of the day; deleting the check; a Clear CTA (use Undo); a bare Undo that reaches into another calendar period.

**Occurrence**:
The actable instance at a **Slot**. A **Virtual occurrence** is computed at query time from the live Series head; identity is Series root plus slot timestamp. A **Materialized occurrence** is persisted when that Slot is completed, rescheduled, archived, or individually modified. Writes on a Virtual occurrence apply through the live Series head.
_Avoid_: Virtual instance; treating Occurrence as a synonym for Slot; treating the synthetic id’s base as the row to mutate; stamping cards with the live head id.

**Series**:
The set of Tasks linked by the original Series Task. One active recurring Task is the **Series head**; Virtual occurrences generate from it. Completing the current open slot may persist a new head; the original Series identity stays.
_Avoid_: Template as a glossary term for the series head.

**Exception Occurrence**:
An exact occurrence slot excluded from generation, stored as that slot’s due-time timestamp. Prefer this for this-occurrence delete, complete, or detach. When an occurrence is materialized, its source slot is also excepted so the head does not duplicate it. This-and-following archive or delete includes the pivot slot, then caps the Series.
_Avoid_: Ending the Series before the pivot while leaving that slot active; Consume as a named Occurrence write; Exception Date as a live glossary term.

**Skip Before**:
Removed. The old series-wide watermark is gone; **current open slot** expansion and **Exception Occurrences** own suppression.
_Avoid_: Reintroducing a series-wide virtual watermark; using suppression fields to erase **Missed Occurrences**.

**Materialize**:
Persist this **Slot** as a Materialized occurrence. The Slot action is the same as **Peel**; Complete or Archive of a Virtual occurrence, a non-current Slot, or a stale dated member excepts the Slot on the live head and the live head stays.
_Avoid_: Calling peel or detach consume; treating Materialize as a different action on the Slot from Peel.

**Peel**:
**Materialize** of the **current open slot** / current live head: that Slot’s head row becomes the Materialized occurrence, and a new live head is minted if a later Slot exists. Archive peels only the Karine current live head; Complete peel may run for any active Recurrence.
_Avoid_: Cloning Series-lifecycle writes onto Virtual occurrence ids; a peel-only helper bag that leaves Pause elsewhere; treating Peel as a second Slot action besides Materialize.

**Detach**:
Single-occurrence Update: Exception Occurrence plus an inactive member. That Task receives a copy of the Series **Habit links**. Google Event detach is an adapter beside it, not a second product write.
_Avoid_: Detaching a Google occurrence slot from Karine lists; leaving the detached Task on the Series **Habit links**.

**Split**:
This-and-following Update: old Series capped immediately before the pivot; new Series starts at the pivot with no inherited Exception Occurrences. **Habit links** are copied onto the new Series, and the capped Series keeps its own copy.
_Avoid_: Ending the Series before the pivot while leaving that slot active; sharing one **Habit link** row across both Series.

**Reverse-peel**:
Uncomplete of a peeled head, restoring the previous live head on the same Series.

**Done**:
On a **Habit**, the primary control that writes one **Habit check** at the current time, still available past the **Habit target**. Catch Up’s Done label is Task **Complete**, a different write.
_Avoid_: Using Habit Done to complete a Series slot; a Habits-named Complete mutation; Mark Skipped.

### Review

**Review**:
A card-by-card pass over things that need a decision, in one of three **Review kinds**. Every Review is reachable at any time; the user’s clock only decides which kind is **in season** (emphasized, sorted first, badged). Collections are excluded. Locked by ADR-0032.
_Avoid_: Hiding a Review outside its time; three bespoke triage flows; a Habit card outside the Weekly review.

**Review kind**:
**Start the day** (the existing **Catch Up**: Late and today Tasks), **Close out** (open Tasks starting today plus Late Tasks not decided on today), **Weekly review** (sections: No date, Stale Lists, Missed Habit targets, **Paused Series**). Each has a user-set time: 09:00, 17:00, Friday 17:00 by default.
_Avoid_: Morning / Evening / Week as UI names; Catch Up as a UI name.

**Review Decision**:
The shared decision vocabulary: `today`, `tomorrow`, `pick date`, `clear date`, `keep`, `delay`, `done`, `archive`. Each kind offers a subset: Start the day `today`, `delay`, `done`, `archive`; Close out `tomorrow`, `pick date`, `keep`, `done`, `archive`, skip; Weekly review its sections' sets (`clear date` only there). A Series card never moves its start; in Close out it takes only `done` or skip of the **current open slot**. Every surface reads one card's decisions from `@karine/task-logic/review-card`. Weekly review non-Task cards: Stale List → open / archive / mark as collection / keep; Habit → keep / lower target / end; Paused Series → resume / archive / keep. Owner or assignee may take every decision; anyone else only `keep`, `done` (my-Done), `delay`. **Catch Up Decision** is the Start the day subset.
_Avoid_: A Review moving a teammate’s Task; Delay that changes the start.

**Review completion**:
Per-user, per-kind server record of the last finish or dismiss. A kind completed in its current period (today, or this week for Weekly review, Monday first) is not in season on any device. Otherwise it is in season once its time has passed in that period. Finishing a stack and **End review** always record it. Leaving a Review any other way (back, another kind, another page, closing or reloading the web tab) records a dismissal only for a kind in season; a peek before its time records nothing (`shouldRecordLeaveDismissal` in `@karine/task-logic/review-season`).
_Avoid_: Client-only completion; treating dismiss as “not done”; a peek before the Review time silencing that day's Review.

**Catch Up**:
Code and docs alias of the **Start the day** Review kind; not a UI name. A triage surface for tasks that need attention: overdue and due-today items, card by card. Cards are origin Tasks on accessible Lists (persisted or Virtual **current open slot**). A **Habit** is never a card, and a shortfall against the **Habit target** does not create one. A **Habit link** does not admit, hide, or decorate the Task. List name on a card is render chrome, not a Task field. Tasks without a due date are not shown here. Recurrence never shows an overdue backlog — only the **current open slot**. **Google Event** Series are not expanded into Virtual cards. v1 is live task truth, not an event log.
_Avoid_: A Catch Up-specific Task type; a behind-target Habit card; Habit name or period count on the card; a Habit link that invents a due date; shipping List name as a Task field; collapsed “missed Nx” overdue Recurrence cards; Done-peeling through a Recurrence backlog; treating an empty Catch Up as “all of today’s work is complete”; owner-only Catch Up on Lists the user can access.

**Catch Up Decision**:
One of the 4D actions on a Catch Up attention item: Do, Delay, Done, or Delete. Chrome labels: **Today**, **Delay**, **Done**, **Archive**. Archive and Done do not confirm. Do remains visible for due-today items; when the item is already due today, Do acknowledges it without changing its due date.
_Avoid_: Renaming Catch Up’s Done to Complete; using Delete as the user-visible Catch Up label.

**Catch Up Attention State**:
Per-user attention metadata that hides or acknowledges a Task in that user’s Catch Up without changing the Task’s due date. At most one active state per user and attention target; latest decision wins. Done and Delete do not create it — completion and archive remove items through task truth. Do always creates it until tomorrow’s **Start the day** time (09:00 by default) in the user’s local timezone. Delay is a snooze until that same window by default.
_Avoid_: Using Delay to mean changing due time; creating attention state by viewing or editing a task elsewhere.

### Lists, tags, capture

**Team** (aka **List**):
An organizational unit that owns Tasks. Access is team-scoped. In user-facing language a Team is a List — personal buckets as well as collaborative groups. A household container is still a List; named fixtures live on the Task title / description.
_Avoid_: Default team or home list as product language for **Inbox**; House / Dwelling / Room as entities; a House List type.

**List kind**:
`tasks` (default) or **Collection**, set on the List by its owner and shared by every member. A Collection holds items, not work (movies, books): it is excluded from every **Review** and from the web Home Next up line. **Inbox** is always `tasks` (ADR-0033).
_Avoid_: A per-user collection flag; auto-detecting collections.

**List last activity**:
Time of the latest Task write on a List (create, edit, complete, archive, move in or out — a move stamps both Lists), stamped by **Task write**. A `tasks` List is stale in the Weekly review after 14 days without activity.
_Avoid_: Deriving staleness by scanning a List’s Tasks.

**Inbox**:
The org’s non-deletable List. Default create target for web Home, mobile Capture, and Raycast Quick capture.
_Avoid_: Capturing into last-used List without an explicit picker.

**Tag**:
A label attached to Tasks for filtering. Compose uses all Tags the user may attach, not filtered by the selected List. Compose does not mint Tags from free `#…` text; only existing Tags resolve. Titles have no whitespace; resolution is case-insensitive and unique. On create and title update, resolvable `#` tokens are stripped from the stored title and attached — including MCP.
_Avoid_: Minting tags from unknown `#` or bare names; a team vs user tag model until product revisits it.

**Capture NLP**:
Deterministic title parsing on **Task write create** — not an LLM. v1 tokens: `!high` / `!medium` / `!low`; day-level due phrases in the given timezone; recurrence phrases; `#` tags via unique catalog match. Recognized tokens are stripped from the stored title. Recurrence without a due phrase also sets day-level due today. Empty cleaned title persists as **Untitled**. Clients keep skip vs create chrome; the create payload is the raw compose title plus timezone. Raycast and MCP do not parse locally. Google Event create (`taskWriteOrigin: google_sync`) skips Capture NLP. Explicit create args merge over NLP (same spirit as tag merge). Without timezone, due/recurrence phrases are not parsed; tags, Untitled, and priority still apply. Does not create a **Habit**, a **Reminder**, or a **Habit link**.
_Avoid_: Ask anything; calling capture submit parsing AI; clock times in v1; Habit or Reminder tokens; parsing titles in Raycast or MCP clients; running Capture NLP on Google Event titles.

**Capture create-policy**:
The shared create gate for skip vs create, **Untitled**, and optional view defaults (for example list-scoped due/tags). Skip chrome stays on the client. The create payload is the raw compose title plus timezone; **Task write create** owns NLP. Capture compose stays **Task-shaped** (ADR-0030).
_Avoid_: Re-implementing skip/create or Untitled rules per surface; stripping NLP tokens from the create title on the client; Habit create from Capture.

**Create shape**:
One write that may produce a **Task** and/or a **Habit** and/or **Reminder**(s) and/or one **Habit link**. Capture compose, **Capture NLP**, Raycast, and MCP are Task-shaped only (Task ± priority ± Due ± Recurrence ± tags). A **Habit**, its **Reminder**(s) and its **Habit link**s are made from the Habits page and Task-edit chrome. Task Reminder create lives on Task-edit **Notify**.
_Avoid_: Orphan Reminder; one Reminder on both Habit and Task; counting on at create; Habit create from Capture; treating Task Recurrence create as a Habit shape.

### External sources

**External Task Source**:
An integration that creates or updates Tasks from an external system. A Task may be linked to at most one. Source-specific metadata lives on the source side of the relation, not embedded in the Task.
Sources: **Google Event**.

**Connected Account**:
A user’s authorized link to an external provider. Distinct from **External Task Source**: this is the auth link; an External Task Source is the Task-mapping seam that may use it.
_Avoid_: Integration connection; OAuth account.

**Google Event**:
The first External Task Source — a Task linked to a Google Calendar event. Provider access goes through a **Connected Account**. Google-linked Series are not on Habits. Planning lists, Catch Up, and due notifications show the persisted Google-linked Task only — no Virtual occurrence expansion. Google-linked archived Tasks do not expose Unarchive Task or Restore in this pass.
_Avoid_: Expanding Google Series into Virtual occurrence cards; completing or detaching a Google occurrence slot from Karine lists; a second External Task Source OAuth beside **Connected Account**.

**Google Event → Task mapping**:
`google-sync-domain` owns the Google Event fetch payload (`GoogleEvent`, `GoogleTime`) and the Event→Task patch (`buildGoogleEventTaskPatch`) and create (`buildGoogleEventTaskCreate`), plus Event→status (`getTaskStatusFromEvent`: cancelled or attendee decline → archived, past-due → completed), RRULE extract (`extractRRule`), and Recurrence canonical (`buildRecurrenceCanonical`). Title, due/end, Recurrence `isActive` via `googleSyncPreservedIsActive`, cancelled-series archive trigger, googleEvent merge, completed-status preserve when due shifts more than 1h. Google Event identity (`getOriginalEventId`) lives on `@karine/types/google-event`. Convex `googleEventIdentity` is the persist-side match (`findByGoogleEventInner`, `matchesCalendarIdentity`); it imports that original-id helper and does not map Event fields. Effect `google-sync-db.ts` is the live persist adapter (tests hit `syncWithDBE`). `syncWithDBE` fails the Effect on persist miss (unavailable lookup, null create, null update, no team, failed owner repair); null/skip remains only for intentional skip (domain skip, no next occurrence). `google-sync-events` is the Event sync module: Connected Account lookups, SyncUser, token page / QStash fan-out (`syncEventsWithGoogleEventE`). `google-api` is the Google fetch adapter (`getEventByIdE` takes a Connected Account). Ingress owns Connected Account link URL, QStash signature verify, OAuth callback, and Connected Account upsert. Intake owns webhook accept and the QStash hops (verify + work) into `syncEventsWithGoogleEventE` / `syncWithDBE`; its Effect interface fails tagged errors (missing user/calendar, QStash, Google, persist, signature). HTTP `/google-events` and `/integrations/calendar` stay shallow adapters in one module (`googleEvents.router.ts`, two Express mounts so watch/QStash URLs stay on `/integrations/calendar`). HTTP adapter maps tagged fails (QStash hops: signature 401/403, persist 5xx; Google webhook AlwaysOk). QStash hops use `handleEffectRoute` so intake Effect fail is retryable. Settings list/patch/resync live on `google-events-settings`; the developer gate for resync is on the HTTP adapter. After OAuth link, calendar watch is requested through `GoogleBackgroundSync.requestWatch`; after Settings re-enable (`isSyncActive` false→true), Event sync is requested through `requestEventSync`. Live forks; tests record the request. Developer resync still awaits `syncEventsWithGoogleEventE`. Calendar watch owns discovery. The leftover imperative twins, `google-events-oauth`, `google-helpers`, `google-lookups`, and the `entities/Calendar/GoogleEvent` DTO are gone. This patch policy has one consumer — the `apps/back` Effect pipeline; Convex `lib/googleTaskSync.ts` only persists already-shaped Tasks and re-exports identity matching, it never evaluates Event→Task field policy. Locked by ADR-0018.
_Avoid_: Assembling the Event→Task patch, create, status, RRULE, or canonical blob in each HTTP pipeline; copying the instance-suffix regex into Convex; extracting a shared Event→Task package while `apps/back` is the only consumer (hypothetical seam); a second persist stack beside `syncWithDBE`; a second lookups/connect/watch/oauth module beside ingress + Event sync; swallowing intake Effect failures into void; treating persist miss as null success; putting the developer resync gate back on Settings; a GoogleEvent entity DTO beside domain; QStash verify as Express middleware beside intake; AlwaysOk on QStash hops; awaiting Google on OAuth callback or Settings re-enable.

**Owner**:
The User who created or is assigned a Task.

### Sharing

**Contact**:
A one-way, person-to-person relationship (inviter → invitee by email). Add by email; invite email always; explicit accept required. Refuse notifies the inviter and starts a 30-day re-invite cooldown; remove Contact revokes Task membership shares and Contact List share memberships to them. Share targets are accepted Contacts only. Managed on user-global Settings, not Tasks nav.
_Avoid_: Mutual Contacts; autocomplete add; treating Contacts as a CRM or address-book sync; Contacts as a Tasks-tab destination.

**Contact List share**:
Sharing a List to an accepted Contact who is already in that List’s org adds them as a Team member (not owner). Owners only. Access is Team membership, backed by a List share grant for provenance. Unshare drops the grant and removes member only when that grant added them; never strips owner. Orthogonal to **Public List link** and to per-Task **Task membership**.
_Avoid_: Auto-adding the Contact to the org; granting owner via share; a List Shared Inbox; treating Dashboard as the share target; share-time recipient notification blasts in v1.

**Task membership**:
An additive recipient row granting a user access to a Task outside (or in addition to) origin List membership. Origin stays on the Task’s owner and List. Null placement is **Shared Inbox**; non-null is placed on that List. Includes per-recipient **Delegate my-Done**. Same-List share still creates a membership. Reparent leaves memberships sticky.
_Avoid_: Replacing origin List with membership-only access for the owner; making Shared Inbox a real List; recomputing share sets from the new parent on reparent.

**Shared Inbox**:
User-global filter of Tasks held via **Task membership** with no placement. Tasks drawer item after Inbox, same content in every org shell. Place moves the row onto a List; it then follows that List’s Today / Catch Up rules.
_Avoid_: Treating Shared Inbox as an org-scoped List; a top-level Memory-style route; routing List shares through Shared Inbox.

**Delegate my-Done**:
Per-recipient completion signal on a **Task membership** — not Task Complete, not Habits Done. Owner sees N/M on task edit when M ≥ 1. Recipient control is **My Done**.
_Avoid_: Auto-completing the Task at M/M; conflating my-Done with Complete or Habits Done; stretching my-Done onto **Contact List share** or List members.

**List member Complete**:
Complete / Uncomplete / Undo of an origin Task or Occurrence by a List member. Habits Done is this write. Distinct from **Delegate my-Done**. Archive, Delete, Pause / Re-enable / Restore, and share stay owner.
_Avoid_: Stretching Delegate my-Done onto Contact List share; granting owner via share; a House List type; full List-member write.

**List-member Complete notify**:
Push (email fallback if no tokens) to every other List member when **List member Complete** / Uncomplete / Undo fires. Immediate. Distinct from **shareUpdateChannel** and from **List-member due notify**.
_Avoid_: Folding into shareUpdateChannel; a List-share channel preference; a House-only notify type; notifying the actor; notifying Task-membership Complete; the 10-minute share-update digest; conflating with retired **List-member due notify**.

**List-member due notify**:
Retired. Time-of-day Task nags are **Reminder notify**. Due no longer fires push.
_Avoid_: Reviving due cron sends alongside Reminders; treating Due as a nag.

**Reminder notify**:
Time-of-day push (email fallback if no tokens) when a Task or Habit **Reminder** fires. A Task Reminder goes to every List member union Owner — not Task-membership recipients. Fire time is the Owner’s timezone. Only the Owner configures Task Reminders. Every Reminder on that Task uses the same audience. Two Reminders at the same clock send two pushes. Mark Done for every recipient; Archive only for Owner. On a **Series**, Reminders belong to the Series identity. Habit Reminder fire stays owner-scoped (Habit is not a share target). Distinct from **shareUpdateChannel** and from **List-member Complete notify**.
_Avoid_: Folding into shareUpdateChannel; firing from Due; Task-membership Reminder fan-out; per-Reminder audience chrome; List members editing Reminder schedules; Archive quick action for non-Owner; Habit Reminder List fan-out in v1.

**Notify** (Task edit):
Chrome that opens Reminder create. With a time-specific Due it prefills a one-shot Reminder at that exact instant. Day-level Due or no Due opens a blank Reminder create. Never auto-saves. At Reminder cutover, a one-time Task-edit banner explains that Due no longer pings and offers this CTA.
_Avoid_: Auto-creating a Reminder from Due; prefilling 09:00 for day-level Due.

**shareUpdateChannel**:
User preference for owner notify on shared-Task edits: push, email, or both; default push. Lives on Settings with Contacts. Debounced quiet period; payload is title plus type/count summary plus deep link — no description diffs.
_Avoid_: Embedding this only inside a single Task; free-text diffs in notify payloads; folding **List-member Complete notify** or **Reminder notify** into this channel.

**Public Task link**:
An owner-toggled, unauthenticated read of a Task at `/p/:token`. Fields: title, description, tags, Due scheduling only. Remint token on re-enable; disable invalidates. Always noindex, nofollow. Off / reminted / unknown tokens share one anonymous empty state. Mobile opens the https URL in the system browser.
_Avoid_: Exposing creator, team, org, or attachments; indexing or rich unfurl without a separate infra decision; distinguishing invalid-token cases in UI; App Links into the mobile app without an explicit decision.

**Public List link**:
An owner-toggled, unauthenticated read of a List at `/l/:token`. Owners only. Shows the List name plus origin active Tasks with the same field allowlist as **Public Task link** — no virtual Occurrence expansion, no placed memberships. Orthogonal to per-Task Public Task link and to Contact List share. Mobile opens the https URL in the system browser.
_Avoid_: Exposing members or org; a Dashboard public link; requiring each Task to be individually public; reusing `/p/:token` for Lists.

## Relationships

- A **Connected Account** may power zero or more **External Task Sources**
- A **Google Event** belongs to at most one **Task**; a **Task** links to at most one **External Task Source**
- Calendar sync is the **Connected Account** path for Google
- A **Habit** has an RRULE that selects its **calendar period**, one **Habit target**, and zero or more **Habit checks**; **Done** on Habits records a **Habit check**
- A **Habit link** joins one Karine-owned **Task** (including a **Series**) and one **Habit**; either side may have many, including zero. One pair has one link. The Task owner creates it, and only to their own Habits in that org. A Google-linked Task has no **Habit link**. On a **Series** the links belong to the Series identity and stay when the head advances
- A counting **Complete** writes one **Habit check** at that instant on each linked **Habit** that can take checks. The check’s source is that **Complete**. **List member Complete** and an **Occurrence** Complete do this for the owner's Habits. **Done** on the Habit writes a separate check whose source is that **Done**. Turning counting on backfills the Task’s **Complete**s inside the Habit history, once per Complete instant, and never revives a reversed check. A later **Complete** writes a new check
- **Uncomplete**, including a List member Uncomplete and Series **Undo** of that slot, reverses every check sourced from that **Complete**. The checks stay in the history. This still happens after unlink, after counting is turned off, and on an **Ended** or archived Habit. **Undo** on a Habit reverses one check and leaves the Task **Complete**
- Unlink, turning counting off, archive of either side, and hard delete of the Task leave the checks and their history
- **Split** copies **Habit links** onto the new Series; the capped Series keeps its own. **Detach** copies them onto that Task. Attaching **Recurrence** keeps the Task’s links on the new Series. Later edits on one side stay there.
- A **Habit link** is visible only to the Habit owner. **Public Task link** and **Public List link** omit it. A List member **Complete** still writes the owner’s **Habit check**
- A **Reminder** has exactly one owner, a **Task** or a **Habit**, and one **Reminder cadence**; every Habit Reminder is **until target met**
- **Due scheduling** does not fire push; Task time-of-day nags are **Reminder notify** (ADR-0026). Never auto-create a Reminder from Due; **Notify** prefills only
- Task **Reminder notify** fans out to List members ∪ Owner in the Owner’s timezone; Owner configures; Habit Reminder stays owner-only (ADR-0027)
- Optional Google event → Reminder import is off by default per **Connected Account**; mapping deferred
- **Restore** returns an archived **Habit**; **Unarchive Task** returns an archived Task or Series and does not open a **Tracking Interval**
- **List member Complete** is **Complete** on a shared List; **Delegate my-Done** is not
- **List-member Complete notify** is List-membership push, not **shareUpdateChannel**. **List-member due notify** is retired
- A **Slot** is Series + timestamp; an **Occurrence** is the actable instance at that Slot (Virtual or Materialized)
- **Peel** is **Materialize** of the live-head Slot plus Series-head advance; the Slot action is the same
- **Catch Up** shows at most the **current open slot** of a Karine-owned Series; **Missed Occurrences** are Series history
- A **Habit** never appears on **Catch Up**. A shortfall against the **Habit target** does not create a card. A linked Task appears only under that Task’s own Catch Up rules, and the card does not show the Habit. **Done** on the card is **Complete**
- **Series to Habit migration** peels eligible Karine Series into Habit once; leftover Series are Task Recurrence only (ADR-0025)
- **Recurrence** remains on Task for repeating work that is not a Habit, including new creates after the peel (ADR-0029)
- **Create shape**: Capture / Raycast / MCP stay Task-shaped; Notify creates Task Reminders (ADR-0030)
- **MCP** lives on Convex, not on this HTTP app
- Product analytics contract lives in [Frontend](../front/GLOSSARY.md)

## Example dialogue

> **Dev:** “Is a Habit a Series?”
> **Product:** “No. A **Habit** is its own entity, with a **Habit target** and **Habit checks**. **Series**, **Slot**, and **Occurrence** stay the language of Task **Recurrence**.”

> **Dev:** “User hits End on a Habit.”
> **Product:** “**Pause**. Chrome says **End**, and the Habit is **Ended**. **Resume** continues the same Habit. **Archive** hides it; **Restore** brings that same Habit back.”

> **Dev:** “User turned recurrence off from Task edit — Pause or clear?”
> **Product:** “**Pause** of that **Paused Series**. Dedicated write labeled **End** on Task edit. Task update must not Pause.”

> **Dev:** “Gym is 2 per week and they tap Done twice on Tuesday.”
> **Product:** “Two **Habit checks** in this ISO week. The weekly RRULE selects that **calendar period**. Wednesday is not a slot. **Done** stamps now. The overflow action can add one check to a current or past period.”

> **Dev:** “Same gym, daily 8:00 reminder. Monday and Tuesday are checked, then they Undo Tuesday.”
> **Product:** “That **Reminder** is owned by the Habit. **Reminder cadence** is every day at 8:00. **Until target met** reads the live check count: Wednesday 8:00 stays quiet at 2/2, and fires if Tuesday is undone before that ring. The weekly RRULE is the calendar period, not the cadence.”

> **Dev:** “Pack gym bag is a Task on that Habit, due tonight, with a 5pm ping.”
> **Product:** “A second **Reminder**, owned by the Task. It fires at 17:00 on its cadence while the Task is not **Complete**. It does not read the Habit target. **Due scheduling** stays the due instant. That **Habit link** is not counting, so Completing the bag writes no **Habit check**.”

> **Dev:** “The housemate Completes ‘Go to the gym’ on the shared House List. That link counts on the owner’s Gym.”
> **Product:** “**List member Complete** writes one **Habit check** on the owner’s Gym. The Habit stays private. **Uncomplete** removes that check. **Undo** on the Habit removes the check and leaves the Task **Complete**.”

> **Dev:** “They unlink Diet after ‘Buy protein’ already checked it.”
> **Product:** “The Diet **Habit check** stays. The **Habit link** is gone. **Uncomplete** still removes that check, because it stays tied to the **Complete** that wrote it.”

> **Dev:** “Daily ‘Go to the gym’ counts on Gym. Monday is Completed and the head advances.”
> **Product:** “The **Habit links** belong to the Series. Tuesday uses those same links. Monday’s checks stay tied to Monday’s **Complete**.”

> **Dev:** “They Split the Series at next week, and Detach one Tuesday.”
> **Product:** “**Split** copies the **Habit links** onto the new Series. The capped Series keeps its own. **Detach** copies them onto that Task. Editing one side leaves the others as they are.”

> **Dev:** “The housemate opens that Task on the House List. A public link points at it too.”
> **Product:** “They can **Complete** it, and that writes the owner’s **Habit check**. They do not see the **Habit link**. **Public Task link** and **Public List link** omit it.”

> **Dev:** “Catch Up for a daily Series with three missed days?”
> **Product:** “Only the **current open slot**. Misses are **Missed Occurrences**, not extra Catch Up cards.”

> **Dev:** “Gym is a Habit, target 1 a day, no Task. Yesterday has no check. Where is it on Catch Up?”
> **Product:** “Nowhere. The **Reminder** nags. A card appears when a linked Task is overdue or due today, and that card is the Task. **Done** there is **Complete**.”

> **Dev:** “Cutover: daily Series ‘Water plants’, Paused, no tracking — Habit?”
> **Product:** “Yes. **Series to Habit migration**: Habit **Ended**, target 1, no check import. Live head loses Recurrence; non-counting **Habit link**. Hourly Series and capped Series stay Task Recurrence and leave Habits.”

> **Dev:** “Task due at 5pm — still get List-member due notify?”
> **Product:** “No. Due is planning only. Add a **Reminder** (or tap **Notify** to prefill 17:00 every day). That push is **Reminder notify**.”

> **Dev:** “Peel vs Materialize — different actions on the slot?”
> **Product:** “No. Both **Materialize** the **Slot**. **Peel** is when that Slot is the live head, so the generator is retired and a new head is minted if a later Slot exists.”

> **Dev:** “Sam Completes bins on the House List Alex owns — my-Done?”
> **Product:** “**List member Complete**. **Delegate my-Done** stays Task membership.”

> **Dev:** “Reminder at 7pm on the House List Task — only Alex’s phone?”
> **Product:** “**Reminder notify**: every List member union Owner, in Alex’s timezone. Mark Done for Sam; Archive only for Alex. Sam does not edit the Reminder. Due alone does not ping.”

> **Dev:** “Pay rent on the 1st — a Habit?”
> **Product:** “**Recurrence** on a Task. A gym quota is a **Habit**. The peel does not retire Series.”

> **Dev:** “User Capture-types ‘gym habit every day’ — Habit?”
> **Product:** “No. Capture stays Task-shaped (**Create shape**). That line is a Task, maybe with Recurrence. Habit (+ Reminder, + linked Task) is Habits / Task-edit chrome.”

## Flagged ambiguities

- Tag archive/delete vs task `tagIds` (keep and show archived vs scrub) — deferred; see [Frontend](../front/GLOSSARY.md).
