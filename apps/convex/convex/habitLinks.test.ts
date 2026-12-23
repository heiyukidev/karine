import { describe, expect, it } from 'vitest'
import { filter, find, flatMap, map, omit } from 'lodash'
import type { RecurrenceAttach } from '@karine/types/series'
import { createMultiTableMockCtx, dueTime, shiftDays, timezone } from './tasks.interactions.fixture.test'
import { createHabit, listHabitLedger, markHabitDone, undoHabitCheck } from './lib/habitLedger'
import {
  linkTaskToHabit,
  listChecksForTask,
  listHabitThreadHistory,
  listLinksForHabit,
  listLinksForTask,
  setHabitLinkCounting,
  unlinkHabitLink,
} from './lib/habitLinks'
import {
  createForUserInner,
  markAsCompletedForUserInner,
  uncompleteForUserInner,
  updateForUserInner,
} from './lib/taskWrite'
import type { Id } from './_generated/dataModel'

const ORG = 'org_1' as any

const house = () => {
  const ctx = createMultiTableMockCtx({
    users: [
      { _id: 'user_1', clerkId: 'clerk_user_1' },
      { _id: 'user_2', clerkId: 'clerk_user_2' },
    ],
    orgs: [{ _id: ORG }, { _id: 'org_2' }],
    teams: [
      { _id: 'team_a', memberIds: ['user_1', 'user_2'], ownerIds: [], orgId: ORG },
      { _id: 'team_b', memberIds: ['user_1'], ownerIds: [], orgId: ORG },
      { _id: 'team_other_org', memberIds: ['user_1'], ownerIds: [], orgId: 'org_2' },
    ],
    teamMemberLinks: [],
    tasks: [],
    habits: [],
    habitChecks: [],
    habitLinks: [],
  }) as any
  const owner = ctx._data.users[0]
  const housemate = ctx._data.users[1]
  const createTask = async (opts: { title?: string; recurrence?: any } = {}) =>
    (await createForUserInner(ctx, owner, {
      title: opts.title ?? 'Go to the gym',
      teamId: 'team_a',
      dueTime,
      recurrence: opts.recurrence,
    }))!._id as string
  const createGym = async (orgId = ORG) =>
    await createHabit(ctx, owner, { orgId, title: 'Gym', rrule: 'FREQ=DAILY', target: 1, timezone })
  const complete = async (taskId: string, user = owner, occurrenceDueTime?: number) =>
    await markAsCompletedForUserInner(ctx, user, { taskId, occurrenceDueTime })
  const uncomplete = async (taskId: string, user = owner, occurrenceDueTime?: number) =>
    await uncompleteForUserInner(ctx, user, { taskId, occurrenceDueTime })
  const checksOf = (habitId: string) =>
    map(filter(ctx._data.habitChecks, { habitId }), (row) => omit(row, '_creationTime'))
  const countNow = async (habitId: string) =>
    find(await listHabitLedger(ctx, owner, ORG, Date.now()), (row) => row._id === habitId)?.count
  const task = (taskId: string) => find(ctx._data.tasks, (row) => row._id === taskId)
  const countingLink = async (taskId: string, habitId: Id<'habits'>) => {
    const linkId = await linkTaskToHabit(ctx, owner, { taskId, habitId })
    await setHabitLinkCounting(ctx, owner, { linkId, counting: true })
    return linkId
  }
  return {
    ctx,
    owner,
    housemate,
    createTask,
    createGym,
    complete,
    uncomplete,
    checksOf,
    countNow,
    task,
    countingLink,
  }
}

