import { filter, get, map, reject, size, startsWith } from 'lodash'
import {
  ATTACH_SOURCE_CATALOG,
  view,
  type AttachSourceCatalogItem,
  type StagedTaskAttachment,
} from '@/logic/attachPickPresentation'

export type CaptureAttachExpandCause = 'toggle' | 'collapse' | 'pick'

export type CaptureAttachChip = {
  id: string
  uri: string
  isImage: boolean
  label: string
}

export type CaptureAttachStripView = {
  chips: CaptureAttachChip[]
  showStrip: boolean
}

export type CaptureAttachExpandPick = AttachSourceCatalogItem

export const CAPTURE_ATTACH_EXPAND_PICKS: readonly CaptureAttachExpandPick[] = ATTACH_SOURCE_CATALOG

function captureAttachChipKind(contentType: string): 'image' | 'file' {
  return startsWith(contentType, 'image/') ? 'image' : 'file'
}

function captureAttachChipLabel(attachment: Pick<StagedTaskAttachment, 'fileName' | 'contentType'>): string {
  const contentType = get(attachment, 'contentType')
  return view({ staged: [] }).label({
    fileName: get(attachment, 'fileName'),
    contentType,
    kind: captureAttachChipKind(contentType),
  })
}

export function applyCaptureAttachExpand(expanded: boolean, cause: CaptureAttachExpandCause): boolean {
  if (cause === 'collapse') return false
  if (cause === 'pick') return true
  return !expanded
}

export function captureAttachStripView(attachments: StagedTaskAttachment[] | undefined): CaptureAttachStripView {
  const chips = map(filter(attachments, Boolean), (attachment) => ({
    id: get(attachment, 'id'),
    uri: get(attachment, 'uri'),
    isImage: captureAttachChipKind(get(attachment, 'contentType')) === 'image',
    label: captureAttachChipLabel(attachment),
  }))
  return { chips, showStrip: size(chips) > 0 }
}

export function removeCaptureAttachChip(
  attachments: StagedTaskAttachment[] | undefined,
  attachmentId: string,
): StagedTaskAttachment[] {
  return reject(attachments ?? [], (attachment) => get(attachment, 'id') === attachmentId)
}
