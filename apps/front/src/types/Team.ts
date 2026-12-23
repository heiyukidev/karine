import type { ListKind } from '@karine/task-logic/list-kind'
import type { Org } from './Org'

export interface Team {
  _id?: string
  id?: string
  name: string
  pictureUrl?: string
  isDeletable: boolean
  isActive: boolean
  kind?: ListKind
  ownerIds?: string[]
  orgId: string // REST API returns flat ID
  org?: Org // Optional - only populated in some contexts
}

export interface TeamInput {
  name: string
  orgId: string
  pictureUrl?: string
  kind?: ListKind
}
