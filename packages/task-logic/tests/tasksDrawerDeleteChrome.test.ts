import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import { createTasksDrawerDeleteChrome, type TasksDrawerDeletePresent } from '../tasks-drawer-chrome'

const ORG = 'org_1'
const INBOX = 'team_inbox'
const LIST_A = 'team_list'
const TAG_A = 'tag_1'
const FILTER_A = 'dash_1'

const INBOX_LEAVE = { kind: 'inbox' as const, orgId: ORG, teamId: INBOX }
const TODAY_LEAVE = { kind: 'today' as const, orgId: ORG }

const LIST_CONFIRM = {
  title: 'Delete List',
  body: 'Are you sure you want to delete this list? This action cannot be undone.',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Delete', style: 'destructive', role: 'confirm' },
  ],
}

const TAG_CONFIRM = {
  title: 'Delete Tag',
  body: 'Are you sure you want to delete this tag? This action cannot be undone.',
  buttons: LIST_CONFIRM.buttons,
}

const FILTER_CONFIRM = {
  title: 'Delete Filter',
  body: 'Are you sure you want to delete this filter? This action cannot be undone.',
  buttons: LIST_CONFIRM.buttons,
}

const memoryPresent = (overrides: Partial<TasksDrawerDeletePresent> = {}): TasksDrawerDeletePresent =>
  assign(
    {
      alert: vi.fn(),
      confirm: vi.fn(async () => true),
      toast: vi.fn(),
      navigate: vi.fn(),
    },
    overrides,
  )

const memoryWrite = () => vi.fn(async () => undefined)

const failingWrite = (err: unknown) =>
  vi.fn(async () => {
    throw err
  })

const chromeFor = (present: TasksDrawerDeletePresent = memoryPresent()) => createTasksDrawerDeleteChrome({ present })

