<template>
  <div>
    <div class="mb-3 flex rounded-md border p-0.5 text-sm">
      <span class="flex-1 rounded-sm bg-selected py-1 text-center font-medium">Date</span>
    </div>

    <div v-if="page === 'time'" class="mb-2 max-h-52 overflow-y-auto rounded-lg border">
      <button
        v-for="slot in dateView.timeSlots"
        :key="slot.id"
        type="button"
        class="flex min-h-11 w-full items-center justify-between px-3 text-sm hover:bg-selected active:bg-selected"
        :class="slot.selected ? 'text-accent' : 'text-primary'"
        @mousedown.prevent
        @click="pick(slot)"
      >
        {{ slot.label }}
        <Check v-if="slot.selected" class="h-4 w-4" />
      </button>
    </div>
    <p v-if="page === 'time'" class="mb-3 px-1 text-sm text-secondary">{{ dateView.zoneLabel }}</p>

    <div v-else-if="page === 'repeat'" class="mb-2 overflow-hidden rounded-lg border">
      <button
        v-for="choice in dateView.repeatRows"
        :key="choice.id"
        type="button"
        class="block min-h-11 w-full px-3 text-left text-sm hover:bg-selected active:bg-selected"
        :class="choice.selected ? 'text-accent' : 'text-primary'"
        @mousedown.prevent
        @click="pick(choice)"
      >
        {{ choice.label }}
      </button>
    </div>

    <template v-else>
      <div class="mb-3 grid grid-cols-4 gap-2">
        <button
          v-for="quick in dateView.quickPicks"
          :key="quick.id"
          type="button"
          class="flex min-h-11 items-center justify-center rounded-lg text-secondary hover:bg-selected hover:text-primary active:bg-selected"
          :title="quick.label"
          :aria-label="quick.label"
          @mousedown.prevent
          @click="pick(quick)"
        >
          <Sun v-if="quickName(quick.command) === 'today'" class="h-5 w-5" />
          <Sunrise v-else-if="quickName(quick.command) === 'tomorrow'" class="h-5 w-5" />
          <span v-else-if="quickName(quick.command) === 'plus7'" class="text-xs font-semibold">+7</span>
          <Moon v-else class="h-5 w-5" />
        </button>
      </div>
      <div class="mb-2 flex items-center justify-between px-1">
        <p class="text-sm font-medium">{{ dateView.heading }}</p>
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-secondary hover:bg-selected active:bg-selected"
            aria-label="Previous month"
            @mousedown.prevent
            @click="anchorMs = dateView.previousMonthAnchorMs"
          >
            <ChevronLeft class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-secondary hover:bg-selected active:bg-selected"
            aria-label="Today"
            @mousedown.prevent
            @click="anchorMs = dateView.todayAnchorMs"
          >
            <Circle class="h-3 w-3" />
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm text-secondary hover:bg-selected active:bg-selected"
            aria-label="Next month"
            @mousedown.prevent
            @click="anchorMs = dateView.nextMonthAnchorMs"
          >
            <ChevronRight class="h-4 w-4" />
          </button>
        </div>
      </div>
      <div class="mb-1 grid grid-cols-7 text-center text-xs text-secondary">
        <span v-for="day in dateView.weekdays" :key="day">{{ day.slice(0, 1) }}</span>
      </div>
      <div class="mb-2 grid grid-cols-7">
        <button
          v-for="cell in dateView.cells"
          :key="cell.id"
          type="button"
          class="mx-auto flex min-h-11 min-w-11 items-center justify-center rounded-full text-sm active:bg-selected"
          :class="dayClass(cell)"
          @mousedown.prevent
          @click="pick(cell)"
        >
          {{ cell.day }}
        </button>
      </div>
    </template>

    <div class="flex min-h-11 md:min-h-8 items-center gap-2 rounded-sm px-2 text-base md:text-sm hover:bg-selected">
      <button
        type="button"
        class="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left active:bg-selected"
        @mousedown.prevent
        @click="page = page === 'time' ? 'calendar' : 'time'"
      >
        <Clock class="h-4 w-4 text-secondary" />
        <span :class="dateView.timeLabel ? 'text-accent' : ''">{{ dateView.timeLabel || 'Time' }}</span>
      </button>
      <button
        v-if="dateView.clearTime"
        type="button"
        class="inline-flex min-h-11 min-w-11 items-center justify-center text-secondary active:bg-selected"
        aria-label="Clear time"
        @mousedown.prevent
        @click="emit('command', { command: dateView.clearTime, dismiss: false })"
      >
        <X class="h-3.5 w-3.5" />
      </button>
      <ChevronRight v-else class="h-4 w-4 text-secondary" />
    </div>
    <button
      type="button"
      class="flex min-h-11 md:min-h-8 w-full items-center gap-2 rounded-sm px-2 text-base md:text-sm hover:bg-selected active:bg-selected"
      @mousedown.prevent
      @click="page = page === 'repeat' ? 'calendar' : 'repeat'"
    >
      <Repeat class="h-4 w-4 text-secondary" />
      <span :class="dateView.repeatLabel ? 'text-accent' : ''">{{ dateView.repeatLabel || 'Repeat' }}</span>
      <ChevronRight class="ml-auto h-4 w-4 text-secondary" />
    </button>
    <div class="mt-3 flex gap-2">
      <button
        type="button"
        class="h-11 md:h-8 flex-1 rounded-md border text-sm active:bg-selected"
        @mousedown.prevent
        @click="emit('command', { command: dateView.clearDue, dismiss: false })"
      >
        Clear
      </button>
      <button
        type="button"
        class="h-11 md:h-8 flex-1 rounded-md bg-accent text-sm font-medium text-on-accent hover:bg-accent-hover"
        @mousedown.prevent
        @click="emit('close')"
      >
        OK
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { planTickMenu, type TaskFields, type TickDatePage, type TickFieldCommand } from '@karine/task-logic/tick-menu'
import { Check, ChevronLeft, ChevronRight, Circle, Clock, Moon, Repeat, Sun, Sunrise, X } from 'lucide-vue-next'

const props = defineProps<{
  fields: TaskFields
  initialPage: TickDatePage
  clock: { nowMs: number; timezone: string }
}>()

const emit = defineEmits<{
  command: [event: { command: TickFieldCommand; dismiss: boolean }]
  close: []
}>()

const page = ref<TickDatePage>(props.initialPage)
const anchorMs = ref(props.fields.due.kind === 'on' ? props.fields.due.dueTimeMs : props.clock.nowMs)

watch(
  () => props.initialPage,
  (next) => {
    page.value = next
  },
)

const dateView = computed(() => {
  const view = planTickMenu({
    kind: 'date',
    page: page.value,
    anchorMs: anchorMs.value,
    fields: props.fields,
    clock: props.clock,
  })
  if (view.kind !== 'date') throw new Error('expected date menu')
  return view
})

const pick = (entry: { command: TickFieldCommand; dismiss: boolean; nextPage: TickDatePage | null }) => {
  if (entry.nextPage) page.value = entry.nextPage
  emit('command', { command: entry.command, dismiss: entry.dismiss })
}

const quickName = (command: TickFieldCommand) => (command.type === 'setQuick' ? command.quick : null)

const dayClass = (cell: { selected: boolean; inMonth: boolean; isToday: boolean }) => {
  if (cell.selected) return 'bg-accent text-on-accent'
  if (!cell.inMonth) return 'text-tertiary'
  if (cell.isToday) return 'text-accent hover:bg-selected'
  return 'text-primary hover:bg-selected'
}
</script>
