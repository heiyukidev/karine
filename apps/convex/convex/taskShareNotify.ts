import { v } from 'convex/values'
import { internalMutation } from './_generated/server'
import { flushShareUpdateNotifyHandler } from './lib/taskShareNotify'

export const flushShareUpdateNotify = internalMutation({
  args: {
    ownerUserId: v.string(),
    taskId: v.id('tasks'),
    flushAt: v.number(),
  },
  handler: async (ctx, args) => {
    await flushShareUpdateNotifyHandler(ctx, args)
  },
})
