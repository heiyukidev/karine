<template>
  <DialogRoot :open="open" @update:open="onOpenChange">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-modal bg-scrim/60" />
      <DialogContent
        class="fixed left-1/2 top-[12vh] z-modal w-full max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border bg-overlay shadow-popover outline-none"
        @mousedown="onPanelMouseDown"
      >
        <VisuallyHidden>
          <DialogTitle>Schedule start</DialogTitle>
        </VisuallyHidden>
        <VisuallyHidden>
          <DialogDescription>Set a start date, time, or repeat.</DialogDescription>
        </VisuallyHidden>
        <div class="flex items-center gap-2 border-b border-subtle px-3">
          <Command class="h-4 w-4 text-tertiary" />
          <input
            ref="inputRef"
            v-model="query"
            class="field-control min-h-12 flex-1 bg-transparent text-base text-primary outline-none placeholder:text-tertiary"
            placeholder="tomorrow 4pm every week"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            :disabled="!canEdit"
            @keydown.enter.prevent="commitEnter"
          />
        </div>
        <div class="flex items-center justify-between gap-2 border-b border-subtle px-4 py-2">
          <div aria-live="polite">
            <div class="text-xs text-tertiary">Currently</div>
            <div class="text-base md:text-sm text-accent">{{ currentLabel }}</div>
          </div>
          <button
            v-if="currentDueTimeMs != null"
            type="button"
            class="min-h-11 md:min-h-8 shrink-0 rounded-md border px-3 text-sm text-primary hover:bg-selected disabled:opacity-55"
            :disabled="!canEdit"
            @click="commitClearDate"
          >
            Clear date
          </button>
        </div>
        <div class="flex gap-2 px-3 py-2">
          <button
            type="button"
            class="min-h-11 md:min-h-8 rounded-md px-3 text-sm"
            :class="tab === 'suggest' ? 'bg-selected text-primary' : 'text-secondary hover:text-primary'"
            @click="tab = 'suggest'"
          >
            Suggestions
          </button>
          <button
            type="button"
            class="min-h-11 md:min-h-8 rounded-md px-3 text-sm"
            :class="tab === 'calendar' ? 'bg-selected text-primary' : 'text-secondary hover:text-primary'"
            @click="tab = 'calendar'"
          >
            Calendar
          </button>
        </div>
        <div v-if="tab === 'suggest'" class="max-h-[50vh] overflow-y-auto pb-2">
          <button
            v-for="row in suggestions"
            :key="row.id"
            type="button"
            class="flex min-h-11 md:min-h-9 w-full items-center justify-between px-4 text-left hover:bg-selected disabled:opacity-55"
            :disabled="!canEdit"
            @click="commitSuggestion(row)"
          >
            <span class="text-base md:text-sm text-primary">{{ row.title }}</span>
            <span class="text-xs text-tertiary">{{ row.subtitle }}</span>
          </button>
          <div class="px-4 py-3">
            <div class="mb-2 text-xs text-tertiary">Repeat after a day is set</div>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="choice in recurrenceChoices"
                :key="choice.id"
                type="button"
                class="min-h-11 md:min-h-8 rounded-md border px-3 text-sm disabled:opacity-55"
                :class="
                  isDueScheduleRecurrenceSelected(choice, currentRecurrenceRrule)
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'text-primary hover:bg-selected'
                "
                :disabled="!canEdit"
                @click="commitRecurrence(choice)"
              >
                {{ choice.label }}
              </button>
            </div>
          </div>
        </div>
        <div v-else class="px-4 pb-4">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-sm text-secondary">{{ month.heading }}</span>
            <div>
              <button
                type="button"
                class="min-h-11 min-w-11 text-primary"
                aria-label="Previous month"
                @click="monthAnchorMs = month.previousMonthAnchorMs"
              >
                ‹
              </button>
              <button
                type="button"
                class="min-h-11 min-w-11 text-primary"
                aria-label="Next month"
                @click="monthAnchorMs = month.nextMonthAnchorMs"
              >
                ›
              </button>
            </div>
          </div>
          <div class="grid grid-cols-7 text-center text-xs text-tertiary">
            <span v-for="day in month.weekdays" :key="day">{{ day }}</span>
          </div>
          <div class="grid grid-cols-7">
            <button
              v-for="cell in month.cells"
              :key="cell.dayStartMs"
              type="button"
              class="m-0.5 h-9 rounded-md text-sm disabled:opacity-55"
              :class="[
                cell.inMonth ? 'text-primary' : 'text-tertiary',
                cell.dayStartMs === selectedDayStartMs ? 'bg-accent text-on-accent' : 'hover:bg-selected',
              ]"
              :disabled="!canEdit"
              @click="commitCalendarDay(cell.dayStartMs)"
            >
              {{ cell.day }}
            </button>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script lang="ts" setup>
