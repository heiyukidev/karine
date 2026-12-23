<template>
  <section class="rounded-lg border bg-card p-4" aria-labelledby="review-times-heading">
    <h2 id="review-times-heading" class="text-base font-medium text-primary">Review times</h2>
    <p class="text-sm leading-relaxed text-secondary mt-1">
      When each Review comes into season. Every Review stays open at any time.
    </p>

    <div v-if="reviewTimes" class="mt-3 divide-y divide-subtle">
      <label :class="rowClass">
        <span :class="labelClass">Start the day</span>
        <input
          type="time"
          aria-label="Start the day time"
          :class="timeInputClass"
          :value="reviewTimeValue(reviewTimes.startTheDay)"
          @blur="commitTime('startTheDay', $event)"
          @keydown.enter.prevent="blurTarget"
        />
      </label>
      <label :class="rowClass">
        <span :class="labelClass">Close out</span>
        <input
          type="time"
          aria-label="Close out time"
          :class="timeInputClass"
          :value="reviewTimeValue(reviewTimes.closeOut)"
          @blur="commitTime('closeOut', $event)"
          @keydown.enter.prevent="blurTarget"
        />
      </label>
      <div :class="rowClass">
        <span :class="labelClass">Weekly review</span>
        <span class="flex grow flex-row flex-wrap items-center justify-end gap-2 sm:grow-0">
          <select
            aria-label="Weekly review day"
            class="flex-1 sm:flex-none h-11 md:h-8 rounded-md bg-hover px-2 text-base md:text-sm text-primary"
            :value="reviewTimes.weeklyReview.weekday"
            @change="saveWeekday"
          >
            <option v-for="option in REVIEW_WEEKDAY_OPTIONS" :key="option.weekday" :value="option.weekday">
              {{ option.label }}
            </option>
          </select>
          <input
            type="time"
            aria-label="Weekly review time"
            :class="timeInputClass"
            :value="reviewTimeValue(reviewTimes.weeklyReview)"
            @blur="commitTime('weeklyReview', $event)"
            @keydown.enter.prevent="blurTarget"
          />
        </span>
      </div>
    </div>
  </section>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { REVIEW_WEEKDAY_OPTIONS, reviewTimeValue } from '@karine/task-logic/review-season'
import type { ReviewTimes } from '@karine/types/catch-up'
import { useReviewSeason, useUpdateReviewTimes } from '@/hooks/review.hooks'
import { reviewTimePatch } from '@/logic/review'

// Each label and its fields share a row; the fields wrap under the label when there is no room beside it.
const rowClass = 'flex flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-11 py-1.5'
const labelClass = 'whitespace-nowrap text-base md:text-sm text-primary'

const timeInputClass =
  'field-control w-32 shrink-0 min-h-11 md:min-h-8 rounded-md bg-hover px-2 text-base md:text-sm text-primary tabular-nums outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent'

const { data: season } = useReviewSeason()
const reviewTimes = computed(() => season.value?.reviewTimes)
const updateReviewTimes = useUpdateReviewTimes()

const save = async (patch: Partial<ReviewTimes>) => {
  try {
    await updateReviewTimes(patch)
  } catch (error) {
    console.error('Failed to update Review times:', error)
  }
}

// A time input reports a complete value after the first typed digit, so a time saves only when the field is left.
const commitTime = (kind: keyof ReviewTimes, event: FocusEvent) => {
  const current = reviewTimes.value
  const input = event.target as HTMLInputElement
  if (!current) return
  const patch = reviewTimePatch(current, kind, input.value)
  if (patch) {
    void save(patch)
    return
  }
  input.value = reviewTimeValue(current[kind])
}

const blurTarget = (event: KeyboardEvent) => (event.target as HTMLElement).blur()

const saveWeekday = (event: Event) => {
  const current = reviewTimes.value
  if (!current) return
  const weekday = Number((event.target as HTMLSelectElement).value)
  void save({ weeklyReview: { ...current.weeklyReview, weekday } })
}
</script>
