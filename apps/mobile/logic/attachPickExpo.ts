import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import * as ImagePicker from 'expo-image-picker'
import { includes, isEmpty, toLower } from 'lodash'

import type {
  AttachCameraPickResult,
  AttachDocumentPicker,
  AttachLibraryPickResult,
  FileInfoGetter,
} from '@/logic/attachPickPresentation'

const DEFAULT_IMAGE_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 }

function isCameraUnavailableError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const message = toLower(error.message)
  return includes(message, 'camera not available') || includes(message, 'no camera')
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const message = toLower(error.message)
  return includes(message, 'permission') && includes(message, 'den')
}

export async function pickCamera(
  options: ImagePicker.ImagePickerOptions = DEFAULT_IMAGE_OPTIONS,
): Promise<AttachCameraPickResult> {
  const cameraPermission = await ImagePicker.getCameraPermissionsAsync()
  if (cameraPermission.status !== 'granted') {
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') {
      return { status: 'failed', reason: 'permission_denied' }
    }
  }

  try {
    const result = await ImagePicker.launchCameraAsync(options)
    if (result.canceled || !result.assets[0]) {
      return { status: 'canceled' }
    }
    return { status: 'captured', asset: result.assets[0] }
  } catch (error) {
    if (isCameraUnavailableError(error)) {
      return { status: 'failed', reason: 'camera_unavailable' }
    }
    throw error
  }
}

export async function pickLibrary(
  options: ImagePicker.ImagePickerOptions = DEFAULT_IMAGE_OPTIONS,
): Promise<AttachLibraryPickResult> {
  let permission = await ImagePicker.getMediaLibraryPermissionsAsync()
  if (permission.status === 'undetermined') {
    permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  }

  try {
    const result = await ImagePicker.launchImageLibraryAsync(options)
    if (result.canceled || isEmpty(result.assets)) {
      return { status: 'canceled' }
    }
    return { status: 'picked', assets: result.assets }
  } catch (error) {
    if (permission.status === 'denied' || isPermissionDeniedError(error)) {
      return { status: 'failed', reason: 'permission_denied' }
    }
    throw error
  }
}

export const pickDocument: AttachDocumentPicker = async (options) => {
  const result = await DocumentPicker.getDocumentAsync(options)
  if (result.canceled || isEmpty(result.assets)) {
    return { canceled: true }
  }
  return { canceled: false, assets: result.assets }
}

export const getAttachmentFileInfo: FileInfoGetter = (uri) => FileSystem.getInfoAsync(uri)

export const expoAttachPickers = {
  pickCamera,
  pickLibrary,
  pickDocument,
  getFileInfo: getAttachmentFileInfo,
}
