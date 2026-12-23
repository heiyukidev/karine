<template>
  <div class="flex flex-wrap gap-3">
    <button
      v-for="color in PRESET_COLORS"
      :key="color"
      type="button"
      class="w-11 h-11 rounded-full flex items-center justify-center border-2 transition active:scale-95"
      :class="modelValue === color ? 'border-fg' : 'border-transparent'"
      :style="{ backgroundColor: color }"
      :aria-label="`Select color ${color}`"
      @click="emit('update:modelValue', color)"
    >
      <Check v-if="modelValue === color" :size="16" :stroke-width="2.5" class="text-on-accent" />
    </button>
    <button
      v-if="modelValue && !isPresetColor(modelValue)"
      type="button"
      class="w-11 h-11 rounded-full flex items-center justify-center border-2 border-fg transition active:scale-95"
      :style="{ backgroundColor: modelValue }"
      :aria-label="`Current color ${modelValue}`"
    >
      <Check :size="16" :stroke-width="2.5" class="text-on-accent" />
    </button>
  </div>
</template>

<script lang="ts" setup>
import { includes } from 'lodash'
import { Check } from 'lucide-vue-next'
import { PRESET_COLORS } from '@/constants/colors'

defineProps<{
  modelValue: string
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void
}>()

const isPresetColor = (color: string) => includes(PRESET_COLORS, color)
</script>
