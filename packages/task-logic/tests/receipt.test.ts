import { describe, expect, it } from 'vitest'
import {
  planReceiptUndo,
  receiptSummary,
  receiptTaskRows,
  receiptUndoneLine,
  type ReceiptEffect,
  type ReceiptNow,
} from '../receipt'

const renamed: ReceiptEffect = {
  kind: 'updated',
  taskId: 't1',
  title: 'Call dad',
  before: { title: 'Call mom' },
  after: { title: 'Call dad' },
}

describe('Receipt summary', () => {
  it('names one created Task and one rename', () => {
    expect(receiptSummary([{ kind: 'created', taskId: 't2', title: 'Call mom' }, renamed])).toBe(
      "Created 'Call mom' · Renamed 'Call mom' to 'Call dad'",
    )
  })

  it('counts a Task once by its net change', () => {
    const renameTwice: ReceiptEffect[] = [
      { kind: 'updated', taskId: 't1', title: 'Y', before: { title: 'X' }, after: { title: 'Y' } },
      { kind: 'updated', taskId: 't1', title: 'Z', before: { title: 'Y' }, after: { title: 'Z' } },
    ]
    expect(receiptSummary(renameTwice)).toBe("Renamed 'X' to 'Z'")
    expect(
      receiptSummary([
        ...renameTwice,
        { kind: 'completed', taskId: 't1', title: 'Z' },
        { kind: 'uncompleted', taskId: 't1', title: 'Z' },
        { kind: 'completed', taskId: 't1', title: 'Z' },
      ]),
    ).toBe("Renamed 'X' to 'Z' · Completed 'Z' · Reopened 'Z'")
    // A rename that ends where it began changed nothing.
    expect(
      receiptSummary([
        renameTwice[0],
        { kind: 'updated', taskId: 't1', title: 'X', before: { title: 'Y' }, after: { title: 'X' } },
        { kind: 'created', taskId: 't2', title: 'Call mom' },
      ]),
    ).toBe("Created 'Call mom'")
  })

  it('counts Tasks moved to the same List', () => {
    const moves: ReceiptEffect[] = ['a', 'b', 'c'].map((taskId) => ({
      kind: 'updated',
      taskId,
      title: taskId,
      before: { teamId: 'inbox' },
      after: { teamId: 'work' },
      teamName: 'Work',
    }))
    expect(receiptSummary([{ kind: 'created', taskId: 'x', title: 'Call mom' }, ...moves])).toBe(
      "Created 'Call mom' · Moved 3 Tasks to Work",
    )
  })

  it('reads several field changes as Changed, and keeps writes it cannot undo', () => {
    expect(
      receiptSummary([
        {
          kind: 'updated',
          taskId: 't',
          title: 'Gym',
          before: { dueTime: null, priority: 'low' },
          after: { dueTime: 5, priority: 'high' },
        },
        { kind: 'other', summary: "Created the Habit 'Gym'" },
        { kind: 'completed', taskId: 'u', title: 'Pay rent' },
        { kind: 'completed', taskId: 'v', title: 'Water plants' },
      ]),
    ).toBe("Changed 'Gym' · Created the Habit 'Gym' · Completed 2 Tasks")
  })
})

describe('Receipt summary of other writes', () => {
  it('names tags, Lists, repeats and My Done', () => {
    expect(
      receiptSummary([
        { kind: 'tagCreated', tagId: 'a', name: 'Urgent' },
        { kind: 'listRenamed', teamId: 'w', name: 'Job', before: 'Work' },
        { kind: 'seriesPaused', taskId: 'g', title: 'Gym' },
        { kind: 'myDoneToggled', taskId: 'r', title: 'Rent', done: true },
        { kind: 'listCreated', teamId: 'x', name: 'Trip' },
        { kind: 'listCreated', teamId: 'y', name: 'Home' },
      ]),
    ).toBe(
      "Created the tag 'Urgent' · Renamed the List 'Work' to 'Job' · Paused 'Gym' · Marked done 'Rent' · Created 2 Lists",
    )
  })
})

