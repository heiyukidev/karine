<script setup lang="ts">
import type { Time } from '@internationalized/date'
import { TimeFieldInput, TimeFieldRoot } from 'reka-ui'
import Field from '@/components/forms/Field.vue'
import { fieldTriggerClass } from '@/components/forms/input-classes'
import { computed, withDefaults } from 'vue'
import { dateToTime, timeToDate } from './taskEditInputValues'

const value = defineModel<Date | null>({ default: null })
const timeValue = computed({
  get: () => dateToTime(value.value),
  set: (next: Time | null) => {
    value.value = timeToDate(next, value.value)
  },
})

const props = withDefaults(
  defineProps<{
    id: string
    label?: string
    placeholder?: string
    disabled?: boolean
    labelVariant?: 'default' | 'section'
  }>(),
  {
    labelVariant: 'section',
  },
)

const emit = defineEmits<{
  (event: 'blur'): void
}>()
</script>

<template>
  <Field :label="label" :html-for="id" :variant="props.labelVariant">
    <TimeFieldRoot
      :id="id"
      :disabled="disabled"
      v-model="timeValue"
      :hourCycle="24"
      v-slot="{ segments }"
      :class="[fieldTriggerClass, 'w-36 text-center data-[invalid]:border-danger']"
    >
      <div class="flex flex-1 items-center justify-center h-full min-h-0">
        <template v-for="item in segments" :key="item.part">
          <TimeFieldInput v-if="item.part === 'literal'" :part="item.part">
            {{ item.value }}
          </TimeFieldInput>
          <TimeFieldInput
            v-else
            :part="item.part"
            class="rounded-sm p-0.5 data-[placeholder]:text-primary"
            @blur="emit('blur')"
          >
            {{ item.value }}
          </TimeFieldInput>
        </template>
      </div>
    </TimeFieldRoot>
  </Field>
</template>
