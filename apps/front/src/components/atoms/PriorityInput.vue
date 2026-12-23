<script setup lang="ts">
import {
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'
import { Priority } from '@karine/types'
import { ChevronDown } from 'lucide-vue-next'
import { fieldTriggerClass } from '@/components/forms/input-classes'

const modelValue = defineModel<Priority>({ default: Priority.Neutral })

const options = [
  {
    name: 'High',
    value: Priority.High,
  },
  {
    name: 'Medium',
    value: Priority.Medium,
  },
  {
    name: 'Neutral',
    value: Priority.Neutral,
  },
  {
    name: 'Low',
    value: Priority.Low,
  },
]
</script>

<template>
  <SelectRoot v-model="modelValue">
    <SelectTrigger :class="[fieldTriggerClass, 'w-full gap-2']" aria-label="Customise options">
      <SelectValue placeholder="Priority" />
      <ChevronDown class="h-4 w-4" />
    </SelectTrigger>

    <SelectPortal>
      <SelectContent class="bg-overlay rounded-lg border z-sticky" :side-offset="5">
        <SelectViewport class="p-2">
          <SelectItem
            v-for="(option, index) in options"
            :key="index"
            class="text-base leading-normal text-primary rounded-md flex items-center min-h-11 md:min-h-8 relative select-none px-2 py-2 data-[state=checked]:bg-accent data-[state=checked]:text-on-accent cursor-pointer"
            :value="option.value"
          >
            <SelectItemText>
              {{ option.name }}
            </SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
