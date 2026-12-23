import { assign } from 'lodash'
import { pick as pickAttachment, type AttachPickHost, type AttachPickSource } from '@karine/task-logic/attachments'
import { reactNativeStorageUploadFetch } from '@/logic/attach/storageUpload'

export {
  ATTACH_SOURCE_CATALOG,
  attachSourceSheetPlan,
  CAMERA_UNAVAILABLE_MESSAGE,
  view,
  type AttachCameraPickResult,
  type AttachDocumentPicker,
  type AttachLibraryPickResult,
  type AttachPickHost,
  type AttachPickLaunchLock,
  type AttachPickers,
  type AttachPickSource,
  type AttachSourceCatalogItem,
  type AttachSourceSheetPlan,
  type AttachStorageUploadFetch,
  type AttachStorageUploadRegister,
  type AttachView,
  type AttachViewQuery,
  type FileInfoGetter,
  type PersistAttachPickPorts,
  type StageAttachPickPorts,
  type StagedAttachmentBase,
  type StagedLocalAttachment,
  type StagedTaskAttachment,
} from '@karine/task-logic/attachments'

function defaultToast(message: string) {
  require('@/components/ui/toast').showToast(message)
}

function defaultCameraPermissionAlert() {
  require('react-native').Alert.alert('Permission needed', 'Camera permission is required to take a picture.')
}

function defaultPhotosSettings() {
  require('@/logic/taskImageExport').promptOpenPhotosPickerSettings()
}

function defaultCreateId(): string {
  return require('expo-crypto').randomUUID()
}

function withMobileIo(host: AttachPickHost): AttachPickHost {
  const pickers = host.pickers ?? require('@/logic/attachPickExpo').expoAttachPickers
  const createId = host.createId ?? defaultCreateId
  if (host.commit === 'stage') {
    return assign({}, host, {
      pickers,
      createId,
      toast: host.toast ?? defaultToast,
      cameraPermissionAlert: host.cameraPermissionAlert ?? defaultCameraPermissionAlert,
      photosSettings: host.photosSettings ?? defaultPhotosSettings,
    })
  }
  return assign({}, host, {
    pickers,
    createId,
    toast: host.toast ?? defaultToast,
    cameraPermissionAlert: host.cameraPermissionAlert ?? defaultCameraPermissionAlert,
    photosSettings: host.photosSettings ?? defaultPhotosSettings,
    fetch: host.fetch ?? reactNativeStorageUploadFetch,
  })
}

export async function pick(source: AttachPickSource, host: AttachPickHost): Promise<void> {
  await pickAttachment(source, withMobileIo(host))
}
