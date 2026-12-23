# Frontend

Web client language and chrome. Shared product terms live in [Backend](../back/GLOSSARY.md). MCP lives in [Convex](../convex/GLOSSARY.md). This file also owns the product analytics contract for all surfaces.

## Language

Karine is Tasks and Habits. The Assistant, its Conversations, Routines, Mail triage and the paperwork letter scan were removed (KRN-1), and so was the Board with its Panels (KRN-4, ADR 0018): the web is the list view, and nothing on the web talks to an AI.

### First screen

**First screen (v1 platform split)**:
Web and mobile do not share one first-screen concept. Web gets **Home**; mobile stays Inbox-centric with Capture forced open.
_Avoid_: Calling post-login Inbox home; treating mobile Capture-on-Inbox and web Home as the same surface.

**Home**:
The org Home surface: a capture-first composer at `/org/:orgId/home`, labeled Home in the sidebar, where every signed-in User lands. Above the composer: at most one **Next up** line, else the brand hero. The composer is title-only in v1; structured fields come from **Capture NLP** on submit. Submit creates a Task on Inbox, clears the input, shows a short toast, and opens the task composer for that task. **Inbox** remains the non-deletable list, opened deliberately.
_Avoid_: Chat home; treating Inbox as the web home; creating Home tasks into an arbitrary last-used List; a task list or persistent thread on Home in v1; due/priority chips on Home in v1; leaving a new task on Home with only a toast; Review prompts on Home; a mode toggle on Home.

**Next up**:
One line above the Home composer: the single most urgent open Task (owned or assigned, this Org, not on a Collection). Ranking, first match wins: time-specific start within 2 hours; **Late**; starting today (time-specific before day-level); priority; oldest. Shows title, one muted reason (“Late 2d”, “starts 15:00”, “today”), and a Done checkbox; title opens the Task; Done advances the line. No candidate → brand hero, no message. Ranking is a pure function on `@karine/task-logic` (ADR 0014).
_Avoid_: More than one Task on Home; chips; ranking in the view.

**Sidebar create-task modal**:
Explicit list-targeted create. Title-only with the same **Capture NLP** on submit — not a rich due/tags form — then open the task composer for the new task on that List.

### Toasts

