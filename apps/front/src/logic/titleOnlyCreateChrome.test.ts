import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import { createTitleOnlyTaskChrome, type TitleOnlyCreatePresent } from './titleOnlyCreateChrome'

const TEAM = 'team_inbox'
const TZ = 'Europe/Paris'
const NOW = Date.UTC(2026, 7, 31, 10, 0, 0)

const parseOptions = { now: NOW, timezone: TZ }

const memoryPresent = (overrides: Partial<TitleOnlyCreatePresent> = {}): TitleOnlyCreatePresent =>
  assign(
    {
      alert: vi.fn(),
      toast: vi.fn(),
    },
    overrides,
  )

const memoryCreate = () => vi.fn(async () => undefined)

const failingCreate = (err: unknown) =>
  vi.fn(async () => {
    throw err
  })

type ChromeCreate = Parameters<typeof createTitleOnlyTaskChrome>[0]['create']

const chromeFor = ({
  create = memoryCreate(),
  present = memoryPresent(),
}: {
  create?: ChromeCreate
  present?: TitleOnlyCreatePresent
} = {}) => createTitleOnlyTaskChrome({ create, present })

describe('createTitleOnlyTaskChrome submit', () => {
  it('skips the write and alerts that the name is required when the title is blank', async () => {
    const create = memoryCreate()
    const present = memoryPresent()
    expect(await chromeFor({ create, present }).submit({ title: '   ', teamId: TEAM, parseOptions })).toEqual({
      kind: 'skip',
    })
    expect(create).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
    expect(present.alert).toHaveBeenCalledWith('Name is required', '')
  })

  it('skips without creating when teamId is blank (create policy requires a team)', async () => {
    const create = memoryCreate()
    const present = memoryPresent()
    expect(await chromeFor({ create, present }).submit({ title: 'Buy milk', teamId: '', parseOptions })).toEqual({
      kind: 'skip',
    })
    expect(create).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('creates with the raw title, team, and timezone, then toasts the success copy', async () => {
    const create = memoryCreate()
    const present = memoryPresent()
    expect(await chromeFor({ create, present }).submit({ title: 'Buy milk', teamId: TEAM, parseOptions })).toEqual({
      kind: 'done',
    })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Buy milk', teamId: TEAM, timezone: TZ }))
    expect(present.toast).toHaveBeenCalledWith('Task created successfully')
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('passes view defaults (tag, due) into the create payload like list quick-add does', async () => {
    const create = memoryCreate()
    const dueTime = NOW
    expect(
      await chromeFor({ create }).submit({
        title: 'Buy milk',
        teamId: TEAM,
        parseOptions,
        viewDefaults: { tagIds: ['tag_1'], dueTime },
      }),
    ).toEqual({ kind: 'done' })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ tagIds: ['tag_1'], dueTime }))
  })

  it('toasts after the create resolves, not before', async () => {
    const order: string[] = []
    const create = vi.fn(async () => {
      order.push('create')
    })
    const present = memoryPresent({
      toast: vi.fn(() => {
        order.push('toast')
      }),
    })
    await chromeFor({ create, present }).submit({ title: 'Buy milk', teamId: TEAM, parseOptions })
    expect(order).toEqual(['create', 'toast'])
  })

  it('alerts the error message and skips when the create throws an Error', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor({ create: failingCreate(new Error('Access denied')), present }).submit({
        title: 'Buy milk',
        teamId: TEAM,
        parseOptions,
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Access denied')
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('alerts the fallback copy when the create throws a non-Error', async () => {
    const present = memoryPresent()
    expect(
      await chromeFor({ create: failingCreate('boom'), present }).submit({
        title: 'Buy milk',
        teamId: TEAM,
        parseOptions,
      }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Failed to create task')
  })
})