import { computed, nextTick, ref, watch } from 'vue'
import { get } from 'lodash'
import { Command } from 'lucide-vue-next'
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  VisuallyHidden,
} from 'reka-ui'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import {
  applyDueSchedule,
  formatDueScheduleCurrent,
  isDueScheduleRecurrenceSelected,
  parseDueScheduleQuery,
  planDueScheduleMonth,
  planDueScheduleRecurrenceChoices,
  planDueScheduleSuggestions,
  type DueScheduleApplyEvent,
  type DueScheduleFormValues,
  type DueScheduleRecurrenceChoice,
  type DueScheduleSuggestion,
} from '@karine/task-logic/composer'

const props = defineProps<{
  open: boolean
  canEdit: boolean
  currentDueTimeMs: number | null
  currentRecurrenceRrule: string | null
}>()

const emit = defineEmits<{
  close: []
  apply: [values: DueScheduleFormValues]
}>()

const query = ref('')
const tab = ref<'suggest' | 'calendar'>('suggest')
const monthAnchorMs = ref(Date.now())
const inputRef = ref<HTMLInputElement | null>(null)

const clock = computed(() => ({ nowMs: Date.now(), timezone: getUserTimezone() }))

const suggestions = computed(() =>
  planDueScheduleSuggestions({
    query: query.value,
    clock: clock.value,
    currentDueTimeMs: props.currentDueTimeMs,
    currentRecurrenceRrule: props.currentRecurrenceRrule,
  }),
)

const parsed = computed(() => parseDueScheduleQuery({ query: query.value, clock: clock.value }))

const recurrenceChoices = computed(() =>
  planDueScheduleRecurrenceChoices({
    dueTimeMs: get(parsed.value, 'dueTimeMs') ?? props.currentDueTimeMs,
    clock: clock.value,
  }),
)

const month = computed(() => planDueScheduleMonth({ anchorMs: monthAnchorMs.value, clock: clock.value }))

const currentLabel = computed(() =>
  formatDueScheduleCurrent({
    dueTimeMs: props.currentDueTimeMs,
    recurrenceRrule: props.currentRecurrenceRrule,
    clock: clock.value,
  }),
)

const selectedDayStartMs = computed(() => {
  const dueTimeMs = props.currentDueTimeMs
  if (dueTimeMs == null) return null
  return startOfLocalDay(dueTimeMs, clock.value.timezone)
})

const focusQuery = () => {
  const input = inputRef.value
  if (!input || input.disabled) return
  input.focus({ preventScroll: true })
}

const onOpenChange = (next: boolean) => {
  if (!next) emit('close')
}

const onPanelMouseDown = (event: MouseEvent) => {
  if (!props.canEdit) return
  const input = inputRef.value
  if (!input || get(event, 'target') === input) return
  event.preventDefault()
}

const applyState = () => ({
  query: query.value,
  clock: clock.value,
  currentDueTimeMs: props.currentDueTimeMs,
  currentRecurrenceRrule: props.currentRecurrenceRrule,
})

const commitApply = (event: DueScheduleApplyEvent) => {
  if (!props.canEdit) return
  const next = applyDueSchedule(applyState(), event)
  if (next) emit('apply', next)
}

const commitEnter = () => {
  commitApply({ type: 'enter' })
}

const commitClearDate = () => {
  commitApply({ type: 'clear' })
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    query.value = ''
    tab.value = 'suggest'
    monthAnchorMs.value = props.currentDueTimeMs ?? Date.now()
    void nextTick(focusQuery)
  },
)

const commitSuggestion = (row: DueScheduleSuggestion) => {
  commitApply({ type: 'suggestion', suggestion: row })
}

const commitRecurrence = (choice: DueScheduleRecurrenceChoice) => {
  commitApply({ type: 'recurrence', choice })
}

const commitCalendarDay = (dayStartMs: number) => {
  commitApply({ type: 'calendar', dayStartMs })
}
</script>
