<template>
  <ListFrame>
    <div ref="ledgerRoot" tabindex="-1" class="w-full max-w-3xl mx-auto px-4 py-6 outline-none">
      <div class="mb-4 flex items-center justify-between gap-2">
        <h1 class="text-4xl font-serif font-normal tracking-tight text-primary">Habits</h1>
        <div class="ml-auto flex items-center gap-2">
          <button
            v-if="archivedCount > 0"
            type="button"
            class="flex min-h-11 wide:min-h-8 shrink-0 items-center gap-1 rounded-md px-2 text-sm text-secondary hover:bg-hover hover:text-primary"
            @click="showArchived = !showArchived"
          >
            {{ archivedLabel }}
          </button>
          <button
            type="button"
            class="flex min-h-11 wide:min-h-8 shrink-0 items-center gap-1 rounded-md bg-accent px-3 text-base wide:text-sm font-medium text-on-accent"
            @click="isCreateOpen = true"
          >
            <Plus class="h-4 w-4" aria-hidden="true" />
            New habit
          </button>
        </div>
      </div>
      <HabitModal v-model:isOpen="isCreateOpen" :org-id="orgId" />
      <HabitModal v-model:isOpen="isEditOpen" :org-id="orgId" :habit="editedHabit" />

      <p v-if="isLoading" class="text-secondary">Loading habits…</p>
      <p v-else-if="shownHabits.length === 0" class="text-secondary">
        {{ habits.length === 0 ? 'No habits yet.' : 'Every habit is archived.' }}
      </p>

      <div v-else class="border-t border-subtle">
        <section
          v-for="habit in shownHabits"
          :key="habit._id"
          :data-habit-id="habit._id"
          :aria-label="habit.title"
          class="border-b border-subtle"
        >
          <!-- Under 768px the period bars and the count take a line of their own, so the title shares its line only
               with Done. That line shows every period the wide row does: each tap area is 44px (32px under a mouse)
               where it fits and narrows evenly where it doesn't. Under a mouse, from 640px, the whole row fits on one
               line. -->
          <div class="flex min-h-11 flex-wrap items-center gap-x-2 fine:min-h-8 compact:flex-nowrap wide:flex-nowrap">
            <button
              type="button"
              class="flex min-h-11 fine:min-h-8 min-w-0 flex-1 basis-0 items-center gap-2 text-left active:opacity-70"
              :aria-expanded="openHabitId === habit._id"
              @click="toggle(habit._id)"
            >
              <ChevronRight
                class="h-3.5 w-3.5 shrink-0 text-tertiary transition-transform"
                :class="openHabitId === habit._id && 'rotate-90'"
                aria-hidden="true"
              />
              <span class="min-w-0 truncate font-semibold text-primary">{{ habit.title }}</span>
              <span
                v-if="HABIT_LEDGER_PHASE_LABELS[habit.phase]"
                class="shrink-0 rounded-sm bg-hover px-1.5 text-xs leading-5 text-secondary"
              >
                {{ HABIT_LEDGER_PHASE_LABELS[habit.phase] }}
              </span>
              <span
                v-if="habitLedgerPastTarget(habit)"
                class="hidden shrink-0 rounded-sm bg-hover px-1.5 text-xs leading-5 text-warning wide:inline"
              >
                Past target
              </span>
            </button>

            <span class="order-2 basis-full compact:hidden wide:hidden" aria-hidden="true" />
            <span
              class="order-3 flex min-w-0 flex-1 items-end fine:flex-none compact:order-none wide:order-none wide:flex-none"
            >
              <!-- The bar keeps its size; the button around it is the tap area (up to 44px for a finger, 32px for a
                   mouse or wide). -->
              <button
                v-for="period in oldestFirst(habit.recentPeriods)"
                :key="period.startMs"
                type="button"
                class="flex h-11 min-w-0 max-w-11 flex-1 items-center justify-center fine:h-8 fine:w-8 fine:flex-none wide:h-8 wide:w-8 wide:flex-none"
                :aria-pressed="isMarked(habit._id, period.startMs)"
                :aria-label="`${periodTitle(habit, period.startMs)}, ${period.count} of ${habit.target}`"
                :title="`${periodTitle(habit, period.startMs)} · ${period.count}/${habit.target}`"
                @click="markPeriod(habit._id, period.startMs)"
              >
                <span
                  class="relative h-6 w-4 shrink-0 overflow-hidden rounded-sm bg-hover"
                  :class="
                    isMarked(habit._id, period.startMs) &&
                    'ring-1 ring-offset-1 ring-offset-transparent ring-[rgb(var(--text))]'
                  "
                >
                  <span
                    class="absolute inset-x-0 bottom-0"
                    :class="period.count >= habit.target ? 'bg-success' : 'bg-[rgb(var(--text-secondary))]'"
                    :style="{ height: `${Math.min(1, period.count / habit.target) * 100}%` }"
                  />
                </span>
              </button>
            </span>

            <span
              class="order-3 ml-auto w-12 shrink-0 text-right tabular-nums fine:ml-0 compact:order-none wide:order-none wide:ml-0"
              :class="countClass(habit)"
            >
              <span class="text-base font-semibold">{{ habit.count }}</span
              ><span :class="habit.count >= habit.target ? 'opacity-70' : 'text-tertiary'">/{{ habit.target }}</span
              ><span class="sr-only">{{ ' ' + currentWord(habit) }}</span>
            </span>
            <span class="hidden w-20 shrink-0 text-xs text-tertiary wide:block" aria-hidden="true">
              {{ currentWord(habit) }}
            </span>

            <span class="flex w-28 shrink-0 justify-end gap-0.5 fine:w-24 wide:w-24">
              <!-- Undo sits before Done, so Done keeps the row's right edge while Undo is hidden. -->
              <button
                type="button"
                aria-label="Undo"
                title="Undo last check"
                class="flex h-11 w-11 fine:h-8 fine:w-8 wide:h-8 wide:w-8 items-center justify-center rounded-md text-tertiary hover:bg-hover hover:text-primary disabled:opacity-50"
                :class="habit.count > 0 ? '' : 'invisible'"
                :disabled="isPendingFor(habit._id) || habit.count === 0"
                @click="undo({ habitId: habit._id })"
              >
                <Undo2 class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                v-if="habitLedgerCanCheck(habit.phase)"
                type="button"
                class="min-h-11 fine:min-h-8 wide:min-h-8 rounded-md border border-subtle px-3 text-sm font-medium text-primary hover:bg-hover active:opacity-70 disabled:opacity-50"
                :disabled="isPendingFor(habit._id)"
                @click="done({ habitId: habit._id })"
              >
                Done
              </button>
            </span>
          </div>

          <div v-if="openHabitId === habit._id" class="pb-3 wide:pl-6">
            <div
              v-for="period in threadPeriods(habit)"
              :key="period.startMs"
              class="flex min-h-8 flex-nowrap items-center gap-x-2 rounded-md"
              :class="isMarked(habit._id, period.startMs) && '-mx-2 bg-selected px-2'"
            >
              <span
                class="w-20 shrink-0 truncate text-sm leading-tight wide:w-28"
                :class="period.startMs === habit.periodStartMs ? 'font-medium text-primary' : 'text-secondary'"
              >
                <span class="hidden wide:inline">{{ periodTitle(habit, period.startMs) }}</span>
                <span class="wide:hidden">{{ phonePeriodTitle(habit, period.startMs) }}</span>
              </span>
              <HabitPeriodChips
                class="basis-0"
                :entries="period.entries"
                :timezone="habit.timezone"
                :daily="habit.rrule.startsWith('FREQ=DAILY')"
                :disabled="isPendingFor(habit._id) || isLinkPending"
                @set-counting="setCounting"
                @unlink="unlink"
                @undo="undoFromThread"
              />
              <button
                v-if="habitLedgerCanCheck(habit.phase)"
                type="button"
                :aria-label="`Add a check to ${lowerFirst(periodTitle(habit, period.startMs))}`"
                :title="`Add a check to ${lowerFirst(periodTitle(habit, period.startMs))}`"
                class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-tertiary hover:bg-hover hover:text-primary disabled:opacity-50"
                :disabled="isPendingFor(habit._id)"
                @click="addToPeriod({ habitId: habit._id, periodStartMs: period.startMs })"
              >
                <Plus class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span
                class="w-10 shrink-0 text-right text-sm tabular-nums"
                :class="period.count >= habit.target ? 'text-success' : 'text-secondary'"
              >
                {{ period.count }}/{{ habit.target }}
              </span>
            </div>

            <div class="mt-3 flex flex-nowrap items-start gap-2">
              <HabitReminders class="min-w-0 flex-1 basis-0" :habit="habit" />
              <button
                type="button"
                class="min-h-11 fine:min-h-7 wide:min-h-7 shrink-0 rounded-md px-2 text-sm text-secondary hover:bg-hover hover:text-primary disabled:opacity-50"
                :disabled="isPendingFor(habit._id)"
                @click="openEdit(habit._id)"
              >
                Edit
              </button>
              <button
                v-for="verb in habitLedgerVerbs(habit.phase)"
                :key="verb"
                type="button"
                class="min-h-11 fine:min-h-7 wide:min-h-7 shrink-0 rounded-md px-2 text-sm text-secondary hover:bg-hover hover:text-primary disabled:opacity-50"
                :disabled="isPendingFor(habit._id)"
                :data-verb="verb"
                @click="takeVerb(verb, habit._id)"
              >
                {{ HABIT_LEDGER_VERB_LABELS[verb] }}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </ListFrame>
