import { v, type Infer } from 'convex/values'
import type { ReceiptEffect } from '@karine/task-logic/receipt'
import type { SameShape } from './sameShape'

const fieldValue = v.union(v.string(), v.number(), v.array(v.string()), v.null())

/** `ReceiptTaskFields` from `@karine/task-logic/receipt`. */
const receiptTaskFieldsValidator = v.object({
  title: v.optional(fieldValue),
  description: v.optional(fieldValue),
  priority: v.optional(fieldValue),
  status: v.optional(fieldValue),
  tagIds: v.optional(fieldValue),
  dueTime: v.optional(fieldValue),
  endTime: v.optional(fieldValue),
  teamId: v.optional(fieldValue),
})

/** `ReceiptTagFields` from `@karine/task-logic/receipt`. */
const receiptTagFieldsValidator = v.object({
  title: v.optional(v.union(v.string(), v.null())),
  color: v.optional(v.union(v.string(), v.null())),
  status: v.optional(v.union(v.string(), v.null())),
})

const taskEffect = <K extends string>(kind: K) =>
  v.object({ kind: v.literal(kind), taskId: v.string(), title: v.string() })

const listEffect = <K extends string>(kind: K) =>
  v.object({ kind: v.literal(kind), teamId: v.string(), name: v.string() })

/** One write an Activity row keeps: `ReceiptEffect` from `@karine/task-logic/receipt`. */
export const receiptEffectValidator = v.union(
  taskEffect('created'),
  v.object({
    kind: v.literal('updated'),
    taskId: v.string(),
    title: v.string(),
    before: receiptTaskFieldsValidator,
    after: receiptTaskFieldsValidator,
    teamName: v.optional(v.string()),
  }),
  taskEffect('completed'),
  taskEffect('uncompleted'),
  taskEffect('archived'),
  taskEffect('unarchived'),
  taskEffect('seriesPaused'),
  taskEffect('seriesResumed'),
  v.object({ kind: v.literal('myDoneToggled'), taskId: v.string(), title: v.string(), done: v.boolean() }),
  v.object({ kind: v.literal('tagCreated'), tagId: v.string(), name: v.string() }),
  v.object({
    kind: v.literal('tagChanged'),
    tagId: v.string(),
    name: v.string(),
    before: receiptTagFieldsValidator,
    after: receiptTagFieldsValidator,
  }),
  listEffect('listCreated'),
  v.object({ kind: v.literal('listRenamed'), teamId: v.string(), name: v.string(), before: v.string() }),
  listEffect('listArchived'),
  listEffect('listUnarchived'),
  v.object({ kind: v.literal('other'), summary: v.string() }),
)

// The validator and `ReceiptEffect` stay one shape: either drifting fails the type check here.
const effectShapeMatches: SameShape<Infer<typeof receiptEffectValidator>, ReceiptEffect> = true
void effectShapeMatches
