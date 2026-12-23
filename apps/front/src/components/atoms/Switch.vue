<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

const modelValue = defineModel<boolean>('modelValue', { required: true })

withDefaults(
  defineProps<{
    pending?: boolean
    disabled?: boolean
    tone?: 'primary' | 'success'
    label: string
  }>(),
  {
    pending: false,
    disabled: false,
    tone: 'primary',
  },
)

// Reka sets data-state on the root button, not on this track. The named group
// keeps a parent that also has data-state from painting the track.
const checkedTrackClass = {
  primary: 'group-data-[state=checked]/switch:bg-accent',
  success: 'group-data-[state=checked]/switch:bg-success',
} as const satisfies Record<'primary' | 'success', string>
</script>

<template>
  <SwitchRoot
    v-model="modelValue"
    class="min-h-11 min-w-11 flex items-center justify-center group/switch"
    :disabled="pending || disabled"
    :aria-busy="pending || undefined"
    :aria-label="label"
  >
    <span
      :class="[
        'relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-base group-data-[state=unchecked]/switch:bg-active',
        checkedTrackClass[tone],
        { 'opacity-50': pending },
      ]"
    >
      <SwitchThumb
        class="pointer-events-none inline-block h-5 w-5 transform rounded-full bg-on-accent shadow-knob ring-0 transition-transform duration-base data-[state=unchecked]:translate-x-0 data-[state=checked]:translate-x-5"
      />
    </span>
  </SwitchRoot>
</template>
