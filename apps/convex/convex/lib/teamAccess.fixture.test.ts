import { convexTest } from 'convex-test'
import schema from '../schema'
import type { Id } from '../_generated/dataModel'
import { TEAM_MEMBER_LINKS_MIGRATION_KEY } from './teamMemberLinks'

const modules = import.meta.glob(['../**/*.ts', '!../**/*.test.ts'])

type TeamSeed = { name?: string; orgId?: string; memberIds?: string[]; ownerIds?: string[] }

/**
 * A test backend holding `teams` by name, a Team Member Link for each of `links`, and the membership migration flag
 * set to `migrationDone`. `teamId` gives the id a named team got.
 */
export const teamAccessBackend = async ({
  teams,
  links = [],
  migrationDone = true,
}: {
  teams: Record<string, TeamSeed>
  links?: { userId: string; team: string }[]
  migrationDone?: boolean
}) => {
  const t = convexTest(schema, modules)
  const ids = new Map<string, Id<'teams'>>()
  await t.run(async (ctx) => {
    for (const [name, team] of Object.entries(teams)) {
      ids.set(
        name,
        await ctx.db.insert('teams', {
          name: team.name ?? name,
          orgId: team.orgId ?? 'org_1',
          memberIds: team.memberIds ?? [],
          ownerIds: team.ownerIds ?? [],
          isActive: true,
          isDeletable: true,
        }),
      )
    }
    for (const link of links) {
      await ctx.db.insert('teamMemberLinks', { userId: link.userId, teamId: ids.get(link.team) ?? link.team })
    }
    await ctx.db.insert('migrationFlags', { key: TEAM_MEMBER_LINKS_MIGRATION_KEY, done: migrationDone })
  })
  const teamId = (name: string) => {
    const id = ids.get(name)
    if (!id) throw new Error(`no team named ${name}`)
    return id
  }
  return { t, teamId }
}