describe('Complete through a counting Habit link', () => {
  it('writes one check sourced from that Complete, and Uncomplete reverses it', async () => {
    const { createTask, createGym, countingLink, complete, uncomplete, checksOf, countNow, task } = house()
    const taskId = await createTask()
    const gym = await createGym()
    await countingLink(taskId, gym)

    await complete(taskId)

    const completedAt = task(taskId).completedAt
    expect(checksOf(gym)).toEqual([
      {
        _id: expect.any(String),
        habitId: gym,
        at: completedAt,
        source: { kind: 'taskComplete', taskId, completeId: taskId },
      },
    ])
    expect(await countNow(gym)).toBe(1)

    await uncomplete(taskId)

    expect(checksOf(gym)).toHaveLength(1)
    expect(checksOf(gym)[0].reversedAt).toEqual(expect.any(Number))
    expect(await countNow(gym)).toBe(0)
  })

  it('a second Complete of an already completed Task writes no second check', async () => {
    const { createTask, createGym, countingLink, complete, checksOf } = house()
    const taskId = await createTask()
    const gym = await createGym()
    await countingLink(taskId, gym)

    await complete(taskId)
    await complete(taskId)

    expect(checksOf(gym)).toHaveLength(1)
  })
})

describe('A link that does not count', () => {
  it('starts not counting, and its Complete writes nothing', async () => {
    const { ctx, owner, createTask, createGym, complete, checksOf } = house()
    const taskId = await createTask()
    const gym = await createGym()
    await linkTaskToHabit(ctx, owner, { taskId, habitId: gym })

    expect(await listLinksForTask(ctx, owner, taskId)).toEqual([
      expect.objectContaining({ habitId: gym, taskId, counting: false }),
    ])

    await complete(taskId)

    expect(checksOf(gym)).toEqual([])
  })
})

describe('Turning counting on backfills', () => {
  it('counts a Series slot completed before the link counted', async () => {
    const { ctx, owner, createTask, createGym, complete, checksOf, countNow } = house()
    const taskId = await createTask({ recurrence: { rrule: 'FREQ=WEEKLY', timezone, isActive: true } })
    const gym = await createGym()
    const linkId = await linkTaskToHabit(ctx, owner, { taskId, habitId: gym })
    await complete(taskId)

    await setHabitLinkCounting(ctx, owner, { linkId, counting: true })

    expect(map(checksOf(gym), 'source')).toEqual([{ kind: 'taskComplete', taskId, completeId: expect.any(String) }])
    expect(await countNow(gym)).toBe(1)
  })
})

describe('Habit Undo on a check a Complete wrote', () => {
  it('Habit Undo reverses the check and leaves the Task Complete', async () => {
    const { ctx, owner, createTask, createGym, countingLink, complete, checksOf, task } = house()
    const taskId = await createTask()
    const gym = await createGym()
    await countingLink(taskId, gym)
    await complete(taskId)

    await undoHabitCheck(ctx, owner, { habitId: gym }, Date.now())

    expect(checksOf(gym)[0].reversedAt).toEqual(expect.any(Number))
    expect(task(taskId).status).toBe('completed')
  })
})

describe('List member Complete on a shared Task', () => {
  it('writes the owner’s check, and the member sees no link', async () => {
    const { ctx, owner, housemate, createTask, createGym, countingLink, complete, uncomplete, checksOf, countNow } =
      house()
    const taskId = await createTask()
    const gym = await createGym()
    await countingLink(taskId, gym)

    await complete(taskId, housemate)

    expect(checksOf(gym)).toEqual([
      expect.objectContaining({ habitId: gym, source: { kind: 'taskComplete', taskId, completeId: taskId } }),
    ])
    expect(await countNow(gym)).toBe(1)
    expect(await listLinksForTask(ctx, housemate, taskId)).toEqual([])
    expect(await listLinksForTask(ctx, owner, taskId)).toHaveLength(1)

    await uncomplete(taskId, housemate)

    expect(await countNow(gym)).toBe(0)
  })

  it('a member cannot link, change, unlink, or list a Habit’s links', async () => {
    const { ctx, owner, housemate, createTask, createGym } = house()
    const taskId = await createTask()
    const gym = await createGym()
    const linkId = await linkTaskToHabit(ctx, owner, { taskId, habitId: gym })

    await expect(linkTaskToHabit(ctx, housemate, { taskId, habitId: gym })).rejects.toThrow('Access denied')
    await expect(setHabitLinkCounting(ctx, housemate, { linkId, counting: true })).rejects.toThrow('Access denied')
    await expect(unlinkHabitLink(ctx, housemate, { linkId })).rejects.toThrow('Access denied')
    await expect(listLinksForHabit(ctx, housemate, gym)).rejects.toThrow('Access denied')
  })

  it('someone off the List still cannot Complete the Task', async () => {
    const { ctx, createTask } = house()
    ctx._data.users.push({ _id: 'user_3', clerkId: 'clerk_user_3' })
    const taskId = await createTask()

    await expect(markAsCompletedForUserInner(ctx, ctx._data.users[2], { taskId })).rejects.toThrow('Access denied')
  })
})

