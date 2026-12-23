<!-- Habit dialog: a name, a target and a period. New habit opens it empty; a Habit's Edit opens it on that Habit. -->
<template>
  <RekaModal v-model:isOpen="isOpen">
    <template #title>{{ habit ? 'Edit habit' : 'New habit' }}</template>
    <template #description>Name it, then say how many times per period counts as kept.</template>
    <template #content>
      <form class="flex w-[min(24rem,calc(100vw-4rem))] flex-col gap-3" @submit.prevent="submit">
        <input
          v-model="draftTitle"
          type="text"
          name="title"
          placeholder="Gym, read, call mum…"
          aria-label="Habit name"
          class="field-control min-h-11 md:min-h-8 rounded-md bg-hover px-3 text-base md:text-sm text-primary"
        />
        <div class="flex items-center gap-1.5">
          <input
            v-model.number="draftTarget"
            type="number"
            name="target"
            min="1"
            step="1"
            aria-label="Target"
            class="field-control w-16 shrink-0 min-h-11 md:min-h-8 rounded-md bg-hover px-2 text-right text-base md:text-sm text-primary tabular-nums"
          />
          <select
            v-model="draftRrule"
            name="period"
            aria-label="Period"
            class="min-w-0 flex-1 min-h-11 md:h-8 md:min-h-8 rounded-md bg-hover px-2 text-base md:text-sm text-primary"
          >
            <option v-for="choice in periodChoices" :key="choice.rrule" :value="choice.rrule">
              per {{ lowerFirst(choice.label) }}
            </option>
          </select>
        </div>
        <button
          type="submit"
          class="min-h-11 md:min-h-8 rounded-md bg-accent px-4 text-base md:text-sm font-medium text-on-accent disabled:opacity-50"
          :disabled="isSaving || !draftTitle.trim()"
        >
          {{ habit ? 'Save' : 'Add habit' }}
        </button>
      </form>
    </template>
  </RekaModal>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { lowerFirst } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { habitPeriodChoices } from '@karine/task-logic/habits-chrome'
import type { Id } from '@convex/dataModel'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '@convex/api'
import RekaModal from '@/components/atoms/RekaModal.vue'
import { useHabitLedgerWrites } from '@/hooks/habitLedger.hooks'

const props = defineProps<{
  orgId: string
  /** The Habit to edit; absent for a new one. */
  habit?: Pick<FunctionReturnType<typeof api.habitLedger.ledger>[number], '_id' | 'title' | 'target' | 'rrule'>
}>()
const isOpen = defineModel<boolean>('isOpen', { default: false })

const { createHabit, isCreating, editHabit, isPendingFor } = useHabitLedgerWrites()
const isSaving = computed(() => (props.habit ? isPendingFor(props.habit._id) : isCreating.value))

const WEEKLY = 'FREQ=WEEKLY;INTERVAL=1'
const draftTitle = ref('')
const draftTarget = ref(1)
const draftRrule = ref(WEEKLY)
const periodChoices = computed(() => habitPeriodChoices(props.habit?.rrule ?? WEEKLY))

watch(isOpen, (open) => {
  if (!open) return
  draftTitle.value = props.habit?.title ?? ''
  draftTarget.value = props.habit?.target ?? 1
  draftRrule.value = props.habit?.rrule ?? WEEKLY
})

const submit = async () => {
  const title = draftTitle.value.trim()
  if (!title) return
  const saved = props.habit
    ? await editHabit({
        habitId: props.habit._id,
        title,
        rrule: draftRrule.value,
        target: draftTarget.value,
      })
    : await createHabit({
        orgId: props.orgId as Id<'orgs'>,
        title,
        rrule: draftRrule.value,
        target: draftTarget.value,
        timezone: getUserTimezone(),
      })
  if (saved) isOpen.value = false
}
</script>
