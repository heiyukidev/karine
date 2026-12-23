import { filter, includes, map, sortBy, uniq } from 'lodash'

import type { PendingWriteRecord } from './deviceCopyStore'

const DID_NOT_SAVE_TARGET_KINDS = new Set(['task', 'list', 'tag'])

/** Target ids (task, list, or tag) that carry a Refused write (didn't-save mark). */
export const didNotSaveTaskIds = (writes: readonly PendingWriteRecord[], orgId?: string): string[] =>
  sortBy(
    uniq(
      map(
        filter(
          writes,
          (write) =>
            write.status === 'refused' &&
            DID_NOT_SAVE_TARGET_KINDS.has(write.targetKind) &&
            (orgId === undefined || write.orgId === orgId),
        ),
        (write) => write.targetId,
      ),
    ),
  )

/** True when this target id has a Refused write (task, list, or tag). Pending is quiet. */
export const hasDidNotSaveMark = (writes: readonly PendingWriteRecord[], targetId: string, orgId?: string): boolean =>
  includes(didNotSaveTaskIds(writes, orgId), targetId)
