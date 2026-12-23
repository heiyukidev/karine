import { isNil, omitBy } from 'lodash'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { internal } from '../_generated/api'

export type DomainEventProperties = Record<string, string | number | boolean | null>

export async function scheduleDomainEvent(
  ctx: MutationCtx,
  args: { distinctId: string; event: string; properties?: DomainEventProperties },
): Promise<void> {
  const scheduler = ctx.scheduler
  if (!scheduler) return

  const properties = omitBy(args.properties ?? {}, isNil) as Record<string, string | number | boolean>
  await scheduler.runAfter(0, internal.posthog.capture, {
    distinctId: args.distinctId,
    event: args.event,
    properties,
  })
}

export async function scheduleTaskDomainEvent(
  ctx: MutationCtx,
  userId: Id<'users'>,
  event: string,
  taskId: string,
  extra?: DomainEventProperties,
): Promise<void> {
  await scheduleDomainEvent(ctx, {
    distinctId: String(userId),
    event,
    properties: { task_id: taskId, ...extra },
  })
}
