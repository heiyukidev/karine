<template>
  <button
    :class="`text-l bg-accent min-h-11 md:min-h-8 px-8 py-2 rounded-lg text-on-accent ${fullWidth ? 'w-full' : ''}`"
    :type="type"
    @click="click"
  >
    {{ text }}
  </button>
</template>

<script lang="ts" setup>
import type { PropType } from 'vue'

defineProps({
  text: {
    type: String,
    required: true,
  },
  fullWidth: {
    type: Boolean,
    required: false,
    default: false,
  },
  type: {
    type: String as PropType<'button' | 'submit'>,
    required: false,
    default: 'button',
  },
  click: {
    type: Function as PropType<() => void>,
    required: false,
    default: () => ({}),
  },
})
</script>