</template>

<script lang="ts" setup>
import { computed, nextTick, ref } from 'vue'
import { useRoute } from 'vue-router'
import { filter, find, lowerFirst, map, reject, reverse } from 'lodash'
import { ChevronRight, Plus, Undo2 } from 'lucide-vue-next'
import {
  HABIT_LEDGER_PHASE_LABELS,
  HABIT_LEDGER_VERB_LABELS,
  habitThreadPeriods,
  habitLedgerCanCheck,
  habitLedgerPastTarget,
  habitLedgerVerbs,
  habitPeriodTitle,
  type HabitLedgerVerb,
} from '@karine/task-logic/habits-chrome'
import type { Id } from '@convex/dataModel'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '@convex/api'
import ListFrame from '@/components/tasks/ListFrame.vue'
import HabitModal from '@/views/org/habitLedger/HabitModal.vue'
import HabitPeriodChips from '@/views/org/habitLedger/HabitPeriodChips.vue'
import HabitReminders from '@/views/org/habitLedger/HabitReminders.vue'
import { useHabitHistory, useHabitLedger, useHabitLedgerWrites } from '@/hooks/habitLedger.hooks'
import { useHabitLinksForHabit, useHabitLinkWrites } from '@/hooks/useHabitLinks'

type LedgerRow = FunctionReturnType<typeof api.habitLedger.ledger>[number]

