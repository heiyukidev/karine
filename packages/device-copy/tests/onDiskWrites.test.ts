/**
 * Pending writes as phones hold them on disk. A phone keeps its outbox across app updates, and an
 * update can roll back, so each build must write the rows the last one wrote and read every row an
 * older one left. `fixtures/onDiskWrites.json` holds the rows captured from the build before the
 * kind table (KAR-106), with what each row painted, sent and said when refused.
 *
 * `CAPTURE_ON_DISK=1 pnpm test onDiskWrites` rewrites the fixture from the running build.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { filter, find, forEach, map, sortBy } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }
const fixturePath = join(__dirname, 'fixtures', 'onDiskWrites.json')
const capturing = process.env.CAPTURE_ON_DISK === '1'

const dueTime = 1_600_000_000_000
const habitDue = 1_699_952_400_000
const nextSlot = 1_700_038_800_000

const taskRow = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  _id: id,
  id,
  title,
  teamId: 'team_inbox',
  ownerId: 'user_a',
  status: 'active',
  priority: 'Neutral',
  createdAt: 1_600_000_000_000,
  ...extra,
})

/** The org a phone loaded before going offline. Every scenario starts here. */
const seed = (t: TestDeviceCopy) => {
  t.server.seedList({ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false })
  t.server.seedList({ _id: 'team_home', orgId: 'org_1', name: 'Home', isDeletable: true })
  t.server.seedTag({ _id: 'tag_1', title: 'errands', teamId: 'team_inbox', color: 'red', status: 'active' })
  t.server.seedTask(taskRow('task_1', 'Buy milk', { dueTime }))
  t.server.seedTask(taskRow('done_1', 'Paid rent', { status: 'completed', completedAt: dueTime }))
  t.server.seedTask(taskRow('archived_1', 'Old idea', { status: 'archived' }))
  t.server.seedTask(
    taskRow('habit_1', 'Stretch', {
      taskType: 'habit',
      dueTime: habitDue,
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    }),
  )
  t.copy.scope(who).hydrate({
    lane: inbox,
    loadedAt: t.clock.now(),
    tasks: t.server.tasks(),
    lists: t.server.lists(),
    tags: t.server.tags(),
  })
  t.clock.advance(1_000)
}

type OutboxRow = {
  id: string
  user_id: string
  org_id: string
  target_kind: string
  target_id: string
  action: string
  payload: string
  created_at: number
  status: string
  payload_version: number
}

const outbox = (t: TestDeviceCopy): OutboxRow[] =>
  t.sql.getAllSync<OutboxRow>('SELECT * FROM pending_writes ORDER BY created_at ASC, id ASC', [])

