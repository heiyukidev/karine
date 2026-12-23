import type { CommonCallerDrain } from './commonCallerDrain'
import type { PendingWriteRecord } from './deviceCopyStore'
import type { UnrecognizedWrite, WriteIntent, WriteResult } from './intents'
import { kindOfWrite } from './kinds'

export type { UnrecognizedWrite, WriteIntent, WriteRefusalReason, WriteResult } from './intents'

/** One intent through the drain's local commit. Returns before any cloud call. */
export function commitIntent(
  drain: CommonCallerDrain,
  who: { userId: string; orgId: string },
  intent: WriteIntent,
): WriteResult {
  return drain.commit(who, intent)
}

/** Reads the intent a stored Pending write carries, so a Refused write can say what did not save. */
export function intentOfWrite(write: PendingWriteRecord): WriteIntent | UnrecognizedWrite {
  return (
    kindOfWrite(write)?.intentOf(write) ?? {
      type: 'unrecognized',
      action: write.action,
      targetKind: write.targetKind,
      targetId: write.targetId,
    }
  )
}
