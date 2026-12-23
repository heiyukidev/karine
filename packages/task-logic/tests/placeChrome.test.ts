import { assign, map } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import * as placeChromeExports from '../place-chrome'
import { createPlaceChrome, resolvePlaceChromeView, type PlaceChromePorts, type PlacePresent } from '../place-chrome'

const memoryPorts = (overrides: Partial<PlaceChromePorts> = {}): PlaceChromePorts =>
  assign(
    {
      placeMembership: vi.fn(async () => undefined),
    },
    overrides,
  )

const memoryPresent = (overrides: Partial<PlacePresent> = {}): PlacePresent =>
  assign(
    {
      alert: vi.fn(),
      toast: vi.fn(),
      dismiss: vi.fn(),
    },
    overrides,
  )

describe('Place chrome public interface', () => {
  it('re-exports createPlaceChrome and resolvePlaceChromeView from the kebab entry', () => {
    expect(placeChromeExports.createPlaceChrome).toBe(createPlaceChrome)
    expect(placeChromeExports.resolvePlaceChromeView).toBe(resolvePlaceChromeView)
  })
})

describe('createPlaceChrome place', () => {
  it('skips and does not write when teamId is empty', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createPlaceChrome({ taskId: 'task_1', ports, present })

    expect(await chrome.place('   ')).toEqual({ kind: 'skip' })
    expect(ports.placeMembership).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
    expect(present.dismiss).not.toHaveBeenCalled()
  })

  it('skips and does not write when the bound taskId is empty', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createPlaceChrome({ taskId: '  ', ports, present })

    expect(await chrome.place('team_inbox')).toEqual({ kind: 'skip' })
    expect(ports.placeMembership).not.toHaveBeenCalled()
    expect(present.dismiss).not.toHaveBeenCalled()
  })

  it('toasts and dismisses after placing the bound task on a list', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createPlaceChrome({ taskId: 'task_1', ports, present })

    expect(await chrome.place('team_house')).toEqual({ kind: 'done' })
    expect(ports.placeMembership).toHaveBeenCalledWith({ taskId: 'task_1', teamId: 'team_house' })
    expect(present.toast).toHaveBeenCalledWith('Task placed on list')
    expect(present.dismiss).toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts the ConvexError sentence instead of the Convex wrapper', async () => {
    const present = memoryPresent()
    const told = new Error('[CONVEX M(taskSharing:placeMembership)] Uncaught ConvexError: x\n  Called by client')
    Object.assign(told, { data: "You can't place this task on that list." })
    await createPlaceChrome({
      taskId: 'task_1',
      ports: memoryPorts({
        placeMembership: vi.fn(async () => {
          throw told
        }),
      }),
      present,
    }).place('team_house')
    expect(present.alert).toHaveBeenCalledWith('Place failed', "You can't place this task on that list.")
  })

  it('alerts place failure with the write message or fallback', async () => {
    const present = memoryPresent()
    expect(
      await createPlaceChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          placeMembership: vi.fn(async () => {
            throw new Error('not in inbox')
          }),
        }),
        present,
      }).place('team_house'),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Place failed', 'not in inbox')
    expect(present.toast).not.toHaveBeenCalled()
    expect(present.dismiss).not.toHaveBeenCalled()

    const fallbackPresent = memoryPresent()
    expect(
      await createPlaceChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          placeMembership: vi.fn(async () => {
            throw 'x'
          }),
        }),
        present: fallbackPresent,
      }).place('team_house'),
    ).toEqual({ kind: 'skip' })
    expect(fallbackPresent.alert).toHaveBeenCalledWith('Place failed', 'Unable to place task.')
    expect(fallbackPresent.dismiss).not.toHaveBeenCalled()
  })
})

describe('resolvePlaceChromeView', () => {
  it('groups lists by org and keeps id plus name', () => {
    const { orgGroups } = resolvePlaceChromeView({
      teams: [
        { _id: 'team_a', name: 'Ada', orgId: 'org_1' },
        { _id: 'team_b', name: 'Bee', orgId: 'org_2' },
        { _id: 'team_c', name: 'Cee', orgId: 'org_1' },
      ],
    })

    expect(map(orgGroups, (group) => [group.orgId, map(group.teams, 'name')])).toEqual([
      ['org_1', ['Ada', 'Cee']],
      ['org_2', ['Bee']],
    ])
  })
})
