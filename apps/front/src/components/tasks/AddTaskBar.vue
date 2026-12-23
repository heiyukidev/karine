<template>
  <div ref="barEl" class="relative">
    <div :class="get(FIELD_CLASS, chrome.border)">
      <div class="flex items-center gap-2">
        <div class="relative h-11 md:h-8 min-w-0 flex-1">
          <div
            class="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-base md:text-sm"
            aria-hidden="true"
          >
            <span v-for="(part, index) in titleParts" :key="index" :class="partClass(part)">{{ part.text }}</span>
          </div>
          <input
            id="new-task"
            v-model="title"
            class="field-control absolute inset-0 h-11 md:h-8 w-full bg-transparent px-0 text-base md:text-sm text-transparent caret-fg outline-none placeholder:text-tertiary"
            placeholder="+ Add task"
            autocomplete="off"
            autofocus
            @keydown.enter="onTitleEnter"
          />
        </div>
        <PopoverRoot :open="panel === 'date'" @update:open="onDateOpen">
          <PopoverTrigger v-if="chrome.chipLabel" as-child>
            <button type="button" class="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent">
              <Calendar class="h-3.5 w-3.5" />
              {{ chrome.chipLabel }}
            </button>
          </PopoverTrigger>
          <PopoverTrigger v-else as-child>
            <button
              type="button"
              class="inline-flex h-8 w-8 md:h-7 md:w-7 shrink-0 items-center justify-center rounded-sm text-tertiary hover:bg-active hover:text-primary"
              aria-label="Date"
            >
              <Calendar class="h-4 w-4" />
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              side="bottom"
              align="end"
              :side-offset="8"
              :reference="barEl ?? undefined"
              class="z-dropdown w-[360px] rounded-lg border bg-overlay p-3 text-primary shadow-popover outline-none"
              @pointer-down-outside="keepCardOpenForBar"
              @focus-outside="keepCardOpenForBar"
            >
              <TickDateCard
                :key="dateSession"
                :fields="shown"
                initial-page="calendar"
                :clock="clock()"
                @command="onMenuCommand"
                @close="closePanels"
              />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <PopoverRoot :open="optionsOpen" @update:open="onOptionsOpen">
          <PopoverTrigger as-child>
            <button
              type="button"
              class="inline-flex h-8 w-8 md:h-7 md:w-7 shrink-0 items-center justify-center rounded-sm text-tertiary hover:bg-active hover:text-primary"
              aria-label="Task options"
              @pointerdown="onOptionsTriggerPointerDown"
            >
              <ChevronDown class="h-4 w-4" />
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              side="bottom"
              align="end"
              :side-offset="8"
              :reference="barEl ?? undefined"
              class="z-dropdown flex w-max items-start gap-4 outline-none"
              @pointer-down-outside="keepCardOpenForBar"
              @focus-outside="keepCardOpenForBar"
            >
              <TickListCard
                v-if="panel === 'lists'"
                :fields="shown"
                :lists="props.teams"
                :pick-dismisses="false"
                @command="onMenuCommand"
              />
              <div
                v-if="panel === 'menu' || panel === 'lists'"
                class="w-64 shrink-0 rounded-lg border bg-overlay p-2 text-primary shadow-popover"
              >
                <p class="px-2 py-1 text-xs text-tertiary">Priority</p>
                <TickPriorityFlags :fields="shown" @command="onMenuCommand" />
                <button
                  type="button"
                  class="flex w-full min-h-11 md:min-h-8 items-center gap-2 rounded-sm px-2 text-base md:text-sm hover:bg-selected"
                  @click="panel = panel === 'lists' ? 'menu' : 'lists'"
                >
                  <Inbox class="h-4 w-4 text-secondary" />
                  <span class="min-w-0 flex-1 truncate text-left">{{ listName }}</span>
                  <ChevronRight class="h-4 w-4 text-secondary" />
                </button>
                <button
                  type="button"
                  class="flex w-full min-h-11 md:min-h-8 items-center gap-2 rounded-sm px-2 text-base md:text-sm hover:bg-selected"
                  @click="panel = 'tags'"
                >
                  <Tag class="h-4 w-4 text-secondary" />
                  Tags
                </button>
              </div>
              <TickTagCard
                v-if="panel === 'tags'"
                surface="quick-add"
                :fields="shown"
                :tags="props.tags"
                @command="onMenuCommand"
                @close="closePanels"
              />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
      <textarea
        v-if="descriptionOpen"
        ref="descriptionEl"
        v-model="description"
        rows="2"
        class="field-control mb-2 w-full resize-none bg-transparent px-0 text-sm text-primary outline-none placeholder:text-tertiary"
        placeholder="Description"
        @keydown.enter="onDescriptionEnter"
      />
    </div>
    <p v-if="chrome.hint === 'shift-enter'" class="mt-1 text-right text-xs text-tertiary">{{ SHIFT_ENTER_HINT }}</p>
  </div>
