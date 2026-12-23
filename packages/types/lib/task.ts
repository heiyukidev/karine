import type { ExternalTaskSourceKind, Priority, TagStatus, TaskStatus } from './closedVocabulary'
import type { RecurrenceAttach, RecurrenceConfig } from './recurrence'
import type { TrackingConfig } from './tracking'

export interface ExternalTaskSource {
  kind: ExternalTaskSourceKind
}

export interface Task {
  id: string
  createdAt?: number
  title: string
  description?: string
  status: TaskStatus
  ownerId: string
  teamId: string
  parentId?: string
  tagIds?: string[]
  priority: Priority
  dueTime?: number
  endTime?: number
  originalOccurrenceDueTime?: number
  externalSource?: ExternalTaskSource
  completedAt?: number
  imageStorageId?: string
  recurrence?: RecurrenceConfig
  tracking?: TrackingConfig
}

export type TaskInput = {
  title: string
  teamId: string
  description?: string
  tagIds?: string[]
  priority?: Priority
  dueTime?: number
  recurrence?: RecurrenceAttach
  imageStorageId?: string
}

export interface Tag {
  id: string
  createdAt?: number
  title: string
  color: string
  status: TagStatus
  ownerId: string
  teamId: string
}
