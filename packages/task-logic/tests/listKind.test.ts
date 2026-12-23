import { describe, expect, it } from 'vitest'
import { canChangeListKind, isCollectionList, isListKind, listKindOf } from '../list-kind'

describe('listKindOf', () => {
  it('reads an absent or unknown kind as tasks', () => {
    expect(listKindOf({})).toBe('tasks')
    expect(listKindOf(null)).toBe('tasks')
    expect(listKindOf({ kind: 'shelf' })).toBe('tasks')
    expect(listKindOf({ kind: 'tasks' })).toBe('tasks')
  })

  it('reads collection', () => {
    expect(listKindOf({ kind: 'collection' })).toBe('collection')
  })

  it('keeps the Inbox as tasks even when a kind is stored', () => {
    expect(listKindOf({ kind: 'collection', isDeletable: false })).toBe('tasks')
  })
})

describe('isCollectionList', () => {
  it('is true only for a non-Inbox List marked collection', () => {
    expect(isCollectionList({ kind: 'collection', isDeletable: true })).toBe(true)
    expect(isCollectionList({ kind: 'collection', isDeletable: false })).toBe(false)
    expect(isCollectionList({ kind: 'tasks' })).toBe(false)
    expect(isCollectionList(undefined)).toBe(false)
  })
})

describe('isListKind', () => {
  it('accepts the two kinds only', () => {
    expect(isListKind('tasks')).toBe(true)
    expect(isListKind('collection')).toBe(true)
    expect(isListKind('Collection')).toBe(false)
    expect(isListKind(undefined)).toBe(false)
  })
})

describe('canChangeListKind', () => {
  const list = { ownerIds: ['user_owner'], isDeletable: true }

  it('lets the List owner change it', () => {
    expect(canChangeListKind(list, 'user_owner')).toBe(true)
  })

  it('keeps it read-only for non-owners and signed-out viewers', () => {
    expect(canChangeListKind(list, 'user_member')).toBe(false)
    expect(canChangeListKind(list, '')).toBe(false)
    expect(canChangeListKind(list, undefined)).toBe(false)
  })

  it('never lets the Inbox change', () => {
    expect(canChangeListKind({ ownerIds: ['user_owner'], isDeletable: false }, 'user_owner')).toBe(false)
  })
})