</template>

<script lang="ts" setup>
import { getUserTimezone } from '@karine/datetime'
import { planAddTaskTitleMarks, type AddTaskTitleMark } from '@karine/task-logic/capture'
import {
  applyTickField,
  resolveCaptureDraftFields,
  touchFor,
  type TaskFields,
  type TaskFieldTouch,
  type TickFieldCommand,
} from '@karine/task-logic/tick-menu'
import { Priority, type Priority as PriorityValue } from '@karine/types'
import { Calendar, ChevronDown, ChevronRight, Inbox, Tag } from 'lucide-vue-next'
import { assign, find, get, includes, map, trim } from 'lodash'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, nextTick, ref, watch } from 'vue'
import { useTaskShellWide } from '@/hooks/useTaskShell'
import { addFieldChrome } from '@/logic/taskShell'
import TickDateCard from '@/components/tasks/TickDateCard.vue'
import TickListCard from '@/components/tasks/TickListCard.vue'
import TickPriorityFlags from '@/components/tasks/TickPriorityFlags.vue'
import TickTagCard from '@/components/tasks/TickTagCard.vue'

export type AddTaskTeam = { id: string; name: string }
export type AddTaskTag = { id: string; title: string; color?: string }

export type AddTaskDraft = {
  title: string
  description?: string
  dueTimeMs: number | null
  recurrenceRrule: string | null
  priority: PriorityValue | null
  tagIds: string[]
  teamId: string
}

const props = defineProps<{
  defaultDueTimeMs?: number | null
  defaultTagIds?: string[]
  defaultTeamId: string
  teams: AddTaskTeam[]
  tags: AddTaskTag[]
  resetToken: number
}>()

const emit = defineEmits<{
  submit: [draft: AddTaskDraft]
}>()

const SCHEDULE_COMMANDS = ['setDay', 'setQuick', 'setTime', 'clearTime', 'setRecurrence', 'clearRecurrence', 'clearDue']
const TAG_COMMANDS = ['addTag', 'removeTag', 'toggleTag']

const title = ref('')
const description = ref('')
const descriptionOpen = ref(false)
const descriptionEl = ref<HTMLTextAreaElement | null>(null)
const panel = ref<'date' | 'menu' | 'lists' | 'tags' | null>(null)
const optionsOpen = computed(() => panel.value === 'menu' || panel.value === 'lists' || panel.value === 'tags')
// Cards used to sit on the bar's right edge, under the hint. The icon is only the trigger.
const barEl = ref<HTMLElement | null>(null)
const dateSession = ref(0)

const timezone = () => getUserTimezone()

const clock = () => ({ nowMs: Date.now(), timezone: timezone() })

const emptyMenu = (): TaskFields => ({
  due:
    props.defaultDueTimeMs != null ? { kind: 'on', dueTimeMs: props.defaultDueTimeMs, repeat: null } : { kind: 'none' },
  priority: Priority.Neutral,
  tagIds: map(props.defaultTagIds ?? [], (id) => id),
  teamId: props.defaultTeamId,
})

const emptyTouch = (): TaskFieldTouch => ({ due: false, repeat: false, priority: false, team: false })

const menuFields = ref<TaskFields>(emptyMenu())
const touched = ref<TaskFieldTouch>(emptyTouch())

const restoreDefaults = () => {
  title.value = ''
  description.value = ''
  descriptionOpen.value = false
  menuFields.value = emptyMenu()
  touched.value = emptyTouch()
  panel.value = null
}

watch(
  () => props.resetToken,
  () => restoreDefaults(),
)

const titlePlan = computed(() =>
  planAddTaskTitleMarks({
    title: title.value,
    tags: props.tags,
    lists: map(props.teams, (team) => ({ id: team.id, name: team.name })),
    nowMs: Date.now(),
    timezone: timezone(),
  }),
)

const shown = computed(() =>
  resolveCaptureDraftFields({
    menu: menuFields.value,
    touched: touched.value,
    parsed: titlePlan.value,
    clock: clock(),
  }),
)

const shownDueMs = computed(() => (shown.value.due.kind === 'on' ? shown.value.due.dueTimeMs : null))

const FIELD_CLASS = {
  quiet: 'relative flex flex-col rounded-md bg-card border px-3 focus-within:ring-2 focus-within:ring-focus/60',
} as const

const SHIFT_ENTER_HINT = 'Shift+↵ Add description'

const wide = useTaskShellWide()