**Toast**:
A short notice at the bottom right of the window. Toasts deck: the newest in front, at most three visible, older ones tucked behind and fanned out on hover. Toasts never merge, since each button is one click. A plain notice stays 4 seconds; one with a button, and a Task, List or Contact invite arriving from someone else, stays 8; hovering or focusing the stack pauses them, and each has a close. These stay until acted on or dismissed: a failed write ("Couldn't save _Call mom_ · Retry"), a Reminder firing ("Reminder · _Call mom_ · Open · Done"), and a new version of the app ("Karine has updated · Reload"). Clicking a toast's body does what Open does.
_Avoid_: Notification (a Reminder's push), snackbar; "successfully" in copy; an "Error" toast that does not name the thing; reloading the app on its own.

### Habits chrome

**Habits (web)**:
The web surface labeled Habits. Domain model is in Backend. Overview Done is icon-or-row Complete of the current open slot; retroactive completes live in Series detail. Task-edit Done: when the opened task is the current open slot, expose Done (icon-only with tooltip on web); on success, close the edit surface and show a short success toast. If not that slot, metadata edit only; history / Undo live on Habits. Recurrence-dirty leftover chrome hides Done and refuses the write. **End** (Pause) is Task edit chrome on a live Series — labeled End, on the Due chip (web) and the Due date panel (mobile), dedicated write, same as Habits detail. Ended / Archived overview rows stay history-only. Confirm, toast, error, pending, and after-success for Done / Undo / Pause / Re-enable / Restore live in `@karine/task-logic` Habits chrome; overview and detail are adapters (`useHabitDone` / `useHabitLifecycle` / `useHabitsUndo` in `habit.hooks.ts`). Series detail queries Slot timeline with a half-open local month window from `@karine/datetime` (`localMonthBounds`).
_Avoid_: A Habit-tracking toggle or Habit-only mutations; Mark Skipped; leaving the web edit route open after ordinary Complete; a Clear CTA (use Undo); reassembling confirm → mutate or lifecycle copy in a Habits view.

**Task edit Complete**:
Ordinary Complete from the edit surface (non-Habit) closes the edit surface on success — same as Habit Done, archive, and delete. Lives in the overlay toolbar.
_Avoid_: Leaving the completed Task open in the overlay.

### Shown images

**Image viewer**:
The shared full-bleed overlay for a shown user-content image — one chrome, web and mobile adapters. Opens on the tapped image, including a **markdown-rendered image** in the web Task description; when that host has more than one image (Task attachments, or that markdown body), pages those images in on-screen order with swipe plus prev/next and stops at the ends. Close stays pinned on the leading side; **Save task image** (and **Share task image** on mobile) stay pinned trailing, only for a persisted Task image. Chevrons and the count hint may hide. Dismiss is that Close, Escape, and swipe-down on mobile; backdrop tap may close. Zoom is pinch and double-tap (web: double-click and wheel) with a control fallback; zoomed pans instead of paging. A revoked or failed URL stays open with copy. Web keyboard: focus in, Tab trapped, Escape closes, focus returns to the invoker, arrows page. Honor reduced motion: no zoom/slide animation, and chrome does not auto-hide. The host stays underneath and inert. Markdown-rendered images are look-only. Save/Share gating, dismiss restore-invoker, and markdown look-only open live in `@karine/task-logic/image-viewer-chrome` (`save` / `share` / `dismiss` / `applyMarkdownImageOpen`); it reuses **Task image export** rather than a second recipe. Web overlay is the render + gesture + download adapter.
_Avoid_: Preview for the overlay; lightbox; fullscreen viewer; in-surface image viewer; photo viewer; gallery or filmstrip as a named overlay; wrapping; mixing markdown-rendered images with attachments; OS-switched Close; hiding Close with the chrome; an inset dialog frame; Save/Share on markdown-rendered images; following a markdown image’s href from the tap; reassembling Save/Share gates or invoker restore in the overlay.

**Markdown-rendered image**:
An image that appears because markdown `![alt](url)` was rendered in a body — the web Task description — not a Task attachment. Tap opens **Image viewer**, including when wrapped in a markdown link (`[![alt](src)](href)`); the href is not followed from that tap. Text links still navigate. When that body has more than one markdown-rendered image, **Image viewer** pages those in on-screen order — not mixed with attachments.
_Avoid_: Calling these attachments, Preview, or a second overlay; treating a wrapped markdown-rendered image as a link; paging them with the Task’s attachments.

### Task images

**Attach pick presentation**:
Shared `pick` / `view` / source catalog / sheet plan in `@karine/task-logic/attachments`. Commit is stage | persist-on-pick | upload-on-pick. Web File picker is an I/O adapter of that seam (inject fetch/register); it does not keep a private storage dance.
_Avoid_: Assembling generateUrl → fetch → register in Task edit web.

**Attach session**:
Caps, allowlist, remaining slots, validation copy, and chip labels behind `@karine/task-logic/attachments` `pick` / `view`. Caps match Capture submit (max 10, 10 MiB, same image/PDF/text allowlist).
_Avoid_: Diverging validation or caps on web File picker.

**Attach storage-upload**:
One generateUrl → fetch → register path in `@karine/task-logic/attachments`, behind persist-on-pick, upload-on-pick, and Capture submit. Not a public module. Web Task edit image upload injects fetch/register and calls the package.
_Avoid_: Twin upload helpers per surface; assembling the dance in `runTaskImageUpload`.

**Save task image**:
Persist a Task’s attached image to the user’s device via a real browser download. Lives in **Image viewer**, not on the task-edit crop. The crop inherits tap-to-view; remove stays on the X. Anyone who can see the image in edit may Save. Enabled only for a persisted image with a signed URL — hide the action otherwise. Filename is synthetic (no task title, no original upload name). Await **Task image export**, then download via the signed URL.
_Avoid_: Treating in-form preview as download; Save icons on the crop; a dedicated download HTTP API in v1; Save on markdown-rendered images.

**Share task image**:
Out of scope on web for v1; mobile owns the OS share sheet, in **Image viewer** next to Save.
_Avoid_: Shipping web Share in the same pass as Save.

**Task image export**:
Client chrome in `@karine/task-logic/image-export-chrome`: gate, Convex export mutation, and present table. The mutation authorizes like image preview, records a server-side domain event (`surface`, `action` save | share), and does not stream file bytes. Delivery stays client I/O via the signed URL (browser download). It must succeed before the client proceeds. **Image viewer** chrome calls it with injected download; **Save task image** lives in **Image viewer**.
_Avoid_: Client capture for this action; exporting when the mutation failed; exporting local-only uploads; putting browser download inside the package.

### Task lists

**Due date list buckets**:
Canonical bucketing for by-due-date sections on web and mobile. Overdue is before local start of today; today is [start of today, start of tomorrow). Section titles are the shared bucket labels. v1: flush section headers (no card fill or border) only where bucketed lists already exist; flat date-window screens (e.g. web Next 7 days) stay flat. Web Today uses the same today-bucket preset as mobile. Local start of day and local month bounds live on `@karine/datetime`. Date context, overdue, and due summary live on `@karine/task-logic/pipeline`; priority paint lives on `@karine/task-logic/pipeline`; buckets stay on `@karine/task-logic/pipeline`.
_Avoid_: Reimplementing parallel date splits in the web app; turning intentionally flat lists into buckets in v1.

**Task list surface**:
Title, empty copy, query extras (`skipDueDateFilter`), pipeline kind, view (bucketed vs flat), and data source for a web list route. `resolveTaskListSurface(kind, chrome)` on `@karine/task-logic/pipeline` owns shared chrome. The web adapter maps route name → kind and injects query extras (`{ skipDueDateFilter: true }` or `{}`). Web chrome: generic empty copy (`You have nothing here, go out and enjoy nature.` except Shared Inbox `Nothing shared with you yet`); `view` is `flat` only for Next 7 days, otherwise `bucketed` (including Archive / Completed / Shared Inbox); `canAddTask` is false for Archive / Completed / Shared Inbox. Web lists call `displayWebList` once (`@karine/task-logic/web-list`) and render its roots or buckets. `List.vue` and `GroupedTaskSections.vue` are adapters. Dynamic titles (tag, team) stay on adapters. Shared pipeline math stays in `@karine/task-logic`. Date window for Today / Next 7 days is the pipeline — not a `List.vue` prefilter.
_Avoid_: Re-deriving Today / Next 7 days / Archive from route-name switches in list views; rewriting pipeline kind math in the web app; a second date-window filter in `List.vue`; rendering the skipDueDateFilter fetch on a flat list without the pipeline; calling `processTaskPipeline` again on the raw fetch; importing `web-list` from mobile; setting `flattenHierarchy: false` on the shared pipeline.

**Tasks drawer selected List (web)**:
The highlighted Tasks-nav row plus delete confirm copy and leave destination. Matching and `planTasksDrawerDelete` live on `@karine/task-logic/tasks-drawer-chrome`. `resolveTasksDrawerSelectedList` (in `tasksNavLocation`) and `leaveRoute` stay Vue route adapters. List delete leaves to Inbox; Filter and Tag delete leave to **Today** (same as mobile). OrgSidebar adapts the **Tasks drawer delete chrome**, which consumes the plan — no call site hardcodes Inbox vs Today. ContextualSidebar is the selection adapter.
_Avoid_: Hardcoding leave destinations in OrgSidebar; Filter/Tag leave to Inbox (that fork is closed).

**Tasks drawer delete chrome**:
One present→mutate chrome for Tasks-drawer delete (`createTasksDrawerDeleteChrome` on `@karine/task-logic/tasks-drawer-chrome`), twin of **Manage catalog save (web)**. `deleteList` / `deleteTag` / `deleteFilter` take the call site's write plus selection context and own confirm (copy from `planTasksDrawerDelete`) → mutate → success toast / error alert → leave intent. OrgSidebar binds present (notify, confirm dialog, router) and encodes the leave intent onto Vue names.
_Avoid_: Reassembling confirm→mutate→toast→leave at a call site; a delete modal beside this; hardcoding Inbox vs Today outside the plan.

**Tasks drawer planning nav (web)**:
The catalog of planning rows (Shared Inbox, Today, Next 7 days) plus Vue route names. `logic/tasksDrawerNav.ts`. Catch Up / Habits stay drawer-only focus, not list context. ContextualSidebar applies the catalog.
_Avoid_: Re-switching planning rows on route name after the catalog already carries a route.

**Review section (web)**:
A Tasks-sidebar section listing all three **Review kinds** (Start the day, Close out, Weekly review) with card counts, always visible. The in-season kind is marked and sorted first. Each opens a keyboard-first card stack on the shared stack session. Backend ADR-0032.
_Avoid_: Hiding a Review outside its time; Review prompts on Home; Catch Up as a label.

**Manage catalog save (web)**:
List / Tag / Filter create and edit: trim → skip → injected write → error copy → navigate. `createManageSaveChrome` on `@karine/task-logic/manage-save-chrome`. Error copy is “Could not save. Please try again.” OrgSidebar injects write + present/navigate and routes the leave intent through `leaveRoute`; field chrome stays in the sidebar / CreateTagModal. Delete runs through **Tasks drawer delete chrome** with confirm copy from **Tasks drawer selected List**.
_Avoid_: Reassembling try/catch/toast/navigate in OrgSidebar; a second Delete Alert beside selected-List chrome.

**Bucket expand/collapse**:
Not persisted across sessions; initial state is the bucket’s default on each mount. Each non-empty bucket shows label, task count (including 1), and collapse in one row. The whole header row toggles. When opening a focused Task in a bucketed list, auto-expand that bucket on first paint if it would start collapsed.
_Avoid_: Walking `parentId` for web list focus (read `rootIdByTaskId`); nesting mobile lists; persisting open state in v1.

**Create submit keyboard**:
On every title-only task-create surface (Home, list quick-add, sidebar create modal), Enter submits; Shift+Enter must not create.
_Avoid_: Treating Shift+Enter as create on those surfaces.

**Title-only create chrome (web)**:
The shared submit recipe for every title-only task-create surface (Home, list quick-add, sidebar create modal): build input via **Capture create-policy** (`buildTaskCreateInputFromTitle`) → skip → injected create → “Task created successfully” toast → error copy, returning skip/done. `createTitleOnlyTaskChrome({ create, present })` in `logic/titleOnlyCreateChrome.ts`. The injected create is **Web write transport** `createTitleOnly`. SFCs bind present (notify) and use the done outcome to clear the field and optionally close/navigate; NLP stays server-side. NLP structured fields are preview on the policy; the wire is `toCaptureCreateInput` (raw title + timezone).
_Avoid_: Reassembling try/create/toast/clear in an SFC; a second create success/error copy table beside the chrome; moving input policy out of `logic/home`/capture.

**Web write transport**:
Web task create and task edit commit by awaiting Convex. `createTaskWriteTransport` on `@karine/task-logic/writes` is the seam; the only backend is `onlineConvex`. Home, list quick-add, and the sidebar create modal use `useTaskWriteTransport` → `createTitleOnly`. Task edit passes `persistEdit` into the page (delegate occurrence skip and route follow stay on that online update). Lists and Home keep Convex queries as the read authority. `sharedLocalCommit` stays unconstructible until Convex create remembers a Create id and the shared pending-write package can run in the browser (ADR-0010). Mobile stays Device copy plus Pending writes.
_Avoid_: An IndexedDB list source of truth; a web pending-write outbox in v1; porting Last org or “Tasks have not loaded” onto web; constructing a local-commit backend before those gates.

**Task row priority**:
Priority on a Task row is the checkbox tint. High and Medium also name themselves on that control for assistive tech. Do not add a flag glyph beside due or Recurrence meta. Same on mobile. The Priority filter chip may still use a flag as the filter affordance. Catch-up cards that have no checkbox keep the priority word.
_Avoid_: A second colored flag on the row that restates the checkbox.

**Task row title tooltip**:
Truncated list titles expose the full title via native title on hover.
_Avoid_: Shipping a custom tooltip solely for list titles in this pass.

**Task row due summary**:
When date and time are tight, the due summary wraps so time can sit under the date — not truncate.
_Avoid_: Truncating the due/time meta as the overflow fix.

**Tag chips on task rows**:
“loading…” only while tags are actually pending. After the catalog has resolved, a missing tag must not keep saying loading — fix the load path first. Do not paper over a failed fetch with “Unknown” until the root cause is confirmed. Same contract on mobile.
_Avoid_: Using “loading…” as a permanent not-found fallback.

**Task edit title save**:
Enter on the title field with no picker saves via the same path as blur; Enter with a picker completes the token and does not persist. Description Enter stays newline. On a Virtual occurrence, blur and Enter persist through the live Series — same as the Series head.

**Task edit composer overlay**:
Web Task edit is the right-column document beside the list. Reading order is priority, due, repeat, title, description, tags, list. Title is the document. Typing `#`, `!`, or `^` in the title does nothing special. Date, repeat, priority, list, and the tag + open Tick cards. A click writes that field immediately through **Task edit host** `applyTickCommand`. OK and Cancel only close the card. Date opens the date card on the calendar page. Repeat opens the same card on the repeat page. A tag pill shows an X that removes that tag. A second remove is a no-op and does not save. The + opens an add-only tag card. `composerDueChip` still labels the date line. The markdown Task description is always under the title; ⇧Enter moves focus into it. Title Enter blurs and saves through `onFieldBlur`. Escape with a card open closes the card. Escape with no card dismisses the document. Toolbar outcomes, Attachments, End (Pause), Recurrence leftover chrome, Place on list, and My Done stay. Mobile is unchanged. Chrome is `applyTickField` / `planTickMenu` / `planTaskFieldWrite` on `@karine/task-logic/tick-menu`. Edit.vue binds card commands onto host `applyTickCommand`. Direct children sit after the tag pills and before attachments. Add uses `createWebSubtask` with one `createId` per attempt. Complete uses the existing update and does not send `parentId`. Locked by ADR-0010 for the tick cards, and by ADR-0028 for that children block.
_Avoid_: Inserting `#` / `!` / `^` into the title from those buttons; a title-token listbox; a staged date draft; a removable prop on `TagComponent`; applying field values in Edit.vue; a chrome-plan subtasks row; hiding the children block when the open task has a `parentId`; sending `parentId` from the subtask checkbox.

**Due schedule overlay**:
The list row still opens this overlay. Sidebar date and repeat do not. Type-to-schedule on the list row: typed phrase first, the current due stays visible above the tabs, suggestion list (**Capture NLP** plus overlay extras: this weekend, time of day, no date), presets Today / Tomorrow / This weekend / Next week / No date, Recurrence chips after a day is set, Calendar as a secondary tab. Picking a suggestion, preset, recurrence chip, or calendar day applies and closes. Enter commits the typed parse. Backdrop tap and Escape dismiss without applying. Chrome lives on `@karine/task-logic/composer`: the list row uses `planDueSchedule*` / `applyDueSchedule` / `applyComposerDuePatch` (apply-and-close); the mobile Due date panel is the adapter of the staged draft (`applyDueDateOpen` / `applyDueDateCommit` / `applyDueDateDismiss`). Native date/time pickers stay in the panel. Overlay-only extras stay out of Capture NLP. Overlay commits go through `applyDueSchedule`; **Task edit host** `applyDue` is the form-date adapter for both the list row and a sidebar schedule command.
_Avoid_: Mounting this overlay on the sidebar; a time spinner as the default; calendar as the first surface of the list-row overlay; parsing Capture NLP into create payloads from this overlay; folding web apply-and-close into the mobile staged draft; applying due form values in Edit.vue; deleting `parseDueScheduleQuery` or `applyDueSchedule`.

**Opened-Task load**:
Raw Convex row plus opened route id → domain-shaped `{ formRow, seriesHead }`. Mapping (`fromConvexTaskClient`) and **Opened-Task projection** live inside this module (`loadOpenedTask`). Web `useTaskById` is an adapter: `task` is `formRow`; `seriesHead` is the mapped persisted Series head. TaskView leftover `_id` / public-link / frequency wrap stays in `fromConvexRow` (`wrapOpenedTaskLoad` applies leftover to both rows after load).
_Avoid_: Mapping then projecting in the web hook; overlaying the Slot onto the Series head; a second overlay in the web hook; faking `seriesHead` as the form row.

**Opened-Task projection**:
When the opened Task is a Virtual occurrence, projects that Slot onto the form row (`dueTime` / `endTime` / `originalOccurrenceDueTime` / identity) while the Series head stays the mapped persisted Task. Implementation of **Opened-Task load** (`projectOpenedTask`).
_Avoid_: Overlaying the Slot onto the Series head; a second overlay in the web hook.

**Task edit persist**:
The Recurrence-dirty producer for leftover Recurrence edit save chrome, and Virtual occurrence persist. **Task edit host** is the web adapter of this module, **Task edit CTA**, and **Task edit web**. Recurrence-dirty is the same fact **Task edit CTA** consumes. Virtual occurrence field persist matches the Series head (web blur/Enter). Form store is persist `TaskFormValues` (Date + `recurrenceRrule`); CalendarDate/frequency conversion lives in the Datepicker, TimePicker, and Recurrence widgets. `opened(task)` always runs on subscribe; same-identity live patches absorb without wiping a dirty form.
_Avoid_: Deriving Recurrence-dirty in Edit.vue; fingerprint compare in the SFC; a second Recurrence-dirty overlay; a Recurrence scope modal on Virtual occurrence field save; a web-only form-value dual model; an opened-id latch in Edit.vue.

**Task edit session**:
Implementation of the page factory `createTaskEditPage` (`@karine/task-logic/edit`): persist ports and CTA mutate/present ports in → `{ shareRole, showShare, persist, cta, opened }`. Wires Opened-Task load output, the share-state query view, persist Recurrence-dirty, and **Task edit CTA**. Share assemble is an internal seam (`assembleTaskEditShare` stays page-facing). CTA stays form-facing. Recurrence-dirty is read from persist inside the session — adapters do not re-thread it. `createTaskEditSession`, `assembleTaskEditPage`, `toTaskEditPageAssembleInput`, `projectOpenedTask`, `assembleTaskEditShare`, and `assembleTaskEditChromeRenderPlan` stay implementation; tests and adapters use `createTaskEditPage`, `loadOpenedTask`, and `createTaskEditCta`. Locked by ADR-0006.
_Avoid_: Assembling share → opened bag → Recurrence-dirty → CTA in Edit.vue; merging Share assemble into **Task edit CTA**; re-threading Recurrence-dirty into CTA from the view; importing `createTaskEditSession` / `assembleTaskEditPage` / `toTaskEditPageAssembleInput` / `projectOpenedTask` / `assembleTaskEditShare` / `assembleTaskEditChromeRenderPlan`.

**Task edit page**:
Web page host (`useTaskEditPage`): injects persist + CTA ports into `createTaskEditPage` (`@karine/task-logic/edit`) and binds chrome and widgets for Edit.vue. Adapters call `page.assemble(pageArgs)`. Edit.vue binds events only. Persist, CTA, and chrome stay their own modules. Locked by ADR-0006.
_Avoid_: Assembling session+remap+CTA in the page host; a front `logic/taskEditPersist` re-export façade; assembling that bag in Edit.vue; collapsing persist or CTA into this host.

**Task edit host**:
Web Task edit host: persist sequencing, leftover Recurrence scope modal, leave bind, close via **Task edit routes**, place via **Shared Inbox place chrome** (injects present + placeMembership; `dismiss` maps to host close), field blur/Enter save (`onFieldBlur` — Series head, Virtual occurrence, and non-recurring delegate to persist; Recurrence-dirty leftover chrome neither writes nor presents scope), tick field writes (`applyTickCommand` switches on `planTaskFieldWrite`; Google locks via `tickCommandGuard`) and due form writes (`applyDue`), Remove image present→mutate (`isSavingImage` pending lock for **Save task image** in **Image viewer**, preview hold/restore), image upload session, and task-image open (`openTaskImage`). Form values seed only via `opened` → persist form sync. Peer of mobile `useTaskForm`. Edit.vue is the view adapter and only binds events. Place toast is “Task placed on list”.
_Avoid_: Sequencing persist leave/scope in Edit.vue; a second Recurrence-dirty overlay; place toast copy that diverges from mobile; the upload register pipeline in the SFC; an inline org-list route map in Edit.vue; a mutable persist latch or blur wiring in the SFC; image save/remove sequencing in Edit.vue; applying due/composer form values in Edit.vue; a parallel task-derived form seed beside `opened`.

**Task edit web**:
Web-only ports for **Save task image** (select, remove, upload register) and Recurrence edit save leave on task edit. Export gate and save sequencing live on **Task image export** chrome; this module injects record + browser download and present. **Task edit host** presents Remove image and notify payloads from this module, then calls **Task edit persist** for leave-while-dirty. **Save task image** lives in **Image viewer**. File too large / not an image return error copy here. Image upload injects fetch/register into `@karine/task-logic/attachments`; it does not assemble generateUrl → fetch → register.
_Avoid_: Image export sequencing in Edit.vue; treating in-form preview as download; Save icons on the crop; a second Recurrence-dirty overlay in the leave guard; owner vs recipient upload register in the SFC; a private generateUrl → fetch → register recipe in `runTaskImageUpload`.

**Recurrence edit save**:
Superseded. Virtual occurrence field persist matches the Series head (web blur/Enter, mobile autosave) — not an explicit Save, not a this-vs-following confirm. **End** on Task edit is Pause. Detach is not a field-save choice.
_Avoid_: Blur or debounce persist blocked on a Virtual occurrence; asking Recurrence edit scope on field save; offering No recurrence on an existing Series (Pause is **End**); a third Update-all-events choice.

**Task edit CTA**:
Form-facing assemble of outcome / Google-lock / header-trailing facts, the **render plan** (including a `toolbar` group: Done, Complete, End, Archive, Unarchive, Restore, Delete, delegate counts), and named writes, plus the Restore / Pause / Done / My Done pending lock (`createTaskEditCta`). Web is an adapter of that assemble (`useTaskEditCta`). Named writes are **Task edit actions** — implementation of this assemble, not a sibling public file. Assemble input is `TaskEditCtaInput`. Adapter-facing ports are `TaskEditCtaPorts` (named mutates + `present`: alert / confirm / toast / dismiss). Edit.vue maps the `toolbar` group; it does not read `flags.show*`. Writes are zero-arg named functions from the adapter. The adapter injects named mutates and that present group — not pending getters. Pending lock lives on `createTaskEditCta`. The adapter returns assemble `myDone`; Edit.vue does not map My Done or header delegate counts from shareState. Google-lock identity is one fact used by Share assemble and CTA. Header Share occupancy is `headerTrailing` `'share'` from **Task edit CTA**. `assembleTaskEditShare` `showShare` is page/sheet-facing and does not stay visible as a header control while Recurrence-dirty (Save occupies the slot). Adapters do not conjunct Google onto showShare. Recurrence edit save / Discard leftover chrome consume `showRecurrenceSave` / `showRecurrenceDiscard` for Discard leading + save-as-trailing via `headerTrailing === 'save'`.
_Avoid_: A sibling public named-writes file; a public `useTaskEditActions` composable beside this; pending lock refs in the adapter; threading pending getters from the form; deriving owner-only / team / delegate-summary / Share from shareRole beside flags; re-deriving Google-lock from `googleEvent.eventId`; a second eventId path on CTA; merging Share assemble into CTA; conjuncting Google onto showShare; mapping My Done or header delegate counts from shareState on the adapter or Edit.vue; Restore from `isArchivedHabit`; fanning `flags.show*` in Edit.vue.

**Task edit actions**:
Named-write implementation of **Task edit CTA** (Archive, delete, Unarchive, Complete, My Done, Restore, Pause, Done). Not a sibling public file. Alert, toast, and confirm stay on the Task edit CTA adapter (`useTaskEditCta`). Pending lock for Restore / Pause / Done / My Done lives on `createTaskEditCta`.
_Avoid_: A sibling public named-writes file; a public `useTaskEditActions` composable beside Task edit CTA; pending lock refs in the adapter; threading pending getters from the form; folding these writes into Edit.vue; outcome writes while Recurrence-dirty.

**Task description**:
Task description stays a markdown source string, not HTML and not editor JSON. Web Task edit is a rich markdown editor: load and persist markdown. People type markdown — no format toolbar. Copy copies the source markdown, never the rendered text. Tap a **markdown-rendered image** opens **Image viewer** — including when that image is wrapped in a markdown link. A text link still navigates. The description field is always in the web task composer. Capture inputs (Home, list add, sidebar add) stay title-only and open that composer after create. Mobile description stays a capped/scroll plain input (intentional split). Public Task / Public List stay marked render without Image viewer and without the editor.
_Avoid_: Storing rendered HTML or editor JSON; Quill; a format toolbar; copying rendered display instead of source; a preview/source toggle as the edit mode; putting description on Capture; shipping a rich editor on mobile in the same pass; following the href from a linked markdown-rendered image.

**Public Task link (web)**:
Unauthenticated route `/p/:token`. Domain in Backend. Owner Share chrome on task edit.
_Avoid_: Auth-gating `/p/:token`; indexing or OG without a separate infra decision.

**Public List link (web)**:
Unauthenticated route `/l/:token`. Domain in Backend. Owner Share chrome on List settings.
_Avoid_: Auth-gating `/l/:token`; reusing `/p/:token` for Lists.

**Task-share chrome**:
Share-to-contact / unshare / Public Task link present→mutate. Implementation lives in `@karine/task-logic/share-chrome` (`createTaskShareChrome` / `resolveTaskShareChromeView`) — same entry point as **List-share chrome**. Unshare confirms. Web `TaskShareSheet.vue` is a view adapter injecting `webSharePresent` (notify / confirm dialog / clipboard / `window.open`) and Convex write ports. Mobile is the same chrome with an RN present adapter.
_Avoid_: Outcome copy or present switches in the sheet; a web-only unshare without confirm; assembling available-contact partition or public URL in the SFC; splitting Task-share and List-share back into two package entry points.

**List-share chrome**:
Share-to-contact / unshare / Public List link present→mutate. Implementation lives in `@karine/task-logic/share-chrome` (`createListShareChrome` / `resolveListShareChromeView`) — same entry point as **Task-share chrome**. Unshare confirms. Web `ListShareSheet.vue` is a view adapter of the same chrome. Internal present→mutate / public-link / available-contact partition seam is shared with **Task-share chrome** — adapters and tests import the public faces, not the core.
_Avoid_: Outcome copy or present switches in the sheet; splitting Task-share and List-share back into two package entry points; assembling shared/available contacts or public URL in the SFC.

**Contacts / Shared Inbox (web)**:
Contacts under Settings with shareUpdateChannel. Shared Inbox in the Tasks contextual sidebar after Inbox. Contact List share is owner Share on List settings — Team membership, not Shared Inbox. Domain in Backend.
_Avoid_: Putting Contacts in Tasks nav; treating Shared Inbox as a real List; routing List shares through Shared Inbox.

**Contacts chrome**:
Invite / accept / refuse / resend / cancel / remove / shareUpdateChannel present→mutate. Implementation lives in `@karine/task-logic` (`createContactsChrome` / `resolveContactsChromeView`). Channel labels are Push / Email / Both. Remove confirms (`Remove ${label} from your contacts?`). Web `ContactsSettings.vue` is a view adapter injecting `webSharePresent` and Convex write ports. Mobile Settings is the same chrome with an RN present adapter.
_Avoid_: Outcome copy or present switches in Settings; web-only channel labels (`Push notifications` / `Push and email`); assembling partition or cooldown copy in the SFC.

### Product analytics

**Product analytics**:
Web, mobile, Convex, and the HTTP API share one PostHog project. No autocapture. Server-side capture is the source of truth for domain actions. Client capture must stay non-authoritative and obey the **analytics payload rule**. Web only identifies. Mobile may emit **Capture Latency Telemetry**. Ingest is PostHog EU (`https://eu.i.posthog.com`) — not `p.karine.invalid` or other `karine.invalid` subdomains. One project key across all surfaces.
_Avoid_: Pointing clients or `POSTHOG_HOST` at `p.karine.invalid`; a second PostHog project per platform.

**Analytics payload rule**:
Event properties must not include Task titles or descriptions, search queries, or other free-text user content. Prefer opaque ids, enums, counts, and coarse flags. Person identity is the Convex user id. Person traits are email and name only.
_Avoid_: Task body copy or emails in share/contact event props.

**Domain event**:
A server-emitted product event for a mutation or side effect users care about in aggregate. Contacts and sharing emit via Convex only, with opaque ids and enums — no emails. Skip v1: public page views, copy-link clipboard, email open/click, chrome opens without a mutation.

**MCP settings**:
Settings chrome for Public MCP: the URL `https://actions.karine.invalid/mcp` and a Cursor/Claude connect recipe. Sign in happens in the host. Sidebar entry stays MCP.
_Avoid_: API key generate/revoke; instructing people to set `Authorization: Bearer kar_…`; a spec picker or second URL.

**App link association**:
Front on `app.karine.invalid` serves `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` for mobile **App links**, claiming only `/org/*`. Built from Railway env `APPLE_TEAM_ID` and `ANDROID_SHA256_CERT_FINGERPRINTS` (comma-separated SHA-256). Missing env → 404 (site still loads). Decision locked with mobile ADR-0013.
_Avoid_: SPA-fallbacking those paths; claiming public `/p` `/l` or the marketing host; hard-coding fingerprints in the repo.

### Design tokens

**Design token**:
A semantic role (`bg-app`, `text-secondary`, `accent`, `priority-high`, `radius-md`, `z-dropdown`, …) defined once in `@karine/design-tokens` with a value per theme (`dark` default, `light`). Web reads them as CSS variables emitted by the package's Tailwind plugin and through role-named utilities (`bg-app`, `text-primary`, `border-subtle`); JS that cannot read CSS variables (Clerk appearance) uses `colorTokens`, derived from the package. Mobile uses the same palette (ADR-0001). The guard test `design-tokens.guard.test.ts` rejects hex, raw palette classes, `dark:` variants, and arbitrary z-index / radius in `src/`.
_Avoid_: Hand-writing token values in `index.css` or a component; a second web-only colour copy; raw Tailwind palette classes (`gray-800`, `blue-500`); naming a colour by hue instead of role.

## Relationships

- **Habits (web)** chrome sits on Backend Recurrence / Done / Ended / Archived
- **Due date list buckets** are shared with mobile; date context, overdue, and due summary live on `@karine/task-logic/pipeline`; priority paint lives on `@karine/task-logic/pipeline`; buckets stay on `@karine/task-logic/pipeline`
- **Task list surface** owns list title/empty/query extras/pipeline kind/view/source; `resolveTaskListSurface(kind, chrome)` on `@karine/task-logic/pipeline`; web adapter maps route → kind and injects query extras; web keeps Archive / Completed / Shared Inbox bucketed; `List.vue` and `GroupedTaskSections.vue` are adapters; tag and team titles stay on those adapters; Today / Next 7 days window is the pipeline
- **Tasks drawer selected List (web)** owns delete confirm copy plus leave (List → Inbox, Filter/Tag → Today) on `@karine/task-logic/tasks-drawer-chrome`; **Tasks drawer delete chrome** runs confirm→mutate→toast→leave from that plan; OrgSidebar is the present adapter (Vue names); ContextualSidebar is the selection adapter
- **Manage catalog save (web)** owns List / Tag / Filter skip / error / navigate on `@karine/task-logic/manage-save-chrome`; OrgSidebar injects writes and encodes Vue locations
- **Opened-Task load** is shared with mobile; web `useTaskById` is the adapter and returns `formRow` as the Task plus `seriesHead`; **Opened-Task projection** is implementation of that load
- **Task edit** on web is the right-column document, and web create (list add, sidebar add, Home) opens it after the task exists; field menus are `applyTickField` / `planTickMenu` / `planTaskFieldWrite` on `@karine/task-logic/tick-menu` (`composerDueChip` still labels the date line); Edit.vue binds card commands onto host `applyTickCommand`; the description field stays in that document; mobile keeps its edit page
- **Due schedule overlay** stays on the list row (`TaskComponent.vue`); sidebar date and repeat use the Tick date card; overlay chrome lives on `@karine/task-logic/composer`; **Task edit host** `applyDue` is the `planDueSchedule*` / `applyDueSchedule` / `applyComposerDuePatch` adapter; the mobile Due date panel is the staged-draft adapter (`applyDueDateOpen` / `applyDueDateCommit` / `applyDueDateDismiss`); native date/time pickers stay in the panel
- **Task edit page** hosts `createTaskEditPage` (`@karine/task-logic/edit`) on web (`useTaskEditPage`); persist and CTA inject via ports; **Task edit session** is implementation of that factory; **Task edit host** and **Task edit CTA** inject platform ports; Edit.vue binds events
- **Web write transport** (`createTaskWriteTransport` on `@karine/task-logic/writes`) is the online Convex commit seam for title-only create and Task edit; lists stay Convex queries; held / Create-id commit stays closed (ADR-0010)
- **Task edit persist** owns Recurrence-dirty and Recurrence edit save / Discard / scope on web; **Task edit host** is the adapter of persist, **Task edit CTA**, and **Task edit web**; Edit.vue is the view adapter of the host; **Task edit CTA** consumes that Recurrence-dirty fact via **Task edit session**; **Task edit host** owns Series head / non-recurring blur save (`onFieldBlur`)
- **Task edit host** owns persist sequencing, Recurrence scope modal, leave, close, place via **Shared Inbox place chrome**, blur save, tick field writes (`applyTickCommand`) and due form writes (`applyDue`), task-image open, Remove image, and image upload session on web; **Save task image** lives in **Image viewer**; Edit.vue presents
- **Task edit web** owns select / remove / upload register and Recurrence edit save leave on web; **Task image export** chrome owns the export gate and save sequencing; **Task edit host** presents
- **Recurrence edit save** is the same Virtual occurrence persist chrome as mobile — not blur, not debounce
- **Task edit CTA** is the web edit adapter of the shared assemble (outcome CTAs + writes) and of `createTaskEditCta` (Restore / Done / My Done pending lock); **Task edit actions** is the named-write implementation of that assemble, not a sibling public file
- **Image viewer** chrome lives in `@karine/task-logic/image-viewer-chrome` (open/page/dismiss, Save/Share gating, restore-invoker, markdown look-only open); Close is leading, Save trailing, chevrons may hide; it pages that host’s images in on-screen order and stops at the ends (a markdown body is its own host, not mixed with attachments); **Save task image** lives there for a persisted Task image (web Save only); web overlay is render + gesture + download I/O; a **markdown-rendered image** in the web Task description tap-opens the same overlay, look-only, and is not an attachment
- **Task image export** chrome lives in `@karine/task-logic/image-export-chrome` (gate, record, present table); Image viewer chrome calls it with injected download; web download is the delivery adapter; **Save task image** still lives in **Image viewer**
- **Task-share chrome** and **List-share chrome** live in `@karine/task-logic/share-chrome`; web sheets and mobile sheets are adapters; unshare confirms on both
- **Contacts chrome** lives in `@karine/task-logic`; web Settings and mobile Settings are adapters; channel labels are Push / Email / Both
- Inbox List pick lives in `@karine/task-logic/inbox`; the Home landing path stays web chrome (`logic/home`)
- **Shared Inbox place chrome** lives in `@karine/task-logic/place-chrome`; the Task edit host injects present + placeMembership and maps `dismiss` to close; PlaceTaskPicker is the view adapter of `resolvePlaceChromeView`
- **Product analytics** is the contract for Convex, HTTP, and mobile as well as web

## Example dialogue

> **Dev:** “User lands after login — Inbox or the new page?”
> **Product:** “**Home** at `/org/:orgId/home`. Inbox is in the sidebar when they want the list.”

> **Dev:** “They edited a Virtual occurrence and blurred the title — save?”
> **Product:** “Yes. Same as the Series head. No this-vs-following confirm. **End** stops the Series (Pause).”

> **Dev:** “Should we peel Task edit persist / CTA / page again?”
> **Product:** “Locked behind persist + edit (`createTaskEditPage`). Reopen only by superseding ADR-0006.”

> **Dev:** “Web Task edit — a centered overlay?”
> **Product:** “No. The right-column document beside the list. Title is the document. Date, repeat, priority, list, and tags open Tick cards and write the field. Typing `#` / `!` / `^` does nothing special. The list row still opens **Due schedule overlay**.”

> **Dev:** “Save from the task-edit crop?”
> **Product:** “Open **Image viewer**. Save lives there. X on the crop still removes.”

> **Dev:** “Tap `![cat](url)` in the Task description — edit, or a new tab?”
> **Product:** “**Image viewer**. The description stays the editor. Links still navigate.”

> **Dev:** “Save from that Image viewer?”
> **Product:** “No. Markdown-rendered images are look-only.”

> **Dev:** “Three photos on a Task — swipe to the next, or close and tap?”
> **Product:** “**Image viewer** pages that Task’s images, on-screen order, stop at the ends.”

> **Dev:** “Two attached photos and two in the description?”
> **Product:** “Tap a description image pages the description. Tap an attached photo pages the Task’s attached images. Save stays on the attached ones.”

> **Dev:** “Close on the right, or Mac left / Windows right?”
> **Product:** “Leading. Overlay, not a window. Don’t switch by OS.”

> **Dev:** “Chrome auto-hides — including Close?”
> **Product:** “Close and Save stay. Chevrons may hide.”

> **Dev:** “Keep the priority flag on the Task row, or is the checkbox enough?”
> **Product:** “Checkbox. Priority is already on that control. No flag on the row. Same on mobile.”

## Flagged ambiguities

- Tag chips stuck on “loading…”: diagnose the load path before deciding archived-display vs scrub — open.
- Tag archive/delete vs task `tagIds`: keep associations vs scrub — deferred until load-path diagnosis lands.
