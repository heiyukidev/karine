import {
  assign,
  concat,
  flatMap,
  forEach,
  get,
  has,
  isEmpty,
  map,
  pick as pickFields,
  size,
  some,
  startsWith,
} from 'lodash'
import { DOCUMENT_PICKER_MIME_TYPES } from './taskAttachmentAllowlist'
import {
  attachmentDisplayName,
  attachmentSubmitErrorMessage,
  attachmentValidationMessage,
  effectiveAttachmentCount,
  photoPickerSelectionLimit,
  prepareStagedAttachmentCandidate,
  remainingAttachmentSlots,
  resolveTaskEditOrphanImageStorageId,
  validateStagedAttachmentCandidate,
  type AttachmentValidationError,
  type FileInfoGetter,
  type PrepareCandidateInput,
  type ResolvedStagedAttachmentMeta,
  type StagedAttachmentBase,
  type StagedLocalAttachment,
} from './attachSession'
import {
  uploadAttachmentFile,
  type AttachStorageUploadFetch,
  type AttachStorageUploadRegister,
} from './attachStorageUpload'

export type { FileInfoGetter, StagedAttachmentBase, StagedLocalAttachment, StagedTaskAttachment } from './attachSession'

export type { AttachStorageUploadFetch, AttachStorageUploadRegister } from './attachStorageUpload'

export type AttachPickSource = 'camera' | 'photos' | 'files'

export type AttachSourceCatalogItem = {
  source: AttachPickSource
  label: string
}

export const ATTACH_SOURCE_CATALOG: readonly AttachSourceCatalogItem[] = [
  { source: 'camera', label: 'Camera' },
  { source: 'photos', label: 'Photos' },
  { source: 'files', label: 'Files' },
]

type AttachSourceSheetAction = {
  source: AttachPickSource
  text: string
}

type AttachSourceSheetCancel = {
  text: 'Cancel'
  style: 'cancel'
}

export type AttachSourceSheetPlan = {
  title: 'Attach'
  actions: AttachSourceSheetAction[]
  cancel: AttachSourceSheetCancel
}

export const attachSourceSheetPlan: AttachSourceSheetPlan = {
  title: 'Attach',
  actions: map(ATTACH_SOURCE_CATALOG, (item) => ({
    source: get(item, 'source'),
    text: get(item, 'label'),
  })),
  cancel: { text: 'Cancel', style: 'cancel' },
}

type AttachCameraPickedAsset = {
  uri: string
  mimeType?: string | null
  fileName?: string | null
  fileSize?: number | null
}

type AttachLibraryPickedAsset = AttachCameraPickedAsset

type AttachDocumentPickedAsset = {
  uri: string
  mimeType?: string | null
  name: string
  size?: number | null
}

export type AttachCameraPickResult =
  | { status: 'canceled' }
  | { status: 'captured'; asset: AttachCameraPickedAsset }
  | { status: 'failed'; reason: 'camera_unavailable' | 'permission_denied' }

export type AttachLibraryPickResult =
  | { status: 'canceled' }
  | { status: 'picked'; assets: AttachLibraryPickedAsset[] }
  | { status: 'failed'; reason: 'permission_denied' }

type AttachDocumentPickResult = { canceled: true } | { canceled: false; assets: AttachDocumentPickedAsset[] }

type AttachCameraPickerOptions = {
  mediaTypes: Array<'images'>
  quality: number
}

type AttachLibraryPickerOptions = AttachCameraPickerOptions & {
  allowsMultipleSelection: boolean
  selectionLimit: number
}

type AttachCameraPicker = (options: AttachCameraPickerOptions) => Promise<AttachCameraPickResult>

type AttachLibraryPicker = (options: AttachLibraryPickerOptions) => Promise<AttachLibraryPickResult>

export type AttachDocumentPicker = (options: {
  type: string | string[]
  copyToCacheDirectory: boolean
  multiple: boolean
}) => Promise<AttachDocumentPickResult>

type AttachPersistFn = (
  candidate: ResolvedStagedAttachmentMeta,
) => Promise<{ ok: true } | { ok: false; error?: unknown }>

