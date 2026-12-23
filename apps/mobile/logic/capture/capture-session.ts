import { assign } from 'lodash'

import {
  submitCaptureCreate as submitPackageCaptureCreate,
  type CaptureComposeValues,
  type CaptureCreateSubmitDeps,
  type CaptureCreateSubmitResult,
} from '@karine/task-logic/capture'
import { reactNativeStorageUploadFetch } from '@/logic/attach/storageUpload'

export {
  applyCaptureDismiss,
  applyCaptureOpen,
  attachmentSubmitErrorMessage,
  canSubmitCapture,
  clearCaptureSheetDraft,
  createCaptureSheetLifecycle,
  markCaptureCreateSuccess,
  resolveCaptureComposeTeamId,
  resolveCaptureFormValues,
  resolveCaptureSubmit,
  type CaptureComposeValues,
  type CaptureCreatePayload,
  type CaptureCreateSubmitDeps,
  type CaptureCreateSubmitResult,
  type CaptureCreateTaskArgs,
  type CaptureDismissApplyInput,
  type CaptureOpenApplyInput,
  type CaptureOpenApplyResult,
  type CaptureSessionOptions,
  type CaptureSheetFormPort,
  type CaptureSheetLifecycle,
  type CaptureSubmitUploadDeps,
  type CreateSheetDefaultsInput,
  type StagedTaskAttachment,
} from '@karine/task-logic/capture'

export async function submitCaptureCreate(
  values: CaptureComposeValues,
  deps: CaptureCreateSubmitDeps,
): Promise<CaptureCreateSubmitResult> {
  return submitPackageCaptureCreate(
    values,
    assign({}, deps, {
      fetch: deps.fetch ?? reactNativeStorageUploadFetch,
    }),
  )
}
