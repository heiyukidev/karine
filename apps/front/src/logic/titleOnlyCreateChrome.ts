import type { CaptureCreateInput, TagCatalogSource } from '@karine/task-logic/capture'
import { get, isEmpty, trim } from 'lodash'

import { buildTaskCreateInputFromTitle, type TaskViewDefaults } from './home'

const ERROR_TITLE = 'Error'
const REQUIRED_NAME_TITLE = 'Name is required'
const CREATE_SUCCESS_TOAST = 'Task created successfully'
const CREATE_ERROR_FALLBACK = 'Failed to create task'

export type TitleOnlyCreateChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type TitleOnlyCreatePresent = {
  alert: (title: string, message: string) => void
  toast: (message: string) => void
}

export type TitleOnlyCreateSubmitInput = {
  title: string
  teamId: string
  tagCatalog?: TagCatalogSource[]
  parseOptions: { now: Date | number; timezone: string }
  viewDefaults?: TaskViewDefaults
}

export type TitleOnlyCreatedTask = {
  id: string
}

export type TitleOnlyCreateChrome = {
  submit: (input: TitleOnlyCreateSubmitInput) => Promise<TitleOnlyCreateChromeWrite>
}

const createdTaskId = (created: unknown): string => {
  const id = get(created, '_id') || get(created, 'id')
  return typeof id === 'string' ? id : ''
}

const SKIP: TitleOnlyCreateChromeWrite = { kind: 'skip' }
const DONE: TitleOnlyCreateChromeWrite = { kind: 'done' }

const messageFromError = (err: unknown, fallback: string): string => (err instanceof Error ? err.message : fallback)

export const createTitleOnlyTaskChrome = ({
  create,
  present,
  onCreated,
}: {
  create: (input: CaptureCreateInput) => Promise<unknown>
  present: TitleOnlyCreatePresent
  onCreated?: (task: TitleOnlyCreatedTask) => void
}): TitleOnlyCreateChrome => ({
  submit: async (submitInput) => {
    if (isEmpty(trim(submitInput.title))) {
      present.alert(REQUIRED_NAME_TITLE, '')
      return SKIP
    }
    const input = buildTaskCreateInputFromTitle(submitInput)
    if (!input) return SKIP
    let created: unknown
    try {
      created = await create(input)
    } catch (err) {
      present.alert(ERROR_TITLE, messageFromError(err, CREATE_ERROR_FALLBACK))
      return SKIP
    }
    present.toast(CREATE_SUCCESS_TOAST)
    const id = createdTaskId(created)
    if (id) onCreated?.({ id })
    return DONE
  },
})