type AttachAfterValidResult<T extends StagedAttachmentBase = StagedAttachmentBase> =
  | { status: 'appended'; item: T }
  | { status: 'persisted' }
  | { status: 'persist_failed'; error?: unknown }

type AttachAfterValidFn<T extends StagedAttachmentBase = StagedAttachmentBase> = (
  candidate: ResolvedStagedAttachmentMeta,
) => Promise<AttachAfterValidResult<T>>

type AttachPickSession<T extends StagedAttachmentBase = StagedAttachmentBase> = {
  afterValid: AttachAfterValidFn<T>
  getFileInfo: FileInfoGetter
  pickCamera: AttachCameraPicker
  pickLibrary: AttachLibraryPicker
  pickDocument: AttachDocumentPicker
  current?: T[]
  currentCount?: number
}

type AttachPickAssetNote =
  | { status: 'appended' }
  | { status: 'persisted' }
  | { status: 'rejected'; error: AttachmentValidationError }
  | { status: 'persist_failed'; error?: unknown }

type AttachPickOutcome<T extends StagedAttachmentBase = StagedAttachmentBase> =
  | { status: 'canceled' }
  | { status: 'blocked'; reason: 'max_attachments' }
  | { status: 'failed'; reason: 'permission_denied' | 'camera_unavailable' }
  | { status: 'processed'; notes: AttachPickAssetNote[]; next?: T[] }

function stageOnPick<T extends StagedLocalAttachment>(createId: () => string): AttachAfterValidFn<T> {
  return async (candidate) => ({
    status: 'appended',
    item: { id: createId(), ...candidate } as T,
  })
}

function persistOnPick(persist: AttachPersistFn): AttachAfterValidFn<StagedAttachmentBase> {
  return async (candidate) => {
    const result = await persist(candidate)
    if (!result.ok) return { status: 'persist_failed', error: result.error }
    return { status: 'persisted' }
  }
}

function checkCanStageMore(currentCount: number): AttachmentValidationError | null {
  if (remainingAttachmentSlots(currentCount) === 0) {
    return 'max_attachments'
  }
  return null
}

function shouldStopPickingAfterReject(error: AttachmentValidationError): boolean {
  return error !== 'type_not_allowed'
}

function sessionCurrentCount<T extends StagedAttachmentBase>(session: AttachPickSession<T>): number {
  if (session.current !== undefined) return size(session.current)
  return session.currentCount ?? 0
}

function cameraOrLibraryAssetToInput(asset: AttachCameraPickedAsset): PrepareCandidateInput {
  return {
    uri: asset.uri,
    mimeType: asset.mimeType,
    fileName: asset.fileName ?? 'photo.jpg',
    sizeHint: asset.fileSize,
  }
}

function documentAssetToInput(asset: AttachDocumentPickedAsset): PrepareCandidateInput {
  return {
    uri: asset.uri,
    mimeType: asset.mimeType,
    fileName: asset.name,
    sizeHint: asset.size,
  }
}

const CAMERA_PICK_OPTIONS: AttachCameraPickerOptions = { mediaTypes: ['images'], quality: 0.8 }

async function processLaunchedAssets<T extends StagedAttachmentBase>(
  session: AttachPickSession<T>,
  inputs: PrepareCandidateInput[],
): Promise<AttachPickOutcome<T>> {
  const accumulating = session.current !== undefined
  let running = accumulating ? session.current : undefined
  let currentCount = sessionCurrentCount(session)
  const notes: AttachPickAssetNote[] = []

  for (const input of inputs) {
    const prepared = await prepareStagedAttachmentCandidate(input, session.getFileInfo)
    if (!prepared.ok) {
      notes.push({ status: 'rejected', error: prepared.error })
      if (shouldStopPickingAfterReject(prepared.error)) break
      continue
    }

    const validationError = validateStagedAttachmentCandidate(currentCount, prepared.candidate)
    if (validationError) {
      notes.push({ status: 'rejected', error: validationError })
      if (shouldStopPickingAfterReject(validationError)) break
      continue
    }

    const committed = await session.afterValid(prepared.candidate)
    if (committed.status === 'appended') {
      notes.push({ status: 'appended' })
      if (running !== undefined) {
        running = concat(running, [committed.item])
      }
      currentCount += 1
      continue
    }
    if (committed.status === 'persisted') {
      notes.push({ status: 'persisted' })
      currentCount += 1
      continue
    }
    notes.push({ status: 'persist_failed', error: committed.error })
    break
  }

  if (running !== undefined) {
    return { status: 'processed', next: running, notes }
  }
  return { status: 'processed', notes }
}