describe('createTasksDrawerDeleteChrome deleteList', () => {
  it('skips without confirming or writing when teamId is blank', async () => {
    const present = memoryPresent()
    const write = memoryWrite()
    expect(await chromeFor(present).deleteList({ orgId: ORG, teamId: '  ', write })).toEqual({ kind: 'skip' })
    expect(present.confirm).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('presents the Delete List confirm copy from the plan', async () => {
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    await chromeFor(present).deleteList({ orgId: ORG, teamId: LIST_A, write: memoryWrite() })
    expect(present.confirm).toHaveBeenCalledWith(LIST_CONFIRM)
  })

  it('skips without writing when the confirm is cancelled', async () => {
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    const write = memoryWrite()
    expect(await chromeFor(present).deleteList({ orgId: ORG, teamId: LIST_A, write })).toEqual({ kind: 'skip' })
    expect(write).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('writes, toasts, and navigates to Inbox when the selected List is deleted', async () => {
    const present = memoryPresent()
    const write = memoryWrite()
    expect(
      await chromeFor(present).deleteList({
        orgId: ORG,
        teamId: LIST_A,
        selected: { type: 'team', teamId: LIST_A },
        inboxTeamId: INBOX,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ teamId: LIST_A })
    expect(present.toast).toHaveBeenCalledWith('List deleted successfully')
    expect(present.navigate).toHaveBeenCalledWith(INBOX_LEAVE)
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('does not navigate when the deleted List is not selected', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).deleteList({
        orgId: ORG,
        teamId: LIST_A,
        selected: { type: 'team', teamId: 'team_other' },
        inboxTeamId: INBOX,
        write: memoryWrite(),
      }),
    ).toEqual({ kind: 'done' })
    expect(present.toast).toHaveBeenCalledWith('List deleted successfully')
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('does not navigate when orgId is blank', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).deleteList({
        orgId: '  ',
        teamId: LIST_A,
        selected: { type: 'team', teamId: LIST_A },
        inboxTeamId: INBOX,
        write: memoryWrite(),
      }),
    ).toEqual({ kind: 'done' })
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('alerts the error message and skips when the write throws an Error', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).deleteList({
        orgId: ORG,
        teamId: LIST_A,
        selected: { type: 'team', teamId: LIST_A },
        inboxTeamId: INBOX,
        write: failingWrite(new Error('Access denied')),
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Access denied')
    expect(present.toast).not.toHaveBeenCalled()
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('alerts the fallback copy when the write throws a non-Error', async () => {
    const present = memoryPresent()
    expect(await chromeFor(present).deleteList({ orgId: ORG, teamId: LIST_A, write: failingWrite('boom') })).toEqual({
      kind: 'skip',
    })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Failed to delete list')
  })
})

describe('createTasksDrawerDeleteChrome deleteTag', () => {
  it('skips without confirming or writing when tagId is blank', async () => {
    const present = memoryPresent()
    const write = memoryWrite()
    expect(await chromeFor(present).deleteTag({ orgId: ORG, tagId: '', write })).toEqual({ kind: 'skip' })
    expect(present.confirm).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('presents the Delete Tag confirm copy from the plan', async () => {
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    await chromeFor(present).deleteTag({ orgId: ORG, tagId: TAG_A, write: memoryWrite() })
    expect(present.confirm).toHaveBeenCalledWith(TAG_CONFIRM)
  })

  it('writes, toasts, and navigates to Today when the selected Tag is deleted', async () => {
    const present = memoryPresent()
    const write = memoryWrite()
    expect(
      await chromeFor(present).deleteTag({
        orgId: ORG,
        tagId: TAG_A,
        selected: { type: 'tag', tagId: TAG_A },
        inboxTeamId: INBOX,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ tagId: TAG_A })
    expect(present.toast).toHaveBeenCalledWith('Tag deleted successfully')
    expect(present.navigate).toHaveBeenCalledWith(TODAY_LEAVE)
  })

  it('alerts the fallback copy when the write throws a non-Error', async () => {
    const present = memoryPresent()
    expect(await chromeFor(present).deleteTag({ orgId: ORG, tagId: TAG_A, write: failingWrite('boom') })).toEqual({
      kind: 'skip',
    })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Failed to delete tag')
  })
})

describe('createTasksDrawerDeleteChrome deleteFilter', () => {
  it('skips without confirming or writing when dashboardId is blank', async () => {
    const present = memoryPresent()
    const write = memoryWrite()
    expect(await chromeFor(present).deleteFilter({ orgId: ORG, dashboardId: '', write })).toEqual({ kind: 'skip' })
    expect(present.confirm).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('presents the Delete Filter confirm copy from the plan', async () => {
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    await chromeFor(present).deleteFilter({ orgId: ORG, dashboardId: FILTER_A, write: memoryWrite() })
    expect(present.confirm).toHaveBeenCalledWith(FILTER_CONFIRM)
  })

  it('writes, toasts, and navigates to Today when the selected Filter is deleted', async () => {
    const present = memoryPresent()
    const write = memoryWrite()
    expect(
      await chromeFor(present).deleteFilter({
        orgId: ORG,
        dashboardId: FILTER_A,
        selected: { type: 'dashboard', filterId: FILTER_A },
        inboxTeamId: INBOX,
        write,
      }),
    ).toEqual({ kind: 'done' })
    expect(write).toHaveBeenCalledWith({ dashboardId: FILTER_A })
    expect(present.toast).toHaveBeenCalledWith('Filter deleted successfully')
    expect(present.navigate).toHaveBeenCalledWith(TODAY_LEAVE)
  })

  it('does not navigate when nothing is selected', async () => {
    const present = memoryPresent()
    expect(await chromeFor(present).deleteFilter({ orgId: ORG, dashboardId: FILTER_A, write: memoryWrite() })).toEqual({
      kind: 'done',
    })
    expect(present.navigate).not.toHaveBeenCalled()
  })

  it('alerts the fallback copy when the write throws a non-Error', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor(present).deleteFilter({ orgId: ORG, dashboardId: FILTER_A, write: failingWrite('boom') }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Failed to delete filter')
  })
})
