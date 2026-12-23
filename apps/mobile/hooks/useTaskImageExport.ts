import type { Id } from '@convex/dataModel'
import { getImageViewerChrome, type ImageViewerExportAdapters } from '@karine/task-logic/image-viewer-chrome'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRecordTaskImageExport } from '@/hooks/tasks'
import {
  defaultTaskImageExportPresent,
  saveTaskImageToPhotos,
  shareTaskImage,
  type TaskImageExportAction,
} from '@/logic/taskImageExport'

export function useTaskImageExport() {
  const recordTaskImageExport = useRecordTaskImageExport()
  const pendingRef = useRef<TaskImageExportAction | null>(null)
  const [pendingAction, setPendingAction] = useState<TaskImageExportAction | null>(null)
  const chrome = getImageViewerChrome()

  useEffect(() => {
    const present = defaultTaskImageExportPresent()
    const adapters: ImageViewerExportAdapters = {
      surface: 'mobile',
      recordExport: async ({ storageId, taskId, action }) => {
        await recordTaskImageExport({
          storageId: storageId as Id<'_storage'>,
          taskId,
          surface: 'mobile',
          action,
        })
      },
      exportImage: async ({ url, storageId, action }) => {
        if (action === 'save') {
          await saveTaskImageToPhotos({ url, storageId })
          return
        }
        await shareTaskImage({ url, storageId })
      },
      notify: ({ title, text }) => present.presentAlert(title, text),
      promptPhotosSettings: present.promptPhotosSettings,
    }
    chrome.bindExport(adapters)
    return () => {
      chrome.bindExport(null)
    }
  }, [chrome, recordTaskImageExport])

  const run = useCallback(
    async (action: TaskImageExportAction) => {
      if (pendingRef.current !== null) {
        return
      }
      pendingRef.current = action
      setPendingAction(action)
      try {
        if (action === 'save') {
          await chrome.save()
          return
        }
        await chrome.share()
      } finally {
        pendingRef.current = null
        setPendingAction(null)
      }
    },
    [chrome],
  )

  const save = useCallback(() => {
    void run('save')
  }, [run])

  const share = useCallback(() => {
    void run('share')
  }, [run])

  return {
    save,
    share,
    isSaving: pendingAction === 'save',
    isSharing: pendingAction === 'share',
  }
}
