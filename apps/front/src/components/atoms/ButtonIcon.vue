<template>
  <button
    :type="type"
    :aria-label="ariaLabel"
    :disabled="disabled"
    :class="[
      'inline-flex min-h-11 md:min-h-8 min-w-11 md:min-w-8 items-center justify-center rounded-md transition-colors',
      iconButtonClass,
    ]"
    @click="$emit('click', $event)"
  >
    <slot>
      <component :is="icon" v-if="icon" :size="iconSize" :stroke-width="1.75" />
    </slot>
  </button>
</template>

<script lang="ts" setup>
import type { Component, PropType } from 'vue'

defineEmits<{
  (event: 'click', payload: MouseEvent): void
}>()

defineProps({
  ariaLabel: {
    type: String,
    required: true,
  },
  icon: {
    type: [Object, Function] as PropType<Component>,
    required: false,
    default: undefined,
  },
  iconSize: {
    type: Number,
    required: false,
    default: 16,
  },
  iconButtonClass: {
    type: [String, Array, Object] as PropType<string | string[] | Record<string, boolean>>,
    required: false,
    default: 'text-secondary hover:bg-hover hover:text-primary',
  },
  type: {
    type: String as PropType<'button' | 'submit' | 'reset'>,
    required: false,
    default: 'button',
  },
  disabled: {
    type: Boolean,
    required: false,
    default: false,
  },
})
</script>