describe('Linking rules', () => {
  it('keeps one link per pair and lists it from both sides', async () => {
    const { ctx, owner, createTask, createGym } = house()
    const taskId = await createTask()
    const gym = await createGym()
    const linkId = await linkTaskToHabit(ctx, owner, { taskId, habitId: gym })

    await expect(linkTaskToHabit(ctx, owner, { taskId, habitId: gym })).rejects.toThrow('habit_link_duplicate')
    expect(await listLinksForHabit(ctx, owner, gym)).toEqual([
      { _id: linkId, habitId: gym, taskId, counting: false, taskTitle: 'Go to the gym', linkedAt: expect.any(Number) },
    ])
    expect(await listLinksForTask(ctx, owner, taskId)).toEqual([
      {
        _id: linkId,
        habitId: gym,
        taskId,
        counting: false,
        habitTitle: 'Gym',
        habitPhase: 'active',
        linkedAt: expect.any(Number),
      },
    ])
  })

  it('refuses a Google-linked Task and a Habit in another org', async () => {
    const { ctx, owner, createTask, createGym } = house()
    const taskId = await createTask()
    const google = await createTask({ title: 'Synced' })
    await ctx.db.patch(google, { googleEvent: { eventId: 'evt', calendarId: 'cal' } })
    const gym = await createGym()
    const elsewhere = await createGym('org_2')

    await expect(linkTaskToHabit(ctx, owner, { taskId: google, habitId: gym })).rejects.toThrow(
      'habit_link_google_task',
    )
    await expect(linkTaskToHabit(ctx, owner, { taskId, habitId: elsewhere })).rejects.toThrow('habit_link_other_org')
  })

  it('unlink removes the link and keeps the checks', async () => {
    const { ctx, owner, createTask, createGym, countingLink, complete, checksOf } = house()
    const taskId = await createTask()
    const gym = await createGym()
    const linkId = await countingLink(taskId, gym)
    await complete(taskId)

    await unlinkHabitLink(ctx, owner, { linkId })

    expect(await listLinksForTask(ctx, owner, taskId)).toEqual([])
    expect(checksOf(gym)).toHaveLength(1)
  })
})

