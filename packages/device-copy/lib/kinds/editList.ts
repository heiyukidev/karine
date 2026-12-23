import { isListKind } from '@karine/task-logic/list-kind'
import { assign, get } from 'lodash'

import type { ListEditPendingWriteArgs } from '../pendingWriteCloud'
import { catalogEditKind } from './catalog'
import { defined, stringOrUndefined } from './kind'

/** Renames a List, or changes its picture or List kind. */
export const editList = catalogEditKind({
  targetKind: 'list',
  intent: 'editList',
  read: (intent) => ({ targetId: intent.listId, patch: intent.patch }),
  args: (teamId, patch): ListEditPendingWriteArgs => {
    const kind: unknown = get(patch, 'kind')
    return assign(
      { teamId },
      defined({
        name: stringOrUndefined(get(patch, 'name')),
        pictureUrl: stringOrUndefined(get(patch, 'pictureUrl')),
        kind: isListKind(kind) ? kind : undefined,
      }),
    )
  },
  send: (server, args) => server.updateList(args),
})
