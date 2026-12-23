<template>
  <button
    :class="`text-l border-2 border-accent min-h-11 md:min-h-8 px-8 py-2 rounded-lg text-accent hover:bg-accent hover:text-on-accent ${
      fullWidth ? 'w-full' : ''
    }`"
    :type="type"
    @click="$emit('click')"
  >
    {{ text }}
  </button>
</template>

<script lang="ts" setup>
import type { PropType } from 'vue'

defineEmits<(event: 'click') => void>()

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
    type: String as PropType<'button'>,
    required: false,
    default: 'button',
  },
})
</script>
