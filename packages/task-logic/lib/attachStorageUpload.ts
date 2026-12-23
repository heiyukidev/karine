import { assign, get, isString, pick } from 'lodash'

export type StorageUploadFile = {
  uri: string
  contentType: string
  fileName: string
  sizeBytes: number
}

export type AttachStorageUploadRegister = (args: {
  storageId: string
  contentType: string
  fileName: string
  sizeBytes: number
}) => Promise<unknown>

export type AttachStorageUploadFetch = (
  url: string,
  init: {
    method: 'POST'
    headers: { 'Content-Type': string }
    body: { uri: string; type: string; name: string }
  },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>

export type StorageUploadPorts = {
  generateUrl: () => Promise<string>
  fetch: AttachStorageUploadFetch
  register: AttachStorageUploadRegister
}

const ATTACHMENT_UPLOAD_FAILED = 'attachment_upload_failed'

function reactNativeUploadBody(file: StorageUploadFile): { uri: string; type: string; name: string } {
  return {
    uri: file.uri,
    type: file.contentType,
    name: file.fileName,
  }
}

function storageIdFromPayload(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    throw new Error(ATTACHMENT_UPLOAD_FAILED)
  }
  const storageId = get(payload, 'storageId')
  if (!isString(storageId) || storageId === '') {
    throw new Error(ATTACHMENT_UPLOAD_FAILED)
  }
  return storageId
}

export async function uploadAttachmentFile(ports: StorageUploadPorts, file: StorageUploadFile): Promise<string> {
  const uploadUrl = await ports.generateUrl()
  const uploadResult = await ports.fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': file.contentType },
    body: reactNativeUploadBody(file),
  })
  if (!uploadResult.ok) {
    throw new Error(ATTACHMENT_UPLOAD_FAILED)
  }
  const storageId = storageIdFromPayload(await uploadResult.json())
  await ports.register(assign({ storageId }, pick(file, ['contentType', 'fileName', 'sizeBytes'])))
  return storageId
}
