<template>
  <DialogRoot :open="view.isOpen" @update:open="onOpenChange">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-viewer bg-scrim/85" />
      <DialogContent class="fixed inset-0 z-viewer flex h-full w-full flex-col outline-none" @keydown="handleKeydown">
        <VisuallyHidden>
          <DialogTitle>{{ view.currentImage?.alt ?? 'Image viewer' }}</DialogTitle>
        </VisuallyHidden>
        <VisuallyHidden>
          <DialogDescription>Image viewer</DialogDescription>
        </VisuallyHidden>

        <header
          class="pointer-events-auto absolute inset-x-0 top-0 z-sticky flex items-center justify-between gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]"
          :class="reducedMotion ? '' : 'transition-opacity duration-fast'"
        >
          <DialogClose
            class="min-h-11 min-w-11 md:min-h-8 md:min-w-8 inline-flex items-center justify-center rounded-full bg-scrim/50 text-base font-medium text-on-scrim backdrop-blur-sm hover:bg-scrim/70"
          >
            Close
          </DialogClose>

          <div
            v-if="view.showCountHint"
            class="rounded-full bg-scrim/50 px-3 py-1 text-sm text-on-scrim backdrop-blur-sm"
          >
            {{ view.currentIndex + 1 }} / {{ view.imageCount }}
          </div>

          <div class="min-w-[4.5rem]" aria-hidden="true" />
        </header>

        <div class="pointer-events-auto relative flex flex-1 items-center justify-center px-4 pb-4 pt-16">
          <button
            v-if="view.showPrevChevron"
            type="button"
            class="absolute left-2 top-1/2 z-sticky min-h-11 min-w-11 -translate-y-1/2 rounded-full bg-scrim/50 text-on-scrim backdrop-blur-sm hover:bg-scrim/70 md:left-4"
            aria-label="Previous image"
            @click="chrome.pagePrev()"
          >
            ‹
          </button>

          <img
            v-if="view.currentImage"
            :key="view.currentImage.id"
            :src="view.currentImage.url"
            :alt="view.currentImage.alt ?? 'Image'"
            class="max-h-[calc(100vh-8rem)] max-w-full select-none object-contain"
            :class="reducedMotion ? '' : 'transition-transform duration-fast'"
            :style="imageStyle"
            @dblclick="toggleZoom"
            @wheel.prevent="handleWheel"
          />

          <button
            v-if="view.showNextChevron"
            type="button"
            class="absolute right-2 top-1/2 z-sticky min-h-11 min-w-11 -translate-y-1/2 rounded-full bg-scrim/50 text-on-scrim backdrop-blur-sm hover:bg-scrim/70 md:right-4"
            aria-label="Next image"
            @click="chrome.pageNext()"
          >
            ›
          </button>
        </div>

        <footer
          v-if="view.showSave"
          class="pointer-events-auto absolute inset-x-0 bottom-0 z-sticky flex justify-end gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3"
        >
          <button
            type="button"
            class="min-h-11 rounded-full bg-scrim/50 px-4 text-base font-medium text-on-scrim backdrop-blur-sm hover:bg-scrim/70 md:min-h-8 disabled:opacity-50"
            :disabled="isSavingTaskImage"
            @click="saveTaskImage"
          >
            {{ isSavingTaskImage ? 'Saving…' : 'Save' }}
          </button>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  VisuallyHidden,
} from 'reka-ui'
import { useImageViewerOverlayState } from '@/composables/useImageViewerOverlay'
import { useTaskImageViewerSave } from '@/composables/useTaskImageViewerSave'

const { version, chrome, unsubscribe } = useImageViewerOverlayState()
const { save: saveTaskImageExport, isSaving: isSavingTaskImage } = useTaskImageViewerSave()
const view = computed(() => {
  void version.value
  return chrome.getView()
})

const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const isZoomedLocal = ref(false)

const imageStyle = computed(() => ({
  transform: isZoomedLocal.value ? 'scale(2)' : 'scale(1)',
  cursor: isZoomedLocal.value ? 'zoom-out' : 'zoom-in',
}))

const syncZoomToChrome = (zoomed: boolean) => {
  isZoomedLocal.value = zoomed
  chrome.setZoomed(zoomed)
}

const toggleZoom = () => {
  syncZoomToChrome(!isZoomedLocal.value)
}

const handleWheel = (event: WheelEvent) => {
  if (event.deltaY < 0) {
    syncZoomToChrome(true)
    return
  }
  syncZoomToChrome(false)
}

const saveTaskImage = () => {
  void saveTaskImageExport()
}

const onOpenChange = (open: boolean) => {
  if (!open) {
    chrome.dismiss()
  }
}

const handleKeydown = (event: KeyboardEvent) => {
  if (isZoomedLocal.value) {
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    chrome.pagePrev()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    chrome.pageNext()
  }
}

watch(
  () => view.value.isOpen,
  (isOpen) => {
    if (!isOpen) {
      return
    }
    isZoomedLocal.value = false
    chrome.setZoomed(false)
  },
)

watch(
  () => view.value.currentIndex,
  () => {
    isZoomedLocal.value = false
    chrome.setZoomed(false)
  },
)

onUnmounted(() => {
  unsubscribe()
})
</script>
