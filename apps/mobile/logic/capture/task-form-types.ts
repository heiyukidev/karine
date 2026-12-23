import type { StagedTaskAttachment } from '@/logic/attachPickPresentation'

export type CaptureComposeValues = {
  title: string
  teamId: string
  stagedAttachments: StagedTaskAttachment[]
}

export type { StagedTaskAttachment }
