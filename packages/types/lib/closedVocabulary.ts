import { includes, values } from 'lodash'

export function parseClosed<T>(vocabulary: object, raw: unknown, fallback: T): T
export function parseClosed<T>(vocabulary: object, raw: unknown): T | undefined
export function parseClosed<T>(vocabulary: object, raw: unknown, fallback?: T): T | undefined {
  if (includes(values(vocabulary), raw)) {
    return raw as T
  }
  return fallback
}

export const Priority = {
  Neutral: 'Neutral',
  Low: 'Low',
  Medium: 'Medium',
  High: 'High',
} as const
export type Priority = (typeof Priority)[keyof typeof Priority]

export function parsePriority(raw: unknown): Priority {
  return parseClosed(Priority, raw, Priority.Neutral)
}

export const TaskStatus = {
  active: 'active',
  completed: 'completed',
  archived: 'archived',
  deleted: 'deleted',
} as const
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus]

export function parseTaskStatus(raw: unknown): TaskStatus {
  return parseClosed(TaskStatus, raw, TaskStatus.active)
}

export const TagStatus = {
  active: 'active',
  archived: 'archived',
  deleted: 'deleted',
} as const
export type TagStatus = (typeof TagStatus)[keyof typeof TagStatus]

export function parseTagStatus(raw: unknown): TagStatus {
  return parseClosed(TagStatus, raw, TagStatus.active)
}

export const ExternalTaskSourceKind = {
  GoogleEvent: 'google-event',
} as const
export type ExternalTaskSourceKind = (typeof ExternalTaskSourceKind)[keyof typeof ExternalTaskSourceKind]

export function parseExternalTaskSourceKind(raw: unknown): ExternalTaskSourceKind | undefined {
  return parseClosed(ExternalTaskSourceKind, raw)
}

export function priorityRank(priority: string | undefined): number {
  switch (priority) {
    case Priority.High:
      return 0
    case Priority.Medium:
      return 1
    case Priority.Low:
      return 2
    default:
      return 3
  }
}

export function closedValues(vocabulary: object): unknown[] {
  return values(vocabulary)
}
