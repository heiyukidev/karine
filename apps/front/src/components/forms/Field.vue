<template>
  <div class="flex flex-col">
    <label v-if="label" :for="controlId" :class="labelClass">{{ label }}</label>
    <p v-if="hint" class="text-sm text-secondary mb-1">{{ hint }}</p>
    <slot />
  </div>
</template>

<script lang="ts" setup>
import { computed, provide, useId } from 'vue'
import { inputClasses } from './input-classes'
import { fieldControlIdKey } from './field-context'

const props = withDefaults(
  defineProps<{
    label?: string
    htmlFor?: string
    hint?: string
    variant?: 'default' | 'section'
  }>(),
  {
    variant: 'default',
  },
)

const generatedId = useId()
const controlId = computed(() => props.htmlFor ?? generatedId)

provide(fieldControlIdKey, controlId)

const labelClass = computed(() => (props.variant === 'section' ? inputClasses.labelSection : inputClasses.label))
</script>
