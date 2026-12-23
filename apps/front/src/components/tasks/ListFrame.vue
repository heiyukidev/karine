<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div v-if="heading.show" class="flex min-h-14 flex-shrink-0 items-center px-4">
      <h2 class="truncate text-3xl font-serif font-normal tracking-tight text-primary">{{ heading.noun }}</h2>
    </div>
    <slot />
  </div>
</template>

<script lang="ts" setup>
import { useShellHeading } from '@/hooks/useTaskShell'

const heading = useShellHeading('column')
</script>
