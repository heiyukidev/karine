import { assign, get } from 'lodash'

import type { TagEditPendingWriteArgs } from '../pendingWriteCloud'
import { catalogEditKind } from './catalog'
import { defined, stringOrUndefined } from './kind'

/** Renames a Tag, recolors it, or changes its status. */
export const editTag = catalogEditKind({
  targetKind: 'tag',
  intent: 'editTag',
  read: (intent) => ({ targetId: intent.tagId, patch: intent.patch }),
  args: (tagId, patch): TagEditPendingWriteArgs =>
    assign(
      { tagId },
      defined({
        title: stringOrUndefined(get(patch, 'title')),
        color: stringOrUndefined(get(patch, 'color')),
        status: stringOrUndefined(get(patch, 'status')),
      }),
    ),
  send: (server, args) => server.updateTag(args),
})
