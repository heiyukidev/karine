import { get, isEmpty, trim } from 'lodash'

const SAVE_ERROR_TITLE = 'Error'
const SAVE_ERROR_MESSAGE = 'Could not save. Please try again.'
const REQUIRED_NAME_TITLE = 'Name is required'

export type ManageSaveChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type ManageSaveLeaveIntent =
  | { kind: 'list'; orgId: string; teamId: string }
  | { kind: 'tag'; orgId: string; tagId: string }
  | { kind: 'filter'; orgId: string; filterId: string }

export type ManageSavePresent = {
  alert: (title: string, message: string) => void
  navigate: (leave: ManageSaveLeaveIntent) => void
}

type CreatedRow = { _id?: string; id?: string } | null | undefined

export type ManageCatalogSaveInput =
  | {
      entity: 'list'
      mode: 'create'
      orgId: string
      name: string
      write: (presented: { orgId: string; name: string }) => Promise<CreatedRow>
    }
  | {
      entity: 'list'
      mode: 'edit'
      orgId: string
      name: string
      listId: string
      write: (presented: { name: string; listId: string }) => Promise<unknown>
    }
  | {
      entity: 'tag'
      mode: 'create'
      orgId: string
      title: string
      teamId: string
      write: (presented: { title: string; teamId: string }) => Promise<CreatedRow>
    }
  | {
      entity: 'tag'
      mode: 'edit'
      orgId: string
      title: string
      tagId: string
      write: (presented: { title: string; tagId: string }) => Promise<unknown>
    }
  | {
      entity: 'filter'
      mode: 'create'
      orgId: string
      name: string
      write: (presented: { orgId: string; name: string }) => Promise<CreatedRow>
    }
  | {
      entity: 'filter'
      mode: 'edit'
      orgId: string
      name: string
      filterId: string
      write: (presented: { name: string; filterId: string }) => Promise<unknown>
    }

export type ManageSaveChrome = {
  save: (input: ManageCatalogSaveInput) => Promise<ManageSaveChromeWrite>
}

const skip: ManageSaveChromeWrite = { kind: 'skip' }
const done: ManageSaveChromeWrite = { kind: 'done' }

const presented = (value: string): string => trim(value)

const createdIdOf = (created: CreatedRow): string => presented(get(created, '_id') ?? get(created, 'id') ?? '')

export const manageSaveLeaveIntent = ({
  entity,
  orgId,
  id,
}: {
  entity: 'list' | 'tag' | 'filter'
  orgId: string
  id: string
}): ManageSaveLeaveIntent => {
  if (entity === 'list') {
    return { kind: 'list', orgId, teamId: id }
  }
  if (entity === 'tag') {
    return { kind: 'tag', orgId, tagId: id }
  }
  return { kind: 'filter', orgId, filterId: id }
}

const runCreate = async (
  write: () => Promise<CreatedRow>,
  toLeave: (createdId: string) => ManageSaveLeaveIntent,
  present: ManageSavePresent,
): Promise<ManageSaveChromeWrite> => {
  try {
    const createdId = createdIdOf(await write())
    if (isEmpty(createdId)) return skip
    present.navigate(toLeave(createdId))
    return done
  } catch {
    present.alert(SAVE_ERROR_TITLE, SAVE_ERROR_MESSAGE)
    return skip
  }
}

const runEdit = async (
  write: () => Promise<unknown>,
  leave: ManageSaveLeaveIntent,
  present: ManageSavePresent,
): Promise<ManageSaveChromeWrite> => {
  try {
    await write()
    present.navigate(leave)
    return done
  } catch {
    present.alert(SAVE_ERROR_TITLE, SAVE_ERROR_MESSAGE)
    return skip
  }
}

export const createManageSaveChrome = ({ present }: { present: ManageSavePresent }): ManageSaveChrome => ({
  save: async (input: ManageCatalogSaveInput): Promise<ManageSaveChromeWrite> => {
    const orgId = presented(input.orgId)

    if (input.entity === 'list' && input.mode === 'create') {
      const name = presented(input.name)
      if (isEmpty(name)) {
        present.alert(REQUIRED_NAME_TITLE, '')
        return skip
      }
      if (isEmpty(orgId)) return skip
      return runCreate(
        () => input.write({ orgId, name }),
        (teamId) => manageSaveLeaveIntent({ entity: 'list', orgId, id: teamId }),
        present,
      )
    }

    if (input.entity === 'list' && input.mode === 'edit') {
      const name = presented(input.name)
      const listId = presented(input.listId)
      if (isEmpty(name) || isEmpty(listId)) return skip
      return runEdit(
        () => input.write({ name, listId }),
        manageSaveLeaveIntent({ entity: 'list', orgId, id: listId }),
        present,
      )
    }

    if (input.entity === 'tag' && input.mode === 'create') {
      const title = presented(input.title)
      const teamId = presented(input.teamId)
      if (isEmpty(title) || isEmpty(teamId)) return skip
      return runCreate(
        () => input.write({ title, teamId }),
        (tagId) => manageSaveLeaveIntent({ entity: 'tag', orgId, id: tagId }),
        present,
      )
    }

    if (input.entity === 'tag' && input.mode === 'edit') {
      const title = presented(input.title)
      const tagId = presented(input.tagId)
      if (isEmpty(title) || isEmpty(tagId)) return skip
      return runEdit(
        () => input.write({ title, tagId }),
        manageSaveLeaveIntent({ entity: 'tag', orgId, id: tagId }),
        present,
      )
    }

    if (input.entity === 'filter' && input.mode === 'create') {
      const name = presented(input.name)
      if (isEmpty(name) || isEmpty(orgId)) return skip
      return runCreate(
        () => input.write({ orgId, name }),
        (filterId) => manageSaveLeaveIntent({ entity: 'filter', orgId, id: filterId }),
        present,
      )
    }

    const name = presented(input.name)
    const filterId = presented(input.filterId)
    if (isEmpty(name) || isEmpty(filterId)) return skip
    return runEdit(
      () => input.write({ name, filterId }),
      manageSaveLeaveIntent({ entity: 'filter', orgId, id: filterId }),
      present,
    )
  },
})