async function runAttachPick<T extends StagedAttachmentBase>(
  source: AttachPickSource,
  session: AttachPickSession<T>,
): Promise<AttachPickOutcome<T>> {
  const currentCount = sessionCurrentCount(session)

  if (source === 'photos' || source === 'files') {
    const capError = checkCanStageMore(currentCount)
    if (capError) {
      return { status: 'blocked', reason: 'max_attachments' }
    }
  }

  if (source === 'camera') {
    const launched = await session.pickCamera(CAMERA_PICK_OPTIONS)
    if (launched.status === 'canceled') return { status: 'canceled' }
    if (launched.status === 'failed') return { status: 'failed', reason: launched.reason }
    return processLaunchedAssets(session, [cameraOrLibraryAssetToInput(launched.asset)])
  }

  if (source === 'photos') {
    const launched = await session.pickLibrary({
      ...CAMERA_PICK_OPTIONS,
      allowsMultipleSelection: true,
      selectionLimit: photoPickerSelectionLimit(currentCount),
    })
    if (launched.status === 'failed') return { status: 'failed', reason: launched.reason }
    if (launched.status === 'canceled') return { status: 'canceled' }
    if (isEmpty(launched.assets)) return { status: 'canceled' }
    return processLaunchedAssets(session, map(launched.assets, cameraOrLibraryAssetToInput))
  }

  const launched = await session.pickDocument({
    type: DOCUMENT_PICKER_MIME_TYPES,
    copyToCacheDirectory: true,
    multiple: true,
  })
  if (launched.canceled) return { status: 'canceled' }
  if (isEmpty(launched.assets)) return { status: 'canceled' }
  return processLaunchedAssets(session, map(launched.assets, documentAssetToInput))
}

type AttachStorageUploadHost = {
  generateUrl: () => Promise<string>
  register: AttachStorageUploadRegister
  fetch?: AttachStorageUploadFetch
}

function shouldSkipAttachPickLaunch({
  isLaunching,
  disabled,
  isUploading,
}: {
  isLaunching: boolean
  disabled?: boolean
  isUploading?: boolean
}): boolean {
  return some([isLaunching, disabled, isUploading], Boolean)
}

type AttachPickPresentEffect =
  | { type: 'toast'; message: string }
  | { type: 'camera_permission_alert' }
  | { type: 'photos_settings' }

type AttachPickEffect<T = StagedAttachmentBase> = { type: 'apply_next'; next: T[] } | AttachPickPresentEffect

export const CAMERA_UNAVAILABLE_MESSAGE = 'Camera is not available on this device. Try Photos or Files instead.'

export type AttachPickers = {
  pickCamera: AttachCameraPicker
  pickLibrary: AttachLibraryPicker
  pickDocument: AttachDocumentPicker
  getFileInfo: FileInfoGetter
}

export type AttachPickLaunchLock = {
  isLaunching: boolean
  setLaunching: (next: boolean) => void
  disabled?: boolean
  isUploading?: boolean
}

export type StageAttachPickPorts<T extends StagedAttachmentBase = StagedAttachmentBase> = {
  current: T[]
  applyNext: (next: T[]) => void
}

export type PersistAttachPickPorts = {
  currentCount: number
  generateUrl: () => Promise<string>
  register: AttachStorageUploadRegister
  afterUpload: (storageId: string) => Promise<void>
  fetch?: AttachStorageUploadFetch
}

type AttachPickPresentOverrides = {
  toast?: (message: string) => void
  cameraPermissionAlert?: () => void
  photosSettings?: () => void
}

type AttachPickCommitExtras = {
  createId?: () => string
  lock?: AttachPickLaunchLock
  pickers?: AttachPickers
}

