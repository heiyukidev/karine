import { filter, get, includes, isEmpty, max, size, some, startsWith, trim } from 'lodash'
import { canAttachFile, MAX_TASK_ATTACHMENTS, normalizeAttachmentContentType } from './taskAttachmentAllowlist'

const MAX_STAGED_ATTACHMENTS = MAX_TASK_ATTACHMENTS

export type StagedTaskAttachment = {
  id: string
  uri: string
  contentType: string
  fileName: string
  sizeBytes: number
}

export type ResolvedStagedAttachmentMeta = Omit<StagedTaskAttachment, 'id'>

function normalizeContentType(contentType: string | null | undefined, fileName?: string): string | null {
  return normalizeAttachmentContentType(contentType, fileName)
}

export type AttachmentValidationError = 'type_not_allowed' | 'file_too_large' | 'max_attachments' | 'size_unknown'

export function validateStagedAttachmentCandidate(
  currentCount: number,
  candidate: Pick<StagedTaskAttachment, 'contentType' | 'sizeBytes'>,
): AttachmentValidationError | null {
  const result = canAttachFile({
    contentType: candidate.contentType,
    byteSize: candidate.sizeBytes,
    currentCount,
  })
  if (!result.ok) {
    switch (result.reason) {
      case 'count_exceeded':
        return 'max_attachments'
      case 'content_type_not_allowed':
        return 'type_not_allowed'
      case 'file_too_large':
        return 'file_too_large'
    }
  }
  if (candidate.sizeBytes <= 0) {
    return 'size_unknown'
  }
  return null
}

export function attachmentValidationMessage(error: AttachmentValidationError): string {
  switch (error) {
    case 'type_not_allowed':
      return 'That file type is not supported. Use images, PDF, or text files.'
    case 'file_too_large':
      return 'Each file must be 10 MB or smaller.'
    case 'max_attachments':
      return 'You can attach up to 10 files per task.'
    case 'size_unknown':
      return 'Could not verify this file size. Try picking it again or choose a different file.'
  }
}

export function resolveTaskEditOrphanImageStorageId(
  attachments: readonly { storageId: string }[],
  legacyImageStorageId?: string | null,
): string | undefined {
  if (!legacyImageStorageId) return undefined
  if (some(attachments, (row) => row.storageId === legacyImageStorageId)) return undefined
  return legacyImageStorageId
}

export function effectiveAttachmentCount(
  attachments: readonly { storageId: string }[],
  legacyImageStorageId?: string | null,
): number {
  return size(attachments) + (resolveTaskEditOrphanImageStorageId(attachments, legacyImageStorageId) ? 1 : 0)
}

export function remainingAttachmentSlots(currentCount: number): number {
  return max([0, MAX_STAGED_ATTACHMENTS - currentCount]) ?? 0
}

export function photoPickerSelectionLimit(currentCount: number): number {
  return max([1, remainingAttachmentSlots(currentCount)]) ?? 1
}

export function attachmentValidationSubmitCode(error: AttachmentValidationError): string {
  switch (error) {
    case 'type_not_allowed':
      return 'attachment_content_type_not_allowed'
    case 'file_too_large':
      return 'attachment_file_too_large'
    case 'max_attachments':
      return 'attachment_count_exceeded'
    case 'size_unknown':
      return 'attachment_size_unknown'
  }
}

export function attachmentSubmitErrorMessage(error: unknown): string {
  const message = String(get(error, 'message', error ?? ''))
  if (includes(message, 'attachment_content_type_not_allowed')) {
    return attachmentValidationMessage('type_not_allowed')
  }
  if (includes(message, 'attachment_file_too_large')) {
    return attachmentValidationMessage('file_too_large')
  }
  if (includes(message, 'attachment_count_exceeded')) {
    return attachmentValidationMessage('max_attachments')
  }
  if (includes(message, 'attachment_upload_failed')) {
    return 'Could not upload an attachment. Check your connection and try again.'
  }
  if (includes(message, 'attachment_size_unknown')) {
    return attachmentValidationMessage('size_unknown')
  }
  return 'Could not create task. Please try again.'
}

export function hasStagedAttachments(attachments: StagedTaskAttachment[] | undefined): boolean {
  return size(filter(attachments, Boolean)) > 0
}

export function attachmentDisplayName(row: { fileName?: string; contentType: string; kind: 'image' | 'file' }): string {
  const trimmed = trim(row.fileName ?? '')
  if (!isEmpty(trimmed)) return trimmed
  if (row.kind === 'image' || startsWith(row.contentType, 'image/')) return 'Image'
  if (row.contentType === 'application/pdf') return 'PDF'
  return 'File'
}

export type StagedAttachmentBase = {
  id: string
  uri: string
  contentType: string
  fileName: string
  sizeBytes: number
}

export type StagedLocalAttachment = StagedTaskAttachment

export type FileInfoGetter = (uri: string) => Promise<{ exists: boolean; size?: number }>

export type PrepareCandidateInput = {
  uri: string
  mimeType?: string | null
  fileName: string
  sizeHint?: number | null
}

type PrepareCandidateResult =
  | { ok: true; candidate: ResolvedStagedAttachmentMeta }
  | { ok: false; error: AttachmentValidationError }

async function resolveStagedAttachmentMeta(
  uri: string,
  contentType: string,
  fileName: string,
  sizeHint?: number | null,
  getFileInfo?: FileInfoGetter,
): Promise<ResolvedStagedAttachmentMeta | null> {
  let sizeBytes = sizeHint != null && sizeHint > 0 ? sizeHint : 0
  if (sizeBytes <= 0) {
    if (!getFileInfo) {
      return null
    }
    const info = await getFileInfo(uri)
    sizeBytes = info.exists ? (info.size ?? 0) : 0
  }
  if (sizeBytes <= 0) {
    return null
  }
  return { uri, contentType, fileName, sizeBytes }
}

export async function prepareStagedAttachmentCandidate(
  input: PrepareCandidateInput,
  getFileInfo?: FileInfoGetter,
): Promise<PrepareCandidateResult> {
  const contentType = normalizeContentType(input.mimeType, input.fileName)
  if (!contentType) {
    return { ok: false, error: 'type_not_allowed' }
  }
  const candidate = await resolveStagedAttachmentMeta(
    input.uri,
    contentType,
    input.fileName,
    input.sizeHint,
    getFileInfo,
  )
  if (!candidate) {
    return { ok: false, error: 'size_unknown' }
  }
  return { ok: true, candidate }
}