const route = useRoute()
const orgId = route.params.orgId as string
const { habits, isLoading, asOfMs } = useHabitLedger(orgId)
const openHabitId = ref<Id<'habits'> | null>(null)
const markedStartMs = ref<number | null>(null)
const { periods } = useHabitHistory(openHabitId, asOfMs)
const { done, undo, addToPeriod, lifecycle, isPendingFor } = useHabitLedgerWrites()
const { links } = useHabitLinksForHabit(openHabitId)
const { setCounting, unlink, isPending: isLinkPending } = useHabitLinkWrites()

const undoFromThread = ({ habitId, checkId }: { habitId: string; checkId: string }) =>
  undo({ habitId: habitId as Id<'habits'>, checkId: checkId as Id<'habitChecks'> })

const threadPeriods = (habit: LedgerRow) =>
  habitThreadPeriods({
    timezone: habit.timezone,
    periods: map(periods.value, (period) => ({
      ...period,
      checks: map(period.checks, (check) => ({ ...check, habitId: habit._id, title: check.taskTitle })),
    })),
    links: map(links.value, (row) => ({
      _id: row._id,
      linkedAt: row.linkedAt,
      counting: row.counting,
      title: row.taskTitle,
    })),
  })

const isCreateOpen = ref(false)

const isEditOpen = ref(false)
const editedHabitId = ref<Id<'habits'> | null>(null)
const editedHabit = computed(() => find(habits.value, { _id: editedHabitId.value ?? undefined }))
const openEdit = (habitId: Id<'habits'>) => {
  editedHabitId.value = habitId
  isEditOpen.value = true
}