describe('On a Series the link belongs to the Series identity', () => {
  const daily: RecurrenceAttach = { rrule: 'FREQ=DAILY', timezone, isActive: true }

  const twoCompletedSlots = async () => {
    const session = house()
    const { ctx, owner, createGym, countingLink, complete } = session
    const firstSlot = shiftDays(dueTime, -2)
    const rootId = (await createForUserInner(ctx, owner, {
      title: 'Go to the gym',
      teamId: 'team_a',
      dueTime: firstSlot,
      recurrence: daily,
    }))!._id as string
    const gym = await createGym()
    await countingLink(rootId, gym)

    await complete(rootId, owner, firstSlot)
    const head = find(ctx._data.tasks, (row) => row.status === 'active')
    await complete(head._id, owner, shiftDays(firstSlot, 1))

    const rowAt = (slot: number) =>
      find(
        ctx._data.tasks,
        (row) => row.status === 'completed' && (row.originalOccurrenceDueTime ?? row.dueTime) === slot,
      )
    return { ...session, rootId, gym, head, firstSlot, rowAt }
  }

  const reversedCompleteIds = (checks: any[]) =>
    map(
      filter(checks, (check) => check.reversedAt !== undefined),
      (check) => check.source.completeId,
    )

  it('writes one check per slot Complete on the Series identity, and the link follows the new head', async () => {
    const { ctx, owner, rootId, gym, head, firstSlot, rowAt, checksOf } = await twoCompletedSlots()

    expect(head._id).not.toBe(rootId)
    expect(await listLinksForTask(ctx, owner, head._id)).toEqual([
      expect.objectContaining({ habitId: gym, taskId: rootId, counting: true }),
    ])
    expect(map(checksOf(gym), 'source')).toEqual([
      { kind: 'taskComplete', taskId: rootId, completeId: rowAt(firstSlot)._id },
      { kind: 'taskComplete', taskId: rootId, completeId: rowAt(shiftDays(firstSlot, 1))._id },
    ])
  })

  it('the Habit side lists the live head’s title', async () => {
    const { ctx, owner, gym } = await twoCompletedSlots()
    const head = find(ctx._data.tasks, (row) => row.status === 'active')
    await updateForUserInner(ctx, owner, { taskId: head._id, title: 'Lift weights' })

    expect(map(await listLinksForHabit(ctx, owner, gym), 'taskTitle')).toEqual(['Lift weights'])
  })

  it('Undo of a materialized slot reverses only that slot’s check', async () => {
    const { gym, firstSlot, rowAt, uncomplete, checksOf } = await twoCompletedSlots()
    const second = rowAt(shiftDays(firstSlot, 1))._id

    await uncomplete(second)

    expect(reversedCompleteIds(checksOf(gym))).toEqual([second])
  })

  it('Undo of the peeled slot reverses only that slot’s check', async () => {
    const { gym, firstSlot, rowAt, uncomplete, checksOf } = await twoCompletedSlots()
    const first = rowAt(firstSlot)._id

    await uncomplete(first)

    expect(reversedCompleteIds(checksOf(gym))).toEqual([first])
  })

  it('Uncomplete by slot through the head reverses that slot’s check', async () => {
    const { owner, gym, head, firstSlot, rowAt, uncomplete, checksOf } = await twoCompletedSlots()
    const second = rowAt(shiftDays(firstSlot, 1))._id

    await uncomplete(head._id, owner, shiftDays(firstSlot, 1))

    expect(reversedCompleteIds(checksOf(gym))).toEqual([second])
  })
})