const chrome = computed(() =>
  addFieldChrome({
    wide: wide.value,
    descriptionOpen: descriptionOpen.value,
    dueTimeMs: shownDueMs.value,
    clock: clock(),
  }),
)

type TitlePart = { text: string; kind: AddTaskTitleMark['kind'] | 'text'; priority?: AddTaskTitleMark['priority'] }

const titleParts = computed((): TitlePart[] => {
  const value = title.value
  const parts: TitlePart[] = []
  let cursor = 0
  for (const mark of titlePlan.value.marks) {
    if (mark.start > cursor) parts.push({ text: value.slice(cursor, mark.start), kind: 'text' })
    parts.push({ text: value.slice(mark.start, mark.end), kind: mark.kind, priority: mark.priority })
    cursor = mark.end
  }
  if (cursor < value.length) parts.push({ text: value.slice(cursor), kind: 'text' })
  return parts
})

const partClass = (part: TitlePart) => {
  if (part.kind === 'priority' && part.priority === Priority.High)
    return 'rounded-sm bg-priority-high/20 text-priority-high'
  if (part.kind === 'priority' && part.priority === Priority.Medium)
    return 'rounded-sm bg-priority-medium/20 text-priority-medium'
  if (part.kind === 'priority') return 'rounded-sm bg-priority-low/20 text-priority-low'
  if (part.kind === 'text') return 'text-primary'
  return 'rounded-sm bg-accent/20 text-accent'
}

watch(
  () => props.defaultTeamId,
  (id) => {
    if (id && !menuFields.value.teamId) {
      menuFields.value = assign({}, menuFields.value, { teamId: id })
    }
  },
)

const listName = computed(() => find(props.teams, (team) => team.id === shown.value.teamId)?.name || 'Inbox')

const closePanels = () => {
  panel.value = null
}

const onMenuCommand = (event: { command: TickFieldCommand; dismiss: boolean }) => {
  const before = shown.value
  const after = applyTickField(before, event.command, clock())
  menuFields.value = {
    due: includes(SCHEDULE_COMMANDS, event.command.type) ? after.due : menuFields.value.due,
    priority: event.command.type === 'setPriority' ? after.priority : menuFields.value.priority,
    tagIds: includes(TAG_COMMANDS, event.command.type) ? after.tagIds : menuFields.value.tagIds,
    teamId: event.command.type === 'setTeam' ? after.teamId : menuFields.value.teamId,
  }
  touched.value = touchFor(touched.value, event.command, before)
  if (event.command.type === 'setTeam') panel.value = 'menu'
  if (event.dismiss) closePanels()
}

const onDateOpen = (open: boolean) => {
  if (open) {
    dateSession.value += 1
    panel.value = 'date'
    return
  }
  // Touch fires the previous popover's close after the new trigger's click. Only clear panel if this popover still owns it.
  if (panel.value === 'date') closePanels()
}

const keepCardOpenForBar = (event: { preventDefault: () => void }) => {
  const target = get(event, ['detail', 'originalEvent', 'target'])
  if (target instanceof Node && barEl.value?.contains(target)) event.preventDefault()
}

const onOptionsTriggerPointerDown = (event: PointerEvent) => {
  if (panel.value !== 'tags') return
  event.preventDefault()
  panel.value = 'menu'
}

const onOptionsOpen = (open: boolean) => {
  if (open) {
    panel.value = 'menu'
    return
  }
  if (optionsOpen.value) closePanels()
}

const onTitleEnter = (event: KeyboardEvent) => {
  event.preventDefault()
  if (event.shiftKey) {
    descriptionOpen.value = true
    void nextTick(() => descriptionEl.value?.focus())
    return
  }
  submit()
}

const onDescriptionEnter = (event: KeyboardEvent) => {
  if (event.shiftKey) return
  event.preventDefault()
  submit()
}

const submit = () => {
  const parsed = titlePlan.value
  const words = trim(parsed.remainder)
  const nextTitle = words || (parsed.marks.length ? 'Untitled' : '')
  const nextDescription = trim(description.value)
  if (!nextTitle && !nextDescription) return
  const draft = shown.value
  emit('submit', {
    title: nextTitle || 'Untitled',
    ...(nextDescription ? { description: nextDescription } : {}),
    dueTimeMs: draft.due.kind === 'on' ? draft.due.dueTimeMs : null,
    recurrenceRrule: draft.due.kind === 'on' ? draft.due.repeat : null,
    priority: draft.priority === Priority.Neutral ? null : draft.priority,
    tagIds: map(draft.tagIds, (id) => id),
    teamId: draft.teamId || props.defaultTeamId,
  })
  closePanels()
}
</script>