const insert = (t: TestDeviceCopy, rows: readonly OutboxRow[], status?: 'pending' | 'refused') => {
  forEach(rows, (row) => {
    t.sql.runSync(
      `INSERT INTO pending_writes
        (id, user_id, org_id, target_kind, target_id, action, payload, created_at, status, payload_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.user_id,
        row.org_id,
        row.target_kind,
        row.target_id,
        row.action,
        row.payload,
        row.created_at,
        status ?? row.status,
        row.payload_version,
      ],
    )
  })
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null))

/** What a screen reads: the lane, the opened Tasks, and the catalog. */
const painted = (t: TestDeviceCopy, taskIds: readonly string[]) => {
  const scoped = t.copy.scope(who)
  return plain({
    lane: sortBy(scoped.watch({ type: 'tasks', lane: inbox }).get().tasks, 'id'),
    opened: map(taskIds, (taskId) => ({ taskId, row: scoped.watch({ type: 'task', taskId }).get() })),
    lists: scoped.watch({ type: 'lists' }).get(),
    tags: scoped.watch({ type: 'tags' }).get(),
  })
}

const drained = async (t: TestDeviceCopy) => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
  return plain({ sends: t.server.calls, left: map(outbox(t), (row) => ({ id: row.id, status: row.status })) })
}

/** Intents a User makes offline, from the seeded org. The rows they leave are today's write format. */
const scenarios: Array<{ name: string; intents: WriteIntent[]; opened?: string[] }> = [
  { name: 'createTask', intents: [{ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } }] },
  {
    name: 'createTask with every field',
    intents: [
      {
        type: 'createTask',
        create: {
          title: 'Plan trip',
          teamId: 'team_inbox',
          description: 'Book the train',
          tagIds: ['tag_1'],
          priority: 'High',
          dueTime,
          recurrence: { rrule: 'FREQ=WEEKLY', timezone: 'UTC', isActive: true },
        } as never,
      },
    ],
  },
  {
    name: 'createTask on the Inbox fallback',
    intents: [{ type: 'createTask', create: { title: 'Somewhere' } as never }],
  },
  {
    name: 'editTask twice on one Task',
    intents: [
      { type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } },
      { type: 'editTask', taskId: 'task_1', patch: { description: 'Two litres', dueTime: null } },
    ],
    opened: ['task_1'],
  },
  {
    name: 'editTask of a Series, then a field',
    intents: [
      {
        type: 'editTask',
        taskId: 'habit_1',
        scope: 'following',
        patch: { recurrence: { rrule: 'FREQ=WEEKLY', timezone: 'UTC', isActive: true } },
      },
      { type: 'editTask', taskId: 'habit_1', patch: { title: 'Stretch longer' } },
    ],
    opened: ['habit_1'],
  },
  {
    name: 'editTask of one occurrence',
    intents: [
      {
        type: 'editTask',
        taskId: 'habit_1',
        scope: 'thisOccurrence',
        patch: { tagIds: ['tag_1'], priority: 'High', teamId: 'team_inbox' },
      },
    ],
    opened: ['habit_1'],
  },
  {
    name: 'editTask of a Virtual occurrence',
    intents: [
      {
        type: 'editTask',
        taskId: `habit_1::${nextSlot}`,
        scope: 'thisOccurrence',
        patch: { title: 'Stretch twice' },
      },
    ],
    opened: [`habit_1::${nextSlot}`],
  },
  {
    name: 'writes on a Task the copy does not hold',
    intents: [
      { type: 'completeTask', taskId: 'elsewhere_1' },
      { type: 'editTask', taskId: 'elsewhere_2', patch: { title: 'Somewhere else' } },
      { type: 'pauseHabit', taskId: 'elsewhere_3' },
    ],
    opened: ['elsewhere_1', 'elsewhere_2', 'elsewhere_3'],
  },
  {
    name: 'named status writes',
    intents: [
      { type: 'completeTask', taskId: 'task_1' },
      { type: 'uncompleteTask', taskId: 'done_1' },
      { type: 'unarchiveTask', taskId: 'archived_1' },
    ],
    opened: ['task_1', 'done_1', 'archived_1'],
  },
  {
    name: 'archiveTask with every next',
    intents: [{ type: 'archiveTask', taskId: 'task_1', archiveAllNext: true }],
    opened: ['task_1'],
  },
  {
    name: 'completeTask twice',
    intents: [
      { type: 'completeTask', taskId: 'task_1' },
      { type: 'completeTask', taskId: 'task_1' },
    ],
    opened: ['task_1'],
  },
  {
    name: 'slot writes on a Series',
    intents: [
      { type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: nextSlot },
      { type: 'archiveTask', taskId: 'habit_1', occurrenceDueTime: nextSlot + 86_400_000 },
      { type: 'uncompleteTask', taskId: 'habit_1', occurrenceDueTime: nextSlot },
    ],
    opened: ['habit_1'],
  },
  {
    name: 'deleteTask',
    intents: [
      { type: 'deleteTask', taskId: 'task_1' },
      { type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: nextSlot, deleteAllNext: true },
    ],
  },
  {
    name: 'habit pause and re-enable',
    intents: [
      { type: 'pauseHabit', taskId: 'habit_1' },
      { type: 'pauseHabit', taskId: 'habit_1' },
      { type: 'reenableHabit', taskId: 'habit_1' },
    ],
    opened: ['habit_1'],
  },
  {
    name: 'Review decisions',
    intents: [
      { type: 'catchUp', taskId: 'task_1', decision: 'done', timezone: 'UTC' },
      { type: 'catchUp', taskId: 'done_1', decision: 'do', timezone: 'UTC', startOfTodayMs: 1_699_920_000_000 },
    ],
    opened: ['task_1', 'done_1'],
  },
  {
    name: 'Review date moves',
    intents: [
      { type: 'catchUp', taskId: 'task_1', decision: 'tomorrow', kind: 'closeOut', timezone: 'UTC' },
      {
        type: 'catchUp',
        taskId: 'task_1',
        decision: 'pickDate',
        kind: 'closeOut',
        date: '2023-12-01',
        timezone: 'UTC',
      },
      { type: 'catchUp', taskId: 'task_1', decision: 'keep', kind: 'closeOut', timezone: 'UTC' },
    ],
    opened: ['task_1'],
  },
  {
    name: 'Lists',
    intents: [
      { type: 'createList', name: 'Garden', pictureUrl: 'https://img.test/garden' },
      { type: 'editList', listId: 'team_home', patch: { name: 'House' } },
      { type: 'editList', listId: 'team_home', patch: { kind: 'collection' } },
      { type: 'deleteList', listId: 'team_inbox' },
    ],
  },
  {
    name: 'Tags',
    intents: [
      { type: 'createTag', teamId: 'team_inbox', title: 'garden', color: 'green' },
      { type: 'createTag', teamId: 'team_inbox', title: 'house' },
      { type: 'editTag', tagId: 'tag_1', patch: { title: 'shopping', color: 'blue', status: 'archived' } },
    ],
  },
  { name: 'deleteTag', intents: [{ type: 'deleteTag', tagId: 'tag_1' }] },
  {
    name: 'writes aimed at a Create id',
    intents: [
      { type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } },
      { type: 'editTask', taskId: 'create_1', patch: { title: 'Call mum at six' } },
      { type: 'completeTask', taskId: 'create_1' },
    ],
    opened: ['create_1'],
  },
  {
    name: 'a Task on a List and Tag not yet sent',
    intents: [
      { type: 'createList', name: 'Garden' },
      { type: 'createTag', teamId: 'create_1', title: 'seeds' },
      { type: 'createTask', create: { title: 'Sow', teamId: 'create_1', tagIds: ['create_2'] } as never },
    ],
  },
]

/** Rows that only older builds wrote, which phones may still hold. */
const legacyRow = (
  row: Partial<OutboxRow> & Pick<OutboxRow, 'id' | 'target_id' | 'action' | 'payload'>,
): OutboxRow => ({
  user_id: who.userId,
  org_id: who.orgId,
  target_kind: 'task',
  created_at: 1_700_000_000_500,
  status: 'pending',
  payload_version: 0,
  ...row,
})

const legacy: Array<{ name: string; rows: OutboxRow[] }> = [
  {
    name: 'a Review decision from before Review, with no kind',
    rows: [
      legacyRow({
        id: 'pending:catchUp:task_1:1',
        target_id: 'task_1',
        action: 'catchUp',
        payload: JSON.stringify({
          orgId: 'org_1',
          decision: 'done',
          taskId: 'task_1',
          timezone: 'UTC',
          prior: { status: 'active', completedAt: null, dueTime },
        }),
      }),
    ],
  },
  {
    name: 'a Start the day decision with no org and no prior',
    rows: [
      legacyRow({
        id: 'pending:catchUp:task_1:2',
        target_id: 'task_1',
        action: 'catchUp',
        payload: JSON.stringify({ decision: 'delay', taskId: 'task_1', timezone: 'UTC' }),
      }),
    ],
  },
  {
    name: 'a habit restore and undo from a Series Habit build',
    rows: [
      legacyRow({
        id: 'pending:habitRestore:habit_1:1',
        target_id: 'habit_1',
        action: 'habitRestore',
        payload: JSON.stringify({ taskId: 'habit_1' }),
      }),
      legacyRow({
        id: 'pending:habitUndo:habit_1:2',
        target_id: 'habit_1',
        action: 'habitUndo',
        payload: JSON.stringify({ taskId: 'habit_1', occurrenceDueTime: nextSlot }),
        created_at: 1_700_000_000_600,
      }),
    ],
  },
  {
    name: 'a create the drain already sent once, with its uploads',
    rows: [
      legacyRow({
        id: 'pending:create_9',
        target_id: 'create_9',
        action: 'create',
        payload_version: 2,
        payload: JSON.stringify({
          createId: 'create_9',
          create: { title: 'Photo note', teamId: 'team_inbox', attachmentStorageIds: ['storage_old'] },
          stagedAttachments: [],
          drainSubmitted: true,
        }),
      }),
    ],
  },
  {
    name: 'a create with no staged attachments key',
    rows: [
      legacyRow({
        id: 'pending:create_8',
        target_id: 'create_8',
        action: 'create',
        payload: JSON.stringify({ createId: 'create_8', create: { title: 'Bare', teamId: 'team_inbox' } }),
      }),
    ],
  },
  {
    name: 'a complete with no status patch, and an edit with no taskId',
    rows: [
      legacyRow({
        id: 'pending:complete:task_1:1',
        target_id: 'task_1',
        action: 'complete',
        payload: JSON.stringify({ taskId: 'task_1' }),
      }),
      legacyRow({
        id: 'pending:edit:done_1:1',
        target_id: 'done_1',
        action: 'edit',
        payload: JSON.stringify({ patch: { title: 'Paid rent twice' } }),
        created_at: 1_700_000_000_600,
      }),
    ],
  },
  {
    name: 'an action no build knows',
    rows: [legacyRow({ id: 'pending:teleport:task_1:1', target_id: 'task_1', action: 'teleport', payload: '{}' })],
  },
]

type Captured = {
  written: Array<{ name: string; rows: OutboxRow[]; painted: unknown }>
  stored: Array<{ name: string; rows: OutboxRow[]; painted: unknown; refusals: unknown; drained: unknown }>
}

const fixture: Captured = capturing
  ? { written: [], stored: [] }
  : (JSON.parse(readFileSync(fixturePath, 'utf8')) as Captured)

type Painted = { lane: Array<Record<string, unknown>>; opened: Array<{ taskId: string; row: unknown }> }

const setOnLaneRow = (painted: Painted, id: string, fields: Record<string, unknown>): Painted => ({
  ...painted,
  lane: map(painted.lane, (row) => (row.id === id ? { ...row, ...fields } : row)),
})

/**
 * KAR-108: a delete hides its Task before the server answers. The plain Task leaves the lane,
 * and the cut from the next slot on ends the head the slot before, as the server does, so that
 * card and every later one go and the earlier ones stay.
 */
const deletedOffline = (painted: Painted): Painted => {
  const isSeries = (row: Record<string, unknown>) => row.id === 'habit_1' || String(row.id).startsWith('habit_1::')
  const cut = (row: Record<string, unknown>) =>
    String(row.id).startsWith('habit_1::') && (row.dueTime as number) >= nextSlot
  const ended = (row: Record<string, unknown>) =>
    isSeries(row) ? { ...row, recurrence: { ...(row.recurrence as object), endAt: nextSlot - 1 } } : row
  const kept = filter(painted.lane, (row) => row.id !== 'task_1' && !cut(row))
  return { ...painted, lane: map(kept, ended) }
}

/**
 * Where this build paints differently from the build the fixture came from, on purpose. Rows,
 * sends and refusals have no entry: they match the fixture as captured. Each entry rewrites the
 * captured paint of one scenario to what this build shows.
 */
const paintDeltas: Record<string, (painted: Painted) => Painted> = {
  // The old commit wrote a stub row for a Task the copy did not hold, and the opened Task read
  // that stub. A write no longer touches the copy, so the Task opens empty until a load brings it.
  'written:writes on a Task the copy does not hold': (painted) => ({
    ...painted,
    opened: map(painted.opened, (opened) => ({ ...opened, row: null })),
  }),
  // Two completes fold into one write whose statusPatch holds the second time. The list painted
  // the first write's createdAt while the opened Task painted statusPatch; both paint statusPatch now.
  'written:completeTask twice': (painted) => setOnLaneRow(painted, 'task_1', { completedAt: 1_700_000_002_000 }),
  'stored:completeTask twice': (painted) => setOnLaneRow(painted, 'task_1', { completedAt: 1_700_000_002_000 }),
  'written:deleteTask': deletedOffline,
  'stored:deleteTask': deletedOffline,
  // A Virtual card showed its edit only through the stub row the commit wrote, so a phone holding
  // just the outbox row showed the old title. The card now paints the write aimed at its id.
  'stored:editTask of a Virtual occurrence': (painted) =>
    setOnLaneRow(painted, `habit_1::${nextSlot}`, { title: 'Stretch twice' }),
}

const withDelta = (key: string, painted: unknown): unknown => {
  const delta = paintDeltas[key]
  return delta ? delta(painted as Painted) : painted
}

let t: TestDeviceCopy
afterEach(() => t?.close())

const writeScenario = (scenario: (typeof scenarios)[number]) => {
  t = openTestDeviceCopy()
  seed(t)
  forEach(scenario.intents, (intent) => {
    t.copy.scope(who).write(intent)
    t.clock.advance(1_000)
  })
  return { rows: outbox(t), painted: painted(t, scenario.opened ?? []) }
}

const storeRows = async (name: string, rows: OutboxRow[]) => {
  t = openTestDeviceCopy()
  seed(t)
  insert(t, rows, 'refused')
  const refusals = plain(t.copy.scope(who).refusals.list())
  t.close()

  t = openTestDeviceCopy()
  seed(t)
  insert(t, rows)
  const shown = painted(t, [])
  return { name, rows, painted: shown, refusals, drained: await drained(t) }
}

describe.skipIf(capturing)('a write made today', () => {
  it.each(map(scenarios, (scenario) => [scenario.name, scenario] as const))(
    '%s leaves the rows and paint the last build left',
    (name, scenario) => {
      const expected = find(fixture.written, { name })
      expect(writeScenario(scenario)).toEqual({
        rows: expected?.rows,
        painted: withDelta(`written:${name}`, expected?.painted),
      })
    },
  )
})

describe.skipIf(capturing)('a row a phone holds', () => {
  it.each(map(fixture.stored, (stored) => [stored.name, stored] as const))(
    '%s paints, drains and refuses as it did',
    async (name, stored) => {
      expect(await storeRows(name, stored.rows)).toEqual({
        ...stored,
        painted: withDelta(`stored:${name}`, stored.painted),
      })
    },
  )
})

describe.runIf(capturing)('capture', () => {
  it('writes the fixture from this build', async () => {
    const captured: Captured = { written: [], stored: [] }
    for (const scenario of scenarios) {
      captured.written.push({ name: scenario.name, ...writeScenario(scenario) })
      t.close()
    }
    for (const written of captured.written) {
      captured.stored.push(await storeRows(written.name, written.rows))
      t.close()
    }
    for (const old of legacy) {
      captured.stored.push(await storeRows(old.name, old.rows))
      t.close()
    }
    writeFileSync(fixturePath, `${JSON.stringify(captured, null, 2)}\n`)
  })
})
