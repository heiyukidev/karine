import { buildTaskImageExportFilename } from '@karine/task-logic/attachments'

export type WebTaskImageSaveResult = 'blob' | 'direct' | 'tab'

const REVOKE_OBJECT_URL_DELAY_MS = 2000

export const isCrossOriginUrl = (url: string): boolean => {
  try {
    const resolved = new URL(url, window.location.href)
    return resolved.origin !== window.location.origin
  } catch {
    return true
  }
}

const triggerAnchorDownload = (href: string, filename: string) => {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

const triggerBlobDownload = (blob: Blob, filename: string) => {
  const objectUrl = URL.createObjectURL(blob)
  triggerAnchorDownload(objectUrl, filename)
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), REVOKE_OBJECT_URL_DELAY_MS)
}

export const saveTaskImageInBrowser = async (args: {
  url: string
  storageId: string
}): Promise<{ result: WebTaskImageSaveResult; filename: string }> => {
  const filename = buildTaskImageExportFilename(args.storageId, { url: args.url })

  try {
    const response = await fetch(args.url)
    if (!response.ok) {
      throw new Error('fetch_failed')
    }

    const blob = await response.blob()
    const resolvedFilename = buildTaskImageExportFilename(args.storageId, {
      contentType: response.headers.get('content-type'),
      url: args.url,
    })
    triggerBlobDownload(blob, resolvedFilename)
    return { result: 'blob', filename: resolvedFilename }
  } catch {
    if (!isCrossOriginUrl(args.url)) {
      triggerAnchorDownload(args.url, filename)
      return { result: 'direct', filename }
    }

    window.open(args.url, '_blank', 'noopener,noreferrer')
    return { result: 'tab', filename }
  }
}