describe('Receipt Task rows', () => {
  it('shows each touched Task once, at most three, and counts the rest', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'created', taskId: 'a', title: 'A' },
      { kind: 'updated', taskId: 'a', title: 'A2', before: { title: 'A' }, after: { title: 'A2' } },
      { kind: 'created', taskId: 'b', title: 'B' },
      { kind: 'created', taskId: 'c', title: 'C' },
      { kind: 'created', taskId: 'd', title: 'D' },
      { kind: 'other', summary: 'x' },
    ]
    expect(receiptTaskRows(effects)).toEqual({
      rows: [
        { taskId: 'a', title: 'A2' },
        { taskId: 'b', title: 'B' },
        { taskId: 'c', title: 'C' },
      ],
      moreCount: 1,
    })
  })
})

const tasks = (now: Record<string, ReceiptNow['tasks'][string]>): ReceiptNow => ({ tasks: now })

describe('Receipt Undo plan', () => {
  it('reverts only the fields the turn changed', () => {
    const effect: ReceiptEffect = {
      kind: 'updated',
      taskId: 't1',
      title: 'Call dad',
      before: { title: 'Call mom', dueTime: null },
      after: { title: 'Call dad', dueTime: 100 },
    }
    expect(
      planReceiptUndo([effect], tasks({ t1: { status: 'active', fields: { title: 'Call dad', dueTime: 100 } } })),
    ).toEqual({
      steps: [{ action: 'update', taskId: 't1', fields: { title: 'Call mom', dueTime: null }, name: 'Call dad' }],
      kept: [],
    })
  })

  it('leaves a field changed again since the turn', () => {
    const effect: ReceiptEffect = {
      kind: 'updated',
      taskId: 't1',
      title: 'Call dad',
      before: { title: 'Call mom', priority: 'low' },
      after: { title: 'Call dad', priority: 'high' },
    }
    expect(
      planReceiptUndo([effect], tasks({ t1: { status: 'active', fields: { title: 'Call Dad!', priority: 'high' } } }))
        .steps,
    ).toEqual([{ action: 'update', taskId: 't1', fields: { priority: 'low' }, name: 'Call dad' }])
  })

  it('puts a field edited twice in one turn back to its value before the turn', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'updated', taskId: 't', title: 'B', before: { title: 'A' }, after: { title: 'B' } },
      { kind: 'updated', taskId: 't', title: 'C', before: { title: 'B' }, after: { title: 'C' } },
    ]
    expect(planReceiptUndo(effects, tasks({ t: { status: 'active', fields: { title: 'C' } } })).steps).toEqual([
      { action: 'update', taskId: 't', fields: { title: 'A' }, name: 'C' },
    ])
  })

  it('deletes what the turn created, even archived since, and names a Task deleted since as kept', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'created', taskId: 'new', title: 'Call mom' },
      {
        kind: 'updated',
        taskId: 'new',
        title: 'Call dad',
        before: { title: 'Call mom' },
        after: { title: 'Call dad' },
      },
      { kind: 'completed', taskId: 'gone', title: 'Gone' },
      { kind: 'created', taskId: 'binned', title: 'Binned' },
    ]
    expect(
      planReceiptUndo(
        effects,
        tasks({ new: { status: 'archived', fields: { title: 'Call dad' } }, gone: null, binned: null }),
      ),
    ).toEqual({ steps: [{ action: 'delete', taskId: 'new', name: 'Call dad' }], kept: ['Gone'] })
  })

  it('reverts a Task archived since the turn', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'updated', taskId: 'a', title: 'X', before: { title: 'W' }, after: { title: 'X' } },
    ]
    expect(planReceiptUndo(effects, tasks({ a: { status: 'archived', fields: { title: 'X' } } }))).toEqual({
      steps: [{ action: 'update', taskId: 'a', fields: { title: 'W' }, name: 'X' }],
      kept: [],
    })
  })

  it('puts a status back only while the Task still holds what the turn left', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'completed', taskId: 'a', title: 'A' },
      { kind: 'uncompleted', taskId: 'b', title: 'B' },
      { kind: 'unarchived', taskId: 'c', title: 'C' },
      { kind: 'completed', taskId: 'd', title: 'D' },
    ]
    expect(
      planReceiptUndo(
        effects,
        tasks({
          // Reopened by the User since: stays open.
          a: { status: 'active', fields: {} },
          // Completed by the User since: stays completed.
          b: { status: 'completed', fields: {} },
          // Archived by the User since: stays archived.
          c: { status: 'archived', fields: {} },
          d: { status: 'completed', fields: {} },
        }),
      ).steps,
    ).toEqual([{ action: 'uncomplete', taskId: 'd', name: 'D' }])
  })

  it('nets a status the turn changed and changed back to nothing', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'completed', taskId: 'a', title: 'A' },
      { kind: 'uncompleted', taskId: 'a', title: 'A' },
    ]
    expect(planReceiptUndo(effects, tasks({ a: { status: 'active', fields: {} } })).steps).toEqual([])
  })

  it('runs the writes last first, and unarchives only what is still archived', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'completed', taskId: 'a', title: 'A' },
      { kind: 'archived', taskId: 'b', title: 'B' },
      { kind: 'archived', taskId: 'c', title: 'C' },
    ]
    expect(
      planReceiptUndo(
        effects,
        tasks({
          a: { status: 'completed', fields: {} },
          b: { status: 'archived', fields: {} },
          c: { status: 'active', fields: {} },
        }),
      ).steps,
    ).toEqual([
      { action: 'unarchive', taskId: 'b', name: 'B' },
      { action: 'uncomplete', taskId: 'a', name: 'A' },
    ])
  })

  it('puts back repeats, My Done, tags and Lists', () => {
    const effects: ReceiptEffect[] = [
      { kind: 'seriesPaused', taskId: 'gym', title: 'Gym' },
      { kind: 'myDoneToggled', taskId: 'rent', title: 'Rent', done: true },
      { kind: 'tagCreated', tagId: 'urgent', name: 'Urgent' },
      { kind: 'tagChanged', tagId: 'home', name: 'House', before: { title: 'Home' }, after: { title: 'House' } },
      { kind: 'listCreated', teamId: 'trip', name: 'Trip' },
      { kind: 'listCreated', teamId: 'used', name: 'Used' },
      { kind: 'listRenamed', teamId: 'work', name: 'Job', before: 'Work' },
      { kind: 'listArchived', teamId: 'old', name: 'Old' },
    ]
    expect(
      planReceiptUndo(effects, {
        tasks: { gym: { status: 'active', fields: {} }, rent: { status: 'active', fields: {} } },
        tags: { urgent: { title: 'Urgent' }, home: { title: 'House' } },
        lists: {
          trip: { name: 'Trip', archived: false, empty: true },
          used: { name: 'Used', archived: false, empty: false },
          work: { name: 'Job', archived: false, empty: false },
          old: { name: 'Old', archived: true, empty: false },
        },
      }),
    ).toEqual({
      steps: [
        { action: 'unarchiveList', teamId: 'old', name: 'Old' },
        { action: 'renameList', teamId: 'work', title: 'Work', name: 'Job' },
        { action: 'deleteList', teamId: 'trip', name: 'Trip' },
        { action: 'updateTag', tagId: 'home', fields: { title: 'Home' }, name: 'House' },
        { action: 'deleteTag', tagId: 'urgent', name: 'Urgent' },
        { action: 'setMyDone', taskId: 'rent', done: false, name: 'Rent' },
        { action: 'resumeSeries', taskId: 'gym', name: 'Gym' },
      ],
      // A List the turn made that holds Tasks since stays.
      kept: ['Used'],
    })
  })
})

describe('Receipt undone line', () => {
  it('says what Undo kept', () => {
    expect(receiptUndoneLine([])).toBe('Undone')
    expect(receiptUndoneLine(['Gym'])).toBe("Undone, except 'Gym'")
    expect(receiptUndoneLine(['A', 'B', 'C'])).toBe('Undone, except 3 things')
  })
})
