import { cacheDirectory, deleteAsync, downloadAsync } from 'expo-file-system/legacy'
import { buildTaskImageExportFilename } from '@karine/task-logic/attachments'
import {
  runTaskImageExport as runTaskImageExportChrome,
  type TaskImageExportAction,
  type TaskImageExportResult,
} from '@karine/task-logic/image-export-chrome'
import { assign } from 'lodash'
import { Alert, Linking } from 'react-native'

export type { TaskImageExportAction, TaskImageExportResult }

export type TaskImageExportPresent = {
  presentAlert: (title: string, message: string) => void
  promptPhotosSettings: () => void
}

export type TaskImageExportAdapters = {
  recordExport: () => Promise<void>
  exportImage: (url: string) => Promise<void>
} & TaskImageExportPresent

export type TaskImageExportInput = {
  action: TaskImageExportAction
  imageUrl: string | null | undefined
  isPending?: boolean
}

export async function runTaskImageExport(
  input: TaskImageExportInput,
  adapters: TaskImageExportAdapters,
): Promise<TaskImageExportResult> {
  return runTaskImageExportChrome(assign({}, input, { surface: 'mobile' as const }), {
    recordExport: adapters.recordExport,
    exportImage: adapters.exportImage,
    notify: ({ title, text }) => adapters.presentAlert(title, text),
    promptPhotosSettings: adapters.promptPhotosSettings,
  })
}

const downloadTaskImageToCache = async (url: string, filename: string) => {
  if (!cacheDirectory) {
    throw new Error('cache_unavailable')
  }
  const targetUri = `${cacheDirectory}${filename}`
  const result = await downloadAsync(url, targetUri)
  if (result.status !== 200) {
    throw new Error('download_failed')
  }
  return result.uri
}

const deleteTempFile = async (localUri: string | undefined) => {
  if (!localUri) return
  try {
    await deleteAsync(localUri, { idempotent: true })
  } catch {
    // Best-effort cleanup only.
  }
}

export const saveTaskImageToPhotos = async (args: { url: string; storageId: string; contentType?: string | null }) => {
  const MediaLibrary = await import('expo-media-library')
  const permission = await MediaLibrary.requestPermissionsAsync(true)
  if (!permission.granted) {
    throw new Error('photos_permission_denied')
  }

  const filename = buildTaskImageExportFilename(args.storageId, {
    contentType: args.contentType,
    url: args.url,
  })

  let localUri: string | undefined
  try {
    localUri = await downloadTaskImageToCache(args.url, filename)
    await MediaLibrary.saveToLibraryAsync(localUri)
    return localUri
  } catch (error) {
    await deleteTempFile(localUri)
    throw error
  }
}

export const shareTaskImage = async (args: { url: string; storageId: string; contentType?: string | null }) => {
  const Sharing = await import('expo-sharing')
  const canShare = await Sharing.isAvailableAsync()
  if (!canShare) {
    throw new Error('sharing_unavailable')
  }

  const filename = buildTaskImageExportFilename(args.storageId, {
    contentType: args.contentType,
    url: args.url,
  })

  let localUri: string | undefined
  try {
    localUri = await downloadTaskImageToCache(args.url, filename)
    await Sharing.shareAsync(localUri)
    return localUri
  } catch (error) {
    await deleteTempFile(localUri)
    throw error
  }
}

export const promptOpenPhotosSettings = () => {
  Alert.alert('Photos access needed', 'Allow Karine to save images to your photo library in Settings.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Open Settings',
      onPress: () => {
        void Linking.openSettings()
      },
    },
  ])
}

export const defaultTaskImageExportPresent = (): TaskImageExportPresent => ({
  presentAlert: (title, message) => {
    Alert.alert(title, message)
  },
  promptPhotosSettings: promptOpenPhotosSettings,
})

export const promptOpenPhotosPickerSettings = () => {
  Alert.alert('Photos access needed', 'Allow Karine to access your photos in Settings to pick images.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Open Settings',
      onPress: () => {
        void Linking.openSettings()
      },
    },
  ])
}
