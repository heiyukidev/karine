import { catalogDeleteKind } from './catalog'

/** Deletes a Tag. */
export const deleteTag = catalogDeleteKind({
  targetKind: 'tag',
  intent: 'deleteTag',
  targetIdOf: (intent) => intent.tagId,
  send: (server, tagId) => server.deleteTag({ tagId }),
})
