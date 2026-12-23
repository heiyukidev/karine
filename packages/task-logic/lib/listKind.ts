import { includes, trim } from 'lodash'

/** List kind (ADR-0033): `tasks` holds work, `collection` holds items (movies, books). */
export type ListKind = 'tasks' | 'collection'

export const LIST_KINDS: readonly ListKind[] = ['tasks', 'collection']

export type ListKindLike = {
  kind?: string | null
  /** `false` marks the Inbox, which is always `tasks`. */
  isDeletable?: boolean
  ownerIds?: readonly string[]
}

export const isListKind = (value: unknown): value is ListKind => includes(LIST_KINDS, value)

/** Absent or unknown kind reads as `tasks`; the Inbox is always `tasks`. */
export const listKindOf = (list?: ListKindLike | null): ListKind => {
  if (!list || list.isDeletable === false) return 'tasks'
  return list.kind === 'collection' ? 'collection' : 'tasks'
}

/** The one rule every Review and Next up uses to leave a List's Tasks out. */
export const isCollectionList = (list?: ListKindLike | null): boolean => listKindOf(list) === 'collection'

/** Only a List owner may change the kind, and never on the Inbox. */
export const canChangeListKind = (
  list: ListKindLike | null | undefined,
  userId: string | null | undefined,
): boolean => {
  const id = trim(userId ?? '')
  if (!list || id === '' || list.isDeletable === false) return false
  return includes(list.ownerIds ?? [], id)
}
