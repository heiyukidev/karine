import { includes, keys, some, toLower, trim, uniq, values } from 'lodash'

export const MAX_TASK_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

export const ALLOWED_IMAGE_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const

export const READABLE_TEXT_EXTENSIONS = ['txt', 'md', 'markdown', 'csv', 'json'] as const

export const READABLE_TEXT_MIME_BY_EXTENSION: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
}

export const READABLE_TEXT_MIME_TYPES = uniq(values(READABLE_TEXT_MIME_BY_EXTENSION))

export const ALLOWED_FILE_CONTENT_TYPES = ['application/pdf', ...READABLE_TEXT_MIME_TYPES] as const

/** Expo DocumentPicker MIME filter — no `text/*` wildcard; mapped types only (server accepts any `text/*`). */
export const DOCUMENT_PICKER_MIME_TYPES = uniq([
  ...ALLOWED_IMAGE_CONTENT_TYPES,
  'application/pdf',
  ...READABLE_TEXT_MIME_TYPES,
])

export type TaskAttachmentKind = 'image' | 'file'

const CONTENT_TYPE_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
}

/** Text types a browser renders or runs. Stored files are served with their type, so these never count as readable text. */
const ACTIVE_TEXT_CONTENT_TYPES = [
  'text/html',
  'text/xml',
  'text/xsl',
  'text/javascript',
  'text/ecmascript',
  'text/css',
]

/** Lower-cased bare type: `Text/Plain; charset=utf-8` reads as `text/plain`. */
export const normalizeAttachmentContentTypeAlias = (contentType: string): string => {
  const normalized = trim(toLower(contentType).split(';')[0])
  return CONTENT_TYPE_ALIASES[normalized] ?? normalized
}

export const inferReadableTextMimeFromFileName = (fileName?: string): string | null => {
  const ext = fileName?.split('.').pop()?.toLowerCase()
  if (!ext || !includes(keys(READABLE_TEXT_MIME_BY_EXTENSION), ext)) {
    return null
  }
  return READABLE_TEXT_MIME_BY_EXTENSION[ext]
}

export const inferImageMimeFromFileName = (fileName?: string): string | null => {
  const ext = fileName?.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'heic':
      return 'image/heic'
    case 'heif':
      return 'image/heif'
    case 'pdf':
      return 'application/pdf'
    default:
      return null
  }
}

export const isReadableTextContentType = (contentType: string): boolean => {
  const normalized = normalizeAttachmentContentTypeAlias(contentType)
  if (includes(ACTIVE_TEXT_CONTENT_TYPES, normalized)) {
    return false
  }
  if (normalized.startsWith('text/')) {
    return true
  }
  return includes(READABLE_TEXT_MIME_TYPES, normalized)
}

export const isAllowedImageContentType = (contentType: string): boolean => {
  return includes(ALLOWED_IMAGE_CONTENT_TYPES, normalizeAttachmentContentTypeAlias(contentType))
}

export const isAllowedAttachmentContentType = (contentType: string): boolean => {
  const normalized = normalizeAttachmentContentTypeAlias(contentType)
  if (isAllowedImageContentType(normalized)) {
    return true
  }
  if (normalized === 'application/pdf') {
    return true
  }
  return isReadableTextContentType(normalized)
}

export const normalizeAttachmentContentType = (
  contentType: string | null | undefined,
  fileName?: string,
): string | null => {
  if (contentType) {
    const normalized = normalizeAttachmentContentTypeAlias(contentType)
    if (isAllowedAttachmentContentType(normalized)) {
      return normalized
    }
  }

  const fromTextExt = inferReadableTextMimeFromFileName(fileName)
  if (fromTextExt) {
    return fromTextExt
  }

  return inferImageMimeFromFileName(fileName)
}

export const inferAttachmentKind = (contentType: string): TaskAttachmentKind | null => {
  const normalized = normalizeAttachmentContentTypeAlias(contentType)
  if (some(ALLOWED_IMAGE_CONTENT_TYPES, (type) => type === normalized)) {
    return 'image'
  }
  if (normalized === 'application/pdf' || isReadableTextContentType(normalized)) {
    return 'file'
  }
  return null
}

export type CanAttachFileInput = {
  contentType?: string
  fileName?: string
  byteSize?: number
  currentCount?: number
}

export type CanAttachFileRejectReason = 'content_type_not_allowed' | 'file_too_large' | 'count_exceeded'

export type CanAttachFileResult =
  | { ok: true; kind: TaskAttachmentKind; contentType: string }
  | { ok: false; reason: CanAttachFileRejectReason }

export const canAttachFile = ({
  contentType,
  fileName,
  byteSize,
  currentCount,
}: CanAttachFileInput): CanAttachFileResult => {
  if (currentCount !== undefined && currentCount >= MAX_TASK_ATTACHMENTS) {
    return { ok: false, reason: 'count_exceeded' }
  }

  const normalized = normalizeAttachmentContentType(contentType, fileName)
  if (!normalized) {
    return { ok: false, reason: 'content_type_not_allowed' }
  }
  const kind = inferAttachmentKind(normalized)
  if (!kind) {
    return { ok: false, reason: 'content_type_not_allowed' }
  }

  if (byteSize !== undefined && byteSize > MAX_ATTACHMENT_BYTES) {
    return { ok: false, reason: 'file_too_large' }
  }

  return { ok: true, kind, contentType: normalized }
}
