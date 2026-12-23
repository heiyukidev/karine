<script setup lang="ts">
import { ToastProvider, ToastViewport } from 'reka-ui'
import ToastStack from '@/components/atoms/ToastStack.vue'
import { toastManager } from '@/lib/toast'
</script>

<template>
  <!-- One deck for the whole app: at most three toasts show, the rest wait tucked behind. -->
  <ToastProvider swipe-direction="right" :limit="3" :toast-manager="toastManager">
    <ToastStack />
    <ToastViewport
      class="fixed z-toast h-[var(--reka-toast-frontmost-height,0px)] outline-none m-0 p-0 list-none bottom-[max(1rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] right-[max(1rem,env(safe-area-inset-right))] md:left-auto md:w-[24rem]"
    />
  </ToastProvider>
</template>