describe('List member Complete is authorized on every row it writes', () => {
  const daily: RecurrenceAttach = { rrule: 'FREQ=DAILY', timezone, isActive: true }

  const sharedSeries = async () => {
    const session = house()
    const { ctx, owner, createGym, countingLink } = session
    const firstSlot = shiftDays(dueTime, -2)
    const rootId = (await createForUserInner(ctx, owner, {
      title: 'Go to the gym',
      teamId: 'team_a',
      dueTime: firstSlot,
      recurrence: daily,
    }))!._id as string
    const gym = await createGym()
    await countingLink(rootId, gym)
    const head = () => find(ctx._data.tasks, (row) => row.status === 'active')
    const moveHeadToPrivateList = async () =>
      await updateForUserInner(ctx, owner, { taskId: head()._id, teamId: 'team_b' })
    return { ...session, rootId, gym, head, firstSlot, moveHeadToPrivateList }
  }

  it('a member Complete through an old row stays out of a Series moved to a private List', async () => {
    const { owner, housemate, rootId, gym, head, firstSlot, complete, checksOf, moveHeadToPrivateList } =
      await sharedSeries()
    await complete(rootId, owner, firstSlot)
    await moveHeadToPrivateList()
    const privateHead = head()

    await expect(complete(rootId, housemate, shiftDays(firstSlot, 1))).rejects.toThrow('Access denied')

    expect(head()).toEqual(privateHead)
    expect(checksOf(gym)).toHaveLength(1)
  })

  it('a member Uncomplete of an old row cannot undo into a Series moved to a private List', async () => {
    const { owner, housemate, rootId, head, firstSlot, complete, uncomplete, moveHeadToPrivateList } =
      await sharedSeries()
    await complete(rootId, owner, firstSlot)
    await moveHeadToPrivateList()
    const privateHead = head()

    await expect(uncomplete(rootId, housemate)).rejects.toThrow('Access denied')

    expect(head()).toEqual(privateHead)
  })

  it('a member Uncomplete by slot cannot reach a row on a private List', async () => {
    const {
      ctx,
      owner,
      housemate,
      rootId,
      gym,
      head,
      firstSlot,
      complete,
      uncomplete,
      checksOf,
      moveHeadToPrivateList,
    } = await sharedSeries()
    await complete(rootId, owner, firstSlot)
    await moveHeadToPrivateList()
    await complete(head()._id, owner, shiftDays(firstSlot, 1))
    const privateRow = find(ctx._data.tasks, (row) => row.status === 'completed' && row.teamId === 'team_b')

    await expect(uncomplete(rootId, housemate, shiftDays(firstSlot, 1))).rejects.toThrow('Access denied')

    expect(find(ctx._data.tasks, (row) => row._id === privateRow._id)).toEqual(privateRow)
    expect(filter(checksOf(gym), (check) => check.reversedAt !== undefined)).toEqual([])
  })

  it('a member Complete on a Series keeps the Series owner on the new head, and a member Uncomplete undoes it', async () => {
    const { owner, housemate, rootId, gym, head, firstSlot, complete, uncomplete, countNow } = await sharedSeries()

    await complete(rootId, housemate, firstSlot)

    expect(head()._id).not.toBe(rootId)
    expect(head().ownerId).toBe(owner._id)
    expect(await countNow(gym)).toBe(1)

    await uncomplete(rootId, housemate)

    expect(head()._id).toBe(rootId)
    expect(head().ownerId).toBe(owner._id)
    expect(await countNow(gym)).toBe(0)
  })

  it('an ex-member can neither Complete nor Uncomplete', async () => {
    const { ctx, owner, housemate, createTask, complete, uncomplete, task } = house()
    const taskId = await createTask()
    await complete(taskId, housemate)
    ctx._data.teams[0].memberIds = ['user_1']

    await expect(uncomplete(taskId, housemate)).rejects.toThrow('Access denied')
    expect(task(taskId).status).toBe('completed')

    await uncomplete(taskId, owner)
    await expect(complete(taskId, housemate)).rejects.toThrow('Access denied')
    expect(task(taskId).status).toBe('active')
  })

  it('a direct-share delegate who is not on the List cannot Complete or Uncomplete', async () => {
    const { ctx, createTask, complete, uncomplete } = house()
    ctx._data.users.push({ _id: 'user_3', clerkId: 'clerk_user_3' })
    const delegate = ctx._data.users[2]
    const taskId = await createTask()
    ctx._data.taskMemberships = [{ _id: 'membership_1', taskId, userId: 'user_3', teamId: null }]

    await expect(complete(taskId, delegate)).rejects.toThrow('Access denied')
    await complete(taskId)
    await expect(uncomplete(taskId, delegate)).rejects.toThrow('Access denied')
  })
})