// Archived Habits stay out of the ledger until the User asks for them.
const showArchived = ref(false)
const archivedCount = computed(() => filter(habits.value, { phase: 'archived' }).length)
const shownHabits = computed(() => (showArchived.value ? habits.value : reject(habits.value, { phase: 'archived' })))
const archivedLabel = computed(() => (showArchived.value ? 'Hide archived' : `Show archived (${archivedCount.value})`))

// A verb swaps its own button (Archive for Restore, End for Resume), and Archive with archived Habits hidden takes
// the whole row away. Focus lost that way goes to the same verb if it is still there (a failed one), else the row's
// new verb, else the next row (or the one before, or the ledger), so it never drops out of the ledger. Once the User
// clicks or tabs outside the ledger while the verb runs, focus is theirs and stays put.
const ledgerRoot = ref<HTMLElement>()
const takeVerb = async (verb: HabitLedgerVerb, habitId: Id<'habits'>) => {
  const ids = map(shownHabits.value, '_id')
  const at = ids.indexOf(habitId)
  const nextId = ids[at + 1] ?? ids[at - 1]
  let leftLedger = false
  const noteLeaving = (event: Event) => {
    if (!ledgerRoot.value?.contains(event.target as Node)) leftLedger = true
  }
  document.addEventListener('pointerdown', noteLeaving, true)
  document.addEventListener('focusin', noteLeaving, true)
  try {
    await lifecycle[verb]({ habitId })
  } finally {
    document.removeEventListener('pointerdown', noteLeaving, true)
    document.removeEventListener('focusin', noteLeaving, true)
  }
  const rowLeft = !find(shownHabits.value, { _id: habitId })
  if (rowLeft && openHabitId.value === habitId) openHabitId.value = null
  await nextTick()
  if (leftLedger || (document.activeElement && document.activeElement !== document.body)) return
  const row = (id: string | undefined) =>
    id ? ledgerRoot.value?.querySelector<HTMLElement>(`section[data-habit-id="${id}"]`) : undefined
  const target = rowLeft
    ? row(nextId)?.querySelector<HTMLElement>('button[aria-expanded]')
    : (row(habitId)?.querySelector<HTMLElement>(`button[data-verb="${verb}"]`) ??
      row(habitId)?.querySelector<HTMLElement>('button[data-verb]'))
  ;(target ?? ledgerRoot.value)?.focus()
}

const toggle = (habitId: Id<'habits'>) => {
  openHabitId.value = openHabitId.value === habitId ? null : habitId
  markedStartMs.value = null
}

const isMarked = (habitId: Id<'habits'>, startMs: number) =>
  openHabitId.value === habitId && markedStartMs.value === startMs

const markPeriod = (habitId: Id<'habits'>, startMs: number) => {
  if (isMarked(habitId, startMs)) {
    markedStartMs.value = null
    return
  }
  openHabitId.value = habitId
  markedStartMs.value = startMs
}

const oldestFirst = (recent: LedgerRow['recentPeriods']) => reverse([...recent])

const periodTitle = (habit: LedgerRow, startMs: number) =>
  habitPeriodTitle({ rrule: habit.rrule, timezone: habit.timezone, startMs, currentStartMs: habit.periodStartMs })

const phonePeriodTitle = (habit: LedgerRow, startMs: number) =>
  periodTitle(habit, startMs).replace(/^(Week of|From) /, '')

const currentWord = (habit: LedgerRow) => lowerFirst(periodTitle(habit, habit.periodStartMs))

const countClass = (habit: LedgerRow) => {
  if (habitLedgerPastTarget(habit)) return 'text-warning wide:text-success'
  return habit.count >= habit.target ? 'text-success' : 'text-primary'
}
</script>
