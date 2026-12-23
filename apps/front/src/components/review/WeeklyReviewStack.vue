<template>
  <section aria-label="Weekly review cards" class="flex flex-col gap-4">
    <p v-if="isLoading" class="text-secondary">Loading…</p>

    <template v-else-if="completedOutcome">
      <p class="text-lg text-primary" role="status">
        {{ completedOutcome === 'finished' ? 'Weekly review is done.' : 'Weekly review ended.' }}
      </p>
      <div>
        <button type="button" :class="secondaryButtonClass" @click="goToToday">Go to Today</button>
      </div>
    </template>

    <template v-else-if="view.current && view.currentCard">
      <ol class="flex flex-wrap gap-2 text-sm" aria-label="Sections">
        <li
          v-for="entry in view.sections"
          :key="entry.section"
          class="rounded-full border px-3 py-1"
          :class="
            entry.section === view.current.section
              ? 'border-accent text-primary font-medium'
              : 'border-subtle text-tertiary'
          "
          :aria-current="entry.section === view.current.section ? 'step' : undefined"
          :data-weekly-section="entry.section"
        >
          {{ entry.label }}
          <span class="tabular-nums">· {{ sectionStatus(entry) }}</span>
        </li>
      </ol>

      <div class="flex items-center gap-3">
        <div
          class="h-1.5 flex-1 overflow-hidden rounded-full bg-hover"
          role="progressbar"
          :aria-valuemin="1"
          :aria-valuemax="view.current.total"
          :aria-valuenow="view.cardIndex"
          :aria-label="`${view.current.label} card ${view.progressLabel}`"
        >
          <div class="h-full rounded-full bg-accent transition-all duration-fast" :style="{ width: progressWidth }" />
        </div>
        <span class="text-sm text-secondary tabular-nums" data-review-progress>{{ view.progressLabel }}</span>
      </div>

      <article
        :key="String(view.currentCard._id)"
        class="rounded-lg border border-subtle bg-card p-5"
        :aria-label="heading.title"
        data-review-card
      >
        <p class="text-sm text-secondary">{{ view.current.label }}</p>
        <h2 class="mt-1 text-2xl font-serif font-normal tracking-tight text-primary break-words">
          {{ heading.title }}
        </h2>
        <p v-if="habitCard" class="mt-1 text-sm text-tertiary tabular-nums" data-habit-target>
          {{ missedHabitTargetLabel(habitCard, Date.now()) }}
        </p>
        <p v-else-if="heading.detail" class="mt-1 text-sm text-tertiary">{{ heading.detail }}</p>
      </article>

      <div class="flex flex-wrap gap-2" role="group" aria-label="Decisions">
        <button
          v-for="control in controls"
          :key="control.decision"
          type="button"
          :class="secondaryButtonClass"
          :aria-keyshortcuts="control.key.toUpperCase()"
          :disabled="actionsDisabled"
          @click="choose(control.decision)"
        >
          <span>{{ control.label }}</span>
          <kbd class="ml-2 rounded-sm border border-subtle px-1 text-xs text-tertiary" aria-hidden="true">
            {{ control.key.toUpperCase() }}
          </kbd>
        </button>
      </div>

      <form v-if="isPickingDate" class="flex flex-wrap items-center gap-2" @submit.prevent="applyPickedDate">
        <input
          ref="dateInput"
          v-model="pickedDate"
          type="date"
          :min="earliestPickDate"
          aria-label="Start date"
          class="min-h-11 md:min-h-9 rounded-md bg-card border border-subtle px-3 text-base md:text-sm text-primary"
          @keydown.esc.prevent.stop="isPickingDate = false"
        />
        <button type="submit" :class="primaryButtonClass" :disabled="!canApplyPickedDate || actionsDisabled">
          Set start
        </button>
        <button type="button" :class="secondaryButtonClass" @click="isPickingDate = false">Cancel</button>
      </form>

      <form
        v-if="isLoweringTarget && habitCard"
        class="flex flex-wrap items-center gap-2"
        @submit.prevent="applyLoweredTarget"
      >
        <input
          ref="targetInput"
          v-model.number="loweredTarget"
          type="number"
          inputmode="numeric"
          min="1"
          :max="habitCard.target - 1"
          step="1"
          aria-label="New target"
          class="min-h-11 md:min-h-9 w-24 rounded-md bg-card border border-subtle px-3 text-base md:text-sm text-primary tabular-nums"
          @keydown.esc.prevent.stop="isLoweringTarget = false"
        />
        <button type="submit" :class="primaryButtonClass" :disabled="!!loweredTargetRefusal || actionsDisabled">
          Set target
        </button>
        <button type="button" :class="secondaryButtonClass" @click="isLoweringTarget = false">Cancel</button>
        <p v-if="loweredTargetRefusal" class="w-full text-sm text-secondary" role="status">
          {{ loweredTargetRefusal }}
        </p>
      </form>

      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          :class="ghostButtonClass"
          :aria-keyshortcuts="SKIP_SECTION_KEY.toUpperCase()"
          :disabled="actionsDisabled"
          @click="skipSection"
        >
          Skip {{ view.current.label }}
          <kbd class="ml-2 rounded-sm border border-subtle px-1 text-xs text-tertiary" aria-hidden="true">
            {{ SKIP_SECTION_KEY.toUpperCase() }}
          </kbd>
        </button>
        <button type="button" :class="ghostButtonClass" aria-keyshortcuts="Escape" @click="endReview">
          End review
          <kbd class="ml-2 rounded-sm border border-subtle px-1 text-xs text-tertiary" aria-hidden="true">Esc</kbd>
        </button>
      </div>
    </template>

    <template v-else-if="view.hasCards || isCompleting">
      <p class="text-secondary" role="status">Saving…</p>
    </template>

    <template v-else>
      <p class="text-secondary">
        No Tasks without a date, stale Lists, missed Habit targets or Paused Series to review.
      </p>
      <div>
        <button type="button" :class="primaryButtonClass" :disabled="isCompleting" @click="finish">
          Mark as reviewed
        </button>
      </div>
    </template>
  </section>
