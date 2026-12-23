import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import { createManageSaveChrome, type ManageCatalogSaveInput, type ManageSavePresent } from '../manage-save-chrome'

const ORG = 'org_1'
const LIST = 'team_house'
const TAG = 'tag_leroy'
const FILTER = 'filter_today'

const LIST_LEAVE = { kind: 'list' as const, orgId: ORG, teamId: LIST }
const TAG_LEAVE = { kind: 'tag' as const, orgId: ORG, tagId: TAG }
const FILTER_LEAVE = { kind: 'filter' as const, orgId: ORG, filterId: FILTER }

const memoryPresent = (overrides: Partial<ManageSavePresent> = {}): ManageSavePresent =>
  assign(
    {
      alert: vi.fn(),
      navigate: vi.fn(),
    },
    overrides,
  )

const memoryWrite = <T>(result: T, overrides: { write?: () => Promise<T> } = {}) =>
  assign({ write: vi.fn(async () => result) }, overrides)

const chromeFor = (present: ManageSavePresent = memoryPresent()) => createManageSaveChrome({ present })

describe('createManageSaveChrome list create', () => {
  it('skips the write and alerts that the name is required when the name is empty', async () => {
    const write = vi.fn(async () => ({ _id: LIST }))
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'create',
        orgId: ORG,
        name: '   ',
        write,
      }),
    ).toEqual({ kind: 'skip' })
    expect(write).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
    expect(present.alert).toHaveBeenCalledWith('Name is required', '')
  })

  it('skips and does not write when orgId is missing', async () => {
    const write = vi.fn(async () => ({ _id: LIST }))
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'create',
        orgId: '  ',
        name: 'House',
        write,
      }),
    ).toEqual({ kind: 'skip' })
    expect(write).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('writes trimmed name and navigates to the list', async () => {
    const { write } = memoryWrite({ _id: LIST })
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'create',
        orgId: `  ${ORG}  `,
        name: '  House  ',
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ orgId: ORG, name: 'House' })
    expect(present.navigate).toHaveBeenCalledWith(LIST_LEAVE)
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('accepts created rows that only expose id', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'create',
        orgId: ORG,
        name: 'House',
        write: vi.fn(async () => ({ id: LIST })),
      }),
    ).toEqual({ kind: 'done' })
    expect(present.navigate).toHaveBeenCalledWith(LIST_LEAVE)
  })

  it('skips when the write returns no id', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'create',
        orgId: ORG,
        name: 'House',
        write: vi.fn(async () => null),
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.navigate).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts Could not save. Please try again. on write failure', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'create',
        orgId: ORG,
        name: 'House',
        write: vi.fn(async () => {
          throw new Error('Access denied')
        }),
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Could not save. Please try again.')
    expect(present.navigate).not.toHaveBeenCalled()
  })
})

describe('createManageSaveChrome list edit', () => {
  it('skips and does not write when name or listId is empty', async () => {
    const write = vi.fn(async () => undefined)
    const present = memoryPresent()
    const chrome = chromeFor(present)
    const emptyName: ManageCatalogSaveInput = {
      entity: 'list',
      mode: 'edit',
      orgId: ORG,
      name: '  ',
      listId: LIST,
      write,
    }
    const emptyListId: ManageCatalogSaveInput = {
      entity: 'list',
      mode: 'edit',
      orgId: ORG,
      name: 'House',
      listId: '',
      write,
    }
    expect(await chrome.save(emptyName)).toEqual({ kind: 'skip' })
    expect(await chrome.save(emptyListId)).toEqual({ kind: 'skip' })
    expect(write).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('writes trimmed name and navigates to the list', async () => {
    const { write } = memoryWrite(undefined)
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'edit',
        orgId: ORG,
        name: '  House  ',
        listId: `  ${LIST}  `,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ name: 'House', listId: LIST })
    expect(present.navigate).toHaveBeenCalledWith(LIST_LEAVE)
  })

  it('alerts Could not save. Please try again. on write failure', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'list',
        mode: 'edit',
        orgId: ORG,
        name: 'House',
        listId: LIST,
        write: vi.fn(async () => {
          throw new Error('boom')
        }),
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Could not save. Please try again.')
    expect(present.navigate).not.toHaveBeenCalled()
  })
})

