import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'

import { createListArchiveChrome, listArchiveConfirm, type ListArchivePresent } from '../manage-save-chrome'

const memoryPresent = (overrides: Partial<ListArchivePresent> = {}): ListArchivePresent =>
  assign({ alert: vi.fn(), confirm: vi.fn(async () => true), toast: vi.fn() }, overrides)

const okWrite = () => vi.fn(async () => undefined)

describe('createListArchiveChrome archiveList', () => {
  it('confirms with the List name, writes the trimmed id, and toasts', async () => {
    const present = memoryPresent()
    const write = okWrite()
    const result = await createListArchiveChrome({ present }).archiveList({ teamId: ' team_a ', name: 'Home', write })
    expect(present.confirm).toHaveBeenCalledWith(listArchiveConfirm('Home'))
    expect(write).toHaveBeenCalledWith({ teamId: 'team_a' })
    expect(present.toast).toHaveBeenCalledWith('List archived')
    expect(result).toEqual({ kind: 'done' })
  })

  it('skips without writing when the confirm is cancelled', async () => {
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    const write = okWrite()
    expect(await createListArchiveChrome({ present }).archiveList({ teamId: 'team_a', name: 'Home', write })).toEqual({
      kind: 'skip',
    })
    expect(write).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('skips without confirming when the id is blank', async () => {
    const present = memoryPresent()
    await createListArchiveChrome({ present }).archiveList({ teamId: '  ', name: 'Home', write: okWrite() })
    expect(present.confirm).not.toHaveBeenCalled()
  })

  it('alerts the refusal and skips when the write throws', async () => {
    const present = memoryPresent()
    const write = vi.fn(async () => {
      throw new Error('Cannot archive the default team')
    })
    expect(await createListArchiveChrome({ present }).archiveList({ teamId: 'team_a', name: 'Inbox', write })).toEqual({
      kind: 'skip',
    })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Cannot archive the default team')
    expect(present.toast).not.toHaveBeenCalled()
  })
})

describe('createListArchiveChrome restoreList', () => {
  it('writes without a confirm and toasts', async () => {
    const present = memoryPresent()
    const write = okWrite()
    expect(await createListArchiveChrome({ present }).restoreList({ teamId: 'team_a', write })).toEqual({
      kind: 'done',
    })
    expect(present.confirm).not.toHaveBeenCalled()
    expect(present.toast).toHaveBeenCalledWith('List restored')
  })

  it('alerts the fallback copy when the write throws a non-Error', async () => {
    const present = memoryPresent()
    const write = vi.fn(async () => Promise.reject('nope'))
    await createListArchiveChrome({ present }).restoreList({ teamId: 'team_a', write })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Failed to restore list')
  })
})