type AttachPickPresentAdapters<T extends StagedAttachmentBase = StagedAttachmentBase> = {
  apply_next?: (next: T[]) => void
  toast?: (message: string) => void
  camera_permission_alert?: () => void
  photos_settings?: () => void
}

function notify(message: string): AttachPickPresentEffect {
  return { type: 'toast', message }
}

function interpretFailed(
  source: AttachPickSource,
  reason: 'permission_denied' | 'camera_unavailable',
): AttachPickPresentEffect[] {
  if (source === 'camera' && reason === 'permission_denied') return [{ type: 'camera_permission_alert' }]
  if (source === 'camera') return [notify(CAMERA_UNAVAILABLE_MESSAGE)]
  if (source === 'photos') return [{ type: 'photos_settings' }]
  return []
}

function interpretProcessedNotes(notes: AttachPickAssetNote[]): AttachPickPresentEffect[] {
  return flatMap(notes, (note) => {
    if (note.status === 'rejected') return [notify(attachmentValidationMessage(note.error))]
    if (note.status === 'persist_failed') return [notify(attachmentSubmitErrorMessage(note.error))]
    return []
  })
}

function interpretAttachPickOutcome<T extends StagedAttachmentBase = StagedAttachmentBase>({
  outcome,
  source,
}: {
  outcome: AttachPickOutcome<T>
  source: AttachPickSource
}): AttachPickEffect<T>[] {
  if (outcome.status === 'canceled') return []
  if (outcome.status === 'blocked') return [notify(attachmentValidationMessage(outcome.reason))]
  if (outcome.status === 'failed') return interpretFailed(source, outcome.reason)
  const applyNext: AttachPickEffect<T>[] = has(outcome, 'next')
    ? [{ type: 'apply_next', next: outcome.next as T[] }]
    : []
  return concat(applyNext, interpretProcessedNotes(outcome.notes))
}

function toastPresent(overrides?: AttachPickPresentOverrides): AttachPickPresentAdapters {
  return {
    toast: overrides?.toast,
    camera_permission_alert: overrides?.cameraPermissionAlert,
    photos_settings: overrides?.photosSettings,
  }
}

function applyAttachPickEffect<T extends StagedAttachmentBase>(
  effect: AttachPickEffect<T>,
  present: AttachPickPresentAdapters<T>,
) {
  if (effect.type === 'apply_next') {
    present.apply_next?.(effect.next)
    return
  }
  if (effect.type === 'toast') {
    present.toast?.(effect.message)
    return
  }
  if (effect.type === 'camera_permission_alert') {
    present.camera_permission_alert?.()
    return
  }
  if (effect.type === 'photos_settings') {
    present.photos_settings?.()
  }
}

async function runAttachPickWithPresentation<T extends StagedAttachmentBase = StagedAttachmentBase>({
  source,
  session,
  present,
}: {
  source: AttachPickSource
  session: AttachPickSession<T>
  present: AttachPickPresentAdapters<T>
}): Promise<void> {
  const outcome = await runAttachPick(source, session)
  forEach(interpretAttachPickOutcome({ outcome, source }), (effect) => {
    applyAttachPickEffect(effect, present)
  })
}

async function withLaunchLock(lock: AttachPickLaunchLock | undefined, run: () => Promise<void>): Promise<void> {
  if (lock && shouldSkipAttachPickLaunch(lock)) return
  lock?.setLaunching(true)
  try {
    await run()
  } finally {
    lock?.setLaunching(false)
  }
}

function resolvePickers(pickers?: AttachPickers): AttachPickers {
  if (!pickers) {
    throw new Error('Attach pickers are required')
  }
  return pickers
}

function resolveCreateId(createId?: () => string): () => string {
  return createId ?? (() => globalThis.crypto.randomUUID())
}

async function runNamedAttachPick<T extends StagedAttachmentBase>({
  source,
  afterValid,
  current,
  currentCount,
  applyNext,
  pickers,
  present,
  lock,
}: {
  source: AttachPickSource
  afterValid: AttachAfterValidFn<T>
  current?: T[]
  currentCount?: number
  applyNext?: (next: T[]) => void
  pickers?: AttachPickers
  present: AttachPickPresentAdapters<T>
  lock?: AttachPickLaunchLock
}): Promise<void> {
  await withLaunchLock(lock, async () => {
    await runAttachPickWithPresentation({
      source,
      session: assign({}, resolvePickers(pickers), {
        afterValid,
        current,
        currentCount,
      }),
      present: applyNext ? assign({}, present, { apply_next: applyNext }) : present,
    })
  })
}

