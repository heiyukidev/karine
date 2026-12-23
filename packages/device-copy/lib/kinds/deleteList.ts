import { catalogDeleteKind } from './catalog'

/** Deletes a List. */
export const deleteList = catalogDeleteKind({
  targetKind: 'list',
  intent: 'deleteList',
  targetIdOf: (intent) => intent.listId,
  send: (server, teamId) => server.deleteList({ teamId }),
})
