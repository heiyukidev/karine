import { getImageViewerChrome, type ImageViewerExportAdapters } from '@karine/task-logic/image-viewer-chrome'
import { notify } from '@/lib/toast'
import { onUnmounted, ref } from 'vue'
import { useRecordTaskImageExport } from '@/hooks/task.hooks'
import { saveTaskImageInBrowser } from '@/logic/taskImageExport'

export function useTaskImageViewerSave() {
  const recordTaskImageExport = useRecordTaskImageExport()
  const isSaving = ref(false)
  const chrome = getImageViewerChrome()

  const adapters: ImageViewerExportAdapters = {
    surface: 'web',
    recordExport: async ({ storageId, taskId, action }) => {
      await recordTaskImageExport({ storageId, taskId, surface: 'web', action })
    },
    exportImage: async ({ url, storageId }) => {
      const { result } = await saveTaskImageInBrowser({ url, storageId })
      return result === 'tab' ? 'tab' : 'saved'
    },
    notify,
    promptPhotosSettings: () => undefined,
  }

  chrome.bindExport(adapters)

  onUnmounted(() => {
    chrome.bindExport(null)
  })

  const save = async () => {
    if (isSaving.value) {
      return
    }
    isSaving.value = true
    try {
      await chrome.save()
    } finally {
      isSaving.value = false
    }
  }

  return {
    save,
    isSaving,
  }
}