describe('The Habit link thread', () => {
  it('counting off, Complete, counting on: the backfilled check shows on both sides', async () => {
    const { ctx, owner, createTask, createGym, complete } = house()
    const taskId = await createTask({ title: 'Pack the gym bag' })
    const gym = await createGym()
    const linkId = await linkTaskToHabit(ctx, owner, { taskId, habitId: gym })

    await complete(taskId)
    expect(await listChecksForTask(ctx, owner, taskId)).toEqual([])

    await setHabitLinkCounting(ctx, owner, { linkId, counting: true })

    expect(await listLinksForTask(ctx, owner, taskId)).toEqual([
      expect.objectContaining({ _id: linkId, counting: true, habitTitle: 'Gym', linkedAt: expect.any(Number) }),
    ])
    const taskChecks = await listChecksForTask(ctx, owner, taskId)
    expect(taskChecks).toEqual([{ _id: expect.any(String), habitId: gym, habitTitle: 'Gym', at: expect.any(Number) }])

    const history = flatMap(await listHabitThreadHistory(ctx, owner, gym, Date.now()), 'checks')
    expect(history).toEqual([
      {
        _id: taskChecks[0]?._id,
        at: taskChecks[0]?.at,
        source: { kind: 'taskComplete', taskId, completeId: taskId },
        taskTitle: 'Pack the gym bag',
      },
    ])
    expect(await listLinksForHabit(ctx, owner, gym)).toEqual([
      expect.objectContaining({ _id: linkId, counting: true, taskTitle: 'Pack the gym bag' }),
    ])
  })

  it('the Task side holds only its own Complete checks; the Habit side holds Done too, and both keep a reversal', async () => {
    const { ctx, owner, createTask, createGym, countingLink, complete, uncomplete } = house()
    const bag = await createTask({ title: 'Pack the gym bag' })
    const shoes = await createTask({ title: 'Clean the shoes' })
    const gym = await createGym()
    await countingLink(bag, gym)
    await countingLink(shoes, gym)
    await markHabitDone(ctx, owner, gym, Date.now())

    await complete(bag)
    await uncomplete(bag)
    await complete(shoes)

    expect(await listChecksForTask(ctx, owner, bag)).toEqual([
      expect.objectContaining({ habitId: gym, reversedAt: expect.any(Number) }),
    ])
    const history = flatMap(await listHabitThreadHistory(ctx, owner, gym, Date.now()), 'checks')
    expect(history).toHaveLength(3)
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: { kind: 'done' } }),
        expect.objectContaining({ taskTitle: 'Pack the gym bag', reversedAt: expect.any(Number) }),
        expect.objectContaining({ taskTitle: 'Clean the shoes' }),
      ]),
    )
  })

  it('after unlink the Task and the Habit still show the check and name its source', async () => {
    const { ctx, owner, createTask, createGym, countingLink, complete } = house()
    const taskId = await createTask({ title: 'Pack the gym bag' })
    const gym = await createGym()
    const linkId = await countingLink(taskId, gym)
    await complete(taskId)

    await unlinkHabitLink(ctx, owner, { linkId })

    expect(await listChecksForTask(ctx, owner, taskId)).toHaveLength(1)
    expect(flatMap(await listHabitThreadHistory(ctx, owner, gym, Date.now()), 'checks')).toEqual([
      expect.objectContaining({ taskTitle: 'Pack the gym bag' }),
    ])
  })

  it('a List member who completes the shared Task sees no link and no check on it', async () => {
    const { ctx, owner, housemate, createTask, createGym, countingLink, complete } = house()
    const taskId = await createTask({ title: 'Pack the gym bag' })
    const gym = await createGym()
    await countingLink(taskId, gym)

    await complete(taskId, housemate)

    expect(await listLinksForTask(ctx, housemate, taskId)).toEqual([])
    expect(await listChecksForTask(ctx, housemate, taskId)).toEqual([])
    expect(await listChecksForTask(ctx, owner, taskId)).toHaveLength(1)
  })

  it('a Task owner sees no check that the Task wrote on someone else’s Habit', async () => {
    const { ctx, owner, housemate, createTask } = house()
    const taskId = await createTask()
    const theirs = await createHabit(ctx, housemate, {
      orgId: ORG,
      title: 'Run',
      rrule: 'FREQ=DAILY',
      target: 1,
      timezone,
    })
    await ctx.db.insert('habitChecks', {
      habitId: theirs,
      at: Date.now(),
      source: { kind: 'taskComplete', taskId, completeId: taskId },
    })

    expect(await listChecksForTask(ctx, owner, taskId)).toEqual([])
  })
})