async function stageAttachPick<T extends StagedAttachmentBase>(
  source: AttachPickSource,
  args: StageAttachPickPorts<T> & AttachPickPresentOverrides & AttachPickCommitExtras,
): Promise<void> {
  await runNamedAttachPick({
    source,
    afterValid: stageOnPick(resolveCreateId(args.createId)),
    current: args.current,
    applyNext: args.applyNext,
    pickers: args.pickers,
    present: toastPresent(args),
    lock: args.lock,
  })
}

async function uploadWithHost(
  host: AttachStorageUploadHost,
  file: {
    uri: string
    contentType: string
    fileName: string
    sizeBytes: number
  },
): Promise<string> {
  const fetchPort = host.fetch
  if (!fetchPort) {
    throw new Error('attachment_upload_failed')
  }
  return uploadAttachmentFile(
    {
      generateUrl: host.generateUrl,
      fetch: fetchPort,
      register: host.register,
    },
    pickFields(file, ['uri', 'contentType', 'fileName', 'sizeBytes']),
  )
}

async function persistAttachPick(
  source: AttachPickSource,
  args: PersistAttachPickPorts & AttachPickPresentOverrides & AttachPickCommitExtras,
): Promise<void> {
  await runNamedAttachPick({
    source,
    afterValid: persistOnPick(async (candidate) => {
      try {
        const storageId = await uploadWithHost(pickFields(args, ['generateUrl', 'register', 'fetch']), candidate)
        await args.afterUpload(storageId)
        return { ok: true as const }
      } catch (error) {
        return { ok: false as const, error }
      }
    }),
    currentCount: args.currentCount,
    pickers: args.pickers,
    present: toastPresent(args),
    lock: args.lock,
  })
}

export type AttachPickHost =
  | ({
      commit: 'stage'
    } & StageAttachPickPorts &
      AttachPickPresentOverrides &
      AttachPickCommitExtras)
  | ({
      commit: 'persist'
    } & PersistAttachPickPorts &
      AttachPickPresentOverrides &
      AttachPickCommitExtras)

export async function pick(source: AttachPickSource, host: AttachPickHost): Promise<void> {
  if (host.commit === 'stage') {
    await stageAttachPick(source, host)
    return
  }
  await persistAttachPick(source, host)
}

export type AttachViewQuery =
  | { staged: readonly StagedLocalAttachment[] }
  | {
      attachments: readonly { storageId: string; fileName?: string; contentType: string; kind: 'image' | 'file' }[]
      legacyImageStorageId?: string | null
    }

export type AttachView = {
  currentCount: number
  remainingSlots: number
  canAddMore: boolean
  orphanImageStorageId?: string
  label: (row: { fileName?: string; contentType: string; kind?: 'image' | 'file' }) => string
}

export function view(query: AttachViewQuery): AttachView {
  const label = (row: { fileName?: string; contentType: string; kind?: 'image' | 'file' }): string =>
    attachmentDisplayName({
      fileName: row.fileName,
      contentType: row.contentType,
      kind: row.kind ?? (startsWith(row.contentType, 'image/') ? 'image' : 'file'),
    })

  if ('staged' in query) {
    const currentCount = size(query.staged)
    const remainingSlots = remainingAttachmentSlots(currentCount)
    return {
      currentCount,
      remainingSlots,
      canAddMore: remainingSlots > 0,
      label,
    }
  }

  const currentCount = effectiveAttachmentCount(query.attachments, query.legacyImageStorageId)
  const remainingSlots = remainingAttachmentSlots(currentCount)
  return {
    currentCount,
    remainingSlots,
    canAddMore: remainingSlots > 0,
    orphanImageStorageId: resolveTaskEditOrphanImageStorageId(query.attachments, query.legacyImageStorageId),
    label,
  }
}
