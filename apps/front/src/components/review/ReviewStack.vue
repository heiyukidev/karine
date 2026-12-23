<template>
  <section :aria-label="`${label} cards`" class="flex flex-col gap-4">
    <p v-if="isLoading" class="text-secondary">Loading…</p>

    <template v-else-if="completedOutcome">
      <p class="text-lg text-primary" role="status">
        {{ completedOutcome === 'finished' ? `${label} is done.` : `${label} ended.` }}
      </p>
      <div>
        <button type="button" :class="secondaryButtonClass" @click="goToToday">Go to Today</button>
      </div>
    </template>

    <template v-else-if="view.current">
      <div class="flex items-center gap-3">
        <div
          class="h-1.5 flex-1 overflow-hidden rounded-full bg-hover"
          role="progressbar"
          :aria-valuemin="1"
          :aria-valuemax="view.total"
          :aria-valuenow="view.index"
          :aria-label="`Card ${progressLabel}`"
        >
          <div class="h-full rounded-full bg-accent transition-all duration-fast" :style="{ width: progressWidth }" />
        </div>
        <span class="text-sm text-secondary tabular-nums" data-review-progress>{{ progressLabel }}</span>
      </div>

      <article
        :key="String(view.current._id)"
        class="rounded-lg border border-subtle bg-card p-5"
        :aria-label="view.current.title || 'Untitled task'"
        data-review-card
      >
        <p class="text-sm" :class="view.current.bucket === 'late' ? 'text-danger' : 'text-secondary'">
          {{ statusLabel }}
        </p>
        <h2 class="mt-1 text-2xl font-serif font-normal tracking-tight text-primary break-words">
          {{ view.current.title || 'Untitled task' }}
        </h2>
        <p v-if="view.current.teamName" class="mt-1 text-sm text-tertiary">{{ view.current.teamName }}</p>
      </article>

      <div class="flex flex-wrap gap-2" role="group" aria-label="Decisions">
        <button
          v-for="control in controls"
          :key="control.decision"
          type="button"
          :class="secondaryButtonClass"
          :aria-keyshortcuts="control.key.toUpperCase()"
          :disabled="view.actionsDisabled"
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
        <button type="submit" :class="primaryButtonClass" :disabled="!canApplyPickedDate || view.actionsDisabled">
          Set start
        </button>
        <button type="button" :class="secondaryButtonClass" @click="isPickingDate = false">Cancel</button>
      </form>

      <div class="flex flex-wrap gap-2">
        <button type="button" :class="ghostButtonClass" aria-keyshortcuts="Escape" @click="endReview">
          End review
          <kbd class="ml-2 rounded-sm border border-subtle px-1 text-xs text-tertiary" aria-hidden="true">Esc</kbd>
        </button>
      </div>
    </template>

    <template v-else-if="view.total > 0 || isCompleting">
      <p class="text-secondary" role="status">Saving…</p>
    </template>

    <template v-else>
      <p class="text-secondary">Nothing to review right now.</p>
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
import { buildCatchUpDueStatusLabels } from '@karine/task-logic/catch-up-chrome'
import { REVIEW_DECISION, type ReviewDecision } from '@karine/types/catch-up'
import { useReviewStack } from '@/hooks/useReviewStack'
import {
  REVIEW_KIND_LABEL,
  reviewDecisionForKey,
  reviewEarliestPickDate,
  reviewProgressLabel,
  type ReviewCardKind,
} from '@/logic/review'

const props = defineProps<{ kind: ReviewCardKind; orgId: string }>()

const primaryButtonClass =
  'inline-flex items-center min-h-11 md:min-h-9 px-4 rounded-md bg-accent text-base md:text-sm text-on-accent hover:bg-accent-hover disabled:opacity-50'
const secondaryButtonClass =
  'inline-flex items-center min-h-11 md:min-h-9 px-3 rounded-md border border-subtle text-base md:text-sm text-primary hover:bg-hover disabled:opacity-50'
const ghostButtonClass =
  'inline-flex items-center min-h-11 md:min-h-9 px-3 rounded-md text-base md:text-sm text-secondary hover:bg-hover'

const router = useRouter()
const timezone = getUserTimezone()
const label = computed(() => REVIEW_KIND_LABEL[props.kind])

const orgId = toRef(props, 'orgId')
const { view, controls, isLoading, completedOutcome, isCompleting, run, finish, dismiss } = useReviewStack({
  orgId,
  kind: props.kind,
})

const progressLabel = computed(() => reviewProgressLabel(view.value.index, view.value.total))
const progressWidth = computed(() =>
  view.value.total > 0 ? `${Math.round((view.value.index / view.value.total) * 100)}%` : '0%',
)

const statusLabel = computed(() => {
  const current = view.value.current
  if (!current) return ''
  return buildCatchUpDueStatusLabels({
    dueTime: current.dueTime,
    variant: current.bucket === 'late' ? 'overdue' : 'dueToday',
    index: view.value.index,
    total: view.value.total,
    nowMs: Date.now(),
    timezone,
  }).statusLabel
})

const isPickingDate = ref(false)
const pickedDate = ref('')
const earliestPickDate = ref('')
// ISO dates compare as strings; a typed date before tomorrow would leave the Task Late.
const canApplyPickedDate = computed(() => Boolean(pickedDate.value) && pickedDate.value >= earliestPickDate.value)
const dateInputEl = useTemplateRef<HTMLInputElement>('dateInput')

watch(
  () => view.value.current?._id,
  () => {
    isPickingDate.value = false
    pickedDate.value = ''
  },
)

const choose = (decision: ReviewDecision) => {
  if (decision === REVIEW_DECISION.pickDate) {
    earliestPickDate.value = reviewEarliestPickDate(Date.now(), timezone)
    isPickingDate.value = true
    void nextTick(() => dateInputEl.value?.focus())
    return
  }
  void run(decision)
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
  if (!view.value.current || completedOutcome.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    void endReview()
    return
  }
  if (view.value.actionsDisabled) return
  const decision = reviewDecisionForKey(event, controls.value)
  if (!decision) return
  event.preventDefault()
  choose(decision)
})
</script>
