<template>
  <div>
    <label v-if="label">{{ label }}</label>
    <div class="relative">
      <span v-if="props.icon" class="absolute inset-y-0 right-0 flex items-center pr-2">
        <ButtonIcon
          :ariaLabel="props.iconAriaLabel"
          :icon="props.icon"
          iconButtonClass="p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          @click.prevent="$emit('icon-click', $event)"
        />
      </span>
      <input
        :id="props.id"
        type="search"
        :class="props.class"
        :placeholder="props.placeholder"
        :required="props.required"
        :value="props.value"
        @input="$emit('update:value', $event.target ? ($event.target as HTMLInputElement).value : '')"
        @keyup.enter="$emit('keyup-enter', $event.target ? ($event.target as HTMLInputElement).value : '')"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { Component, PropType } from 'vue'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'

defineEmits<{
  (event: 'update:value', value: string): void
  (event: 'keyup-enter', value: string): void
  (event: 'icon-click', payload: MouseEvent): void
}>()

const props = defineProps({
  id: {
    type: String,
    required: false,
  },
  label: {
    type: String,
    default: '',
  },
  icon: {
    type: [Object, Function] as PropType<Component>,
    default: undefined,
  },
  iconAriaLabel: {
    type: String,
    default: 'Search action',
  },
  class: {
    type: String,
    default: '',
  },
  placeholder: {
    type: String,
    default: '',
  },
  value: {
    type: String,
    required: false,
  },
  required: {
    type: Boolean,
    default: false,
  },
})
</script>

<style lang="scss" scoped>
input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  -moz-appearance: none;
  appearance: none;
  height: 1em;
  width: 1em;
  border-radius: 50em;
  background-color: currentColor;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.3 12.9-1.4 1.4L12 13.4l-2.9 2.9-1.4-1.4 2.9-2.9-2.9-2.9 1.4-1.4 2.9 2.9 2.9-2.9 1.4 1.4-2.9 2.9z'/%3E%3C/svg%3E")
    no-repeat 50% 50% / contain;
  opacity: 0;
  pointer-events: none;
}

input:focus::-webkit-search-cancel-button {
  opacity: 0.3;
  pointer-events: all;
}
</style>
