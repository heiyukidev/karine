<template>
  <header
    class="md:hidden sticky top-0 z-sticky flex h-14 items-center border-b border-subtle bg-app/95 px-4 backdrop-blur"
  >
    <ButtonIcon
      ariaLabel="Open navigation menu"
      :icon="Menu"
      iconButtonClass="rounded-md text-secondary hover:bg-hover hover:text-primary"
      @click="emit('open-menu')"
    />
    <div class="ml-3 min-w-0">
      <h1 v-if="heading.show" class="truncate text-base font-semibold text-primary">
        {{ heading.noun }}
      </h1>
    </div>
  </header>
</template>

<script lang="ts" setup>
import { Menu } from 'lucide-vue-next'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'
import { useShellHeading } from '@/hooks/useTaskShell'

const emit = defineEmits<{
  (event: 'open-menu'): void
}>()

const heading = useShellHeading('phone-bar')
</script>