</template>

<script lang="ts" setup>
import { computed, nextTick, ref, toRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useEventListener } from '@vueuse/core'
import { getUserTimezone } from '@karine/datetime'
import type { WeeklyReviewSectionProgress } from '@karine/task-logic/weekly-review'
import {
  MISSED_HABIT_TARGET_DECISION,
  REVIEW_DECISION,
  lowerHabitTargetRefusal,
  type WeeklyReviewDecision,
} from '@karine/types/catch-up'
import { isMissedHabitTargetCard } from '@/hooks/review.hooks'
import { useWeeklyReviewStack } from '@/hooks/useWeeklyReviewStack'
import { missedHabitTargetLabel } from '@karine/task-logic/habits-chrome'
import { weeklyReviewCardHeading } from '@karine/task-logic/review-card'
import { reviewDecisionForKey, reviewEarliestPickDate } from '@/logic/review'

const props = defineProps<{ orgId: string }>()

const SKIP_SECTION_KEY = 'n'

const primaryButtonClass =
  'inline-flex items-center min-h-11 md:min-h-9 px-4 rounded-md bg-accent text-base md:text-sm text-on-accent hover:bg-accent-hover disabled:opacity-50'
const secondaryButtonClass =
  'inline-flex items-center min-h-11 md:min-h-9 px-3 rounded-md border border-subtle text-base md:text-sm text-primary hover:bg-hover disabled:opacity-50'
const ghostButtonClass =
  'inline-flex items-center min-h-11 md:min-h-9 px-3 rounded-md text-base md:text-sm text-secondary hover:bg-hover disabled:opacity-50'

const router = useRouter()
const orgId = toRef(props, 'orgId')
const {
  view,
  controls,
  actionsDisabled,
  isLoading,
  completedOutcome,
  isCompleting,
  run,
  skipSection,
  finish,
  dismiss,
} = useWeeklyReviewStack({ orgId })

const heading = computed(() =>
  view.value.current && view.value.currentCard
    ? weeklyReviewCardHeading(view.value.current.section, view.value.currentCard, Date.now())
    : { title: '' },
)

const progressWidth = computed(() => {
  const current = view.value.current
  return current && current.total > 0 ? `${Math.round((view.value.cardIndex / current.total) * 100)}%` : '0%'
})

const sectionStatus = (entry: WeeklyReviewSectionProgress) => {
  if (entry.skipped) return 'skipped'
  if (entry.total === 0) return 'none'
  return entry.complete ? 'done' : `${entry.doneCount}/${entry.total}`
}

const habitCard = computed(() => {
  const card = view.value.currentCard
  return card && isMissedHabitTargetCard(card) ? card : undefined
})

const isPickingDate = ref(false)
const pickedDate = ref('')
const earliestPickDate = ref('')
// ISO dates compare as strings; a typed date before tomorrow would leave the Task Late.
const canApplyPickedDate = computed(() => Boolean(pickedDate.value) && pickedDate.value >= earliestPickDate.value)
const dateInputEl = useTemplateRef<HTMLInputElement>('dateInput')

const isLoweringTarget = ref(false)
const loweredTarget = ref<number | ''>('')
const targetInputEl = useTemplateRef<HTMLInputElement>('targetInput')
const loweredTargetRefusal = computed(() =>
  habitCard.value ? lowerHabitTargetRefusal(habitCard.value.target, Number(loweredTarget.value)) : undefined,
)

watch(
  () => view.value.currentCard?._id,
  () => {
    isPickingDate.value = false
    pickedDate.value = ''
    isLoweringTarget.value = false
    loweredTarget.value = ''
  },
)

const choose = (decision: WeeklyReviewDecision) => {
  if (decision === REVIEW_DECISION.pickDate) {
    earliestPickDate.value = reviewEarliestPickDate(Date.now(), getUserTimezone())
    isPickingDate.value = true
    void nextTick(() => dateInputEl.value?.focus())
    return
  }
  if (decision === MISSED_HABIT_TARGET_DECISION.lowerTarget && habitCard.value) {
    isLoweringTarget.value = true
    loweredTarget.value = habitCard.value.target - 1
    void nextTick(() => targetInputEl.value?.select())
    return
  }
  void run(decision)
}

const applyLoweredTarget = () => {
  if (loweredTargetRefusal.value) return
  void run(MISSED_HABIT_TARGET_DECISION.lowerTarget, String(loweredTarget.value))
}

const applyPickedDate = () => {
  if (!canApplyPickedDate.value) return
  void run(REVIEW_DECISION.pickDate, pickedDate.value)
}

const goToToday = () => {
  void router.push({ name: 'org-tasks-today', params: { orgId: props.orgId } })
}

const endReview = async () => {
  if (await dismiss()) goToToday()
}

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.repeat || isEditableTarget(event.target)) return
  if (!view.value.currentCard || completedOutcome.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    void endReview()
    return
  }
  if (actionsDisabled.value || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key.toLowerCase() === SKIP_SECTION_KEY) {
    event.preventDefault()
    skipSection()
    return
  }
  const decision = reviewDecisionForKey(event, controls.value)
  if (!decision) return
  event.preventDefault()
  choose(decision)
})
</script>