describe('createManageSaveChrome tag create', () => {
  it('skips when title or teamId is empty, even if orgId is set', async () => {
    const write = vi.fn(async () => ({ _id: TAG }))
    const present = memoryPresent()
    const chrome = chromeFor(present)
    expect(
      await chrome.save({
        entity: 'tag',
        mode: 'create',
        orgId: ORG,
        title: '  ',
        teamId: LIST,
        write,
      }),
    ).toEqual({ kind: 'skip' })
    expect(
      await chrome.save({
        entity: 'tag',
        mode: 'create',
        orgId: ORG,
        title: 'Leroy',
        teamId: '',
        write,
      }),
    ).toEqual({ kind: 'skip' })
    expect(write).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('does not skip on empty orgId when title and teamId are set', async () => {
    const { write } = memoryWrite({ _id: TAG })
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'tag',
        mode: 'create',
        orgId: '',
        title: 'Leroy',
        teamId: LIST,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ title: 'Leroy', teamId: LIST })
    expect(present.navigate).toHaveBeenCalledWith({ kind: 'tag', orgId: '', tagId: TAG })
  })

  it('writes trimmed title and navigates to the tag list', async () => {
    const { write } = memoryWrite({ _id: TAG })
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'tag',
        mode: 'create',
        orgId: ORG,
        title: '  Leroy  ',
        teamId: `  ${LIST}  `,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ title: 'Leroy', teamId: LIST })
    expect(present.navigate).toHaveBeenCalledWith(TAG_LEAVE)
  })
})

describe('createManageSaveChrome tag edit', () => {
  it('writes trimmed title and navigates to the tag list', async () => {
    const { write } = memoryWrite(undefined)
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'tag',
        mode: 'edit',
        orgId: ORG,
        title: '  Leroy  ',
        tagId: `  ${TAG}  `,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ title: 'Leroy', tagId: TAG })
    expect(present.navigate).toHaveBeenCalledWith(TAG_LEAVE)
  })
})

describe('createManageSaveChrome filter create', () => {
  it('skips and does not write when orgId is missing', async () => {
    const write = vi.fn(async () => ({ _id: FILTER }))
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'filter',
        mode: 'create',
        orgId: '',
        name: 'Today',
        write,
      }),
    ).toEqual({ kind: 'skip' })
    expect(write).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('writes trimmed name and navigates to the dashboard', async () => {
    const { write } = memoryWrite({ _id: FILTER })
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'filter',
        mode: 'create',
        orgId: ORG,
        name: '  Today  ',
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ orgId: ORG, name: 'Today' })
    expect(present.navigate).toHaveBeenCalledWith(FILTER_LEAVE)
  })

  it('alerts Could not save. Please try again. on write failure', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'filter',
        mode: 'create',
        orgId: ORG,
        name: 'Today',
        write: vi.fn(async () => {
          throw new Error('nope')
        }),
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Could not save. Please try again.')
    expect(present.navigate).not.toHaveBeenCalled()
  })
})

describe('createManageSaveChrome filter edit', () => {
  it('writes trimmed name and navigates to the dashboard', async () => {
    const { write } = memoryWrite(undefined)
    const present = memoryPresent()
    expect(
      await chromeFor(present).save({
        entity: 'filter',
        mode: 'edit',
        orgId: ORG,
        name: '  Today  ',
        filterId: `  ${FILTER}  `,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ name: 'Today', filterId: FILTER })
    expect(present.navigate).toHaveBeenCalledWith(FILTER_LEAVE)
  })
})
