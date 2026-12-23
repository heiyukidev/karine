import { v, type Infer } from 'convex/values'

/**
 * Who made an Activity row's write (Convex GLOSSARY § Activity): the User, an MCP agent by the name its client gave, or
 * a Contact editing a Task shared with them, by name.
 */
export const activityActorValidator = v.union(
  v.object({ kind: v.literal('you') }),
  v.object({ kind: v.literal('mcp'), name: v.string() }),
  v.object({ kind: v.literal('contact'), userId: v.string(), name: v.string() }),
)

export type ActivityActor = Infer<typeof activityActorValidator>
