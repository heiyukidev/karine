import { deriveTagsFromTitle, type TagTitleEntry } from '@karine/task-logic/title-tags'
import { filter, flatMap, map } from 'lodash'
import type { MutationCtx } from '../_generated/server'

export const loadActiveTagEntriesForTeams = async (
  ctx: Pick<MutationCtx, 'db'>,
  teamIds: string[],
): Promise<TagTitleEntry[]> => {
  const tagsByTeam = await Promise.all(
    map(teamIds, (teamId) =>
      ctx.db
        .query('tags')
        .withIndex('by_teamId', (q: any) => q.eq('teamId', teamId))
        .collect(),
    ),
  )
  const activeTags = filter(flatMap(tagsByTeam), (tag: any) => tag.status !== 'deleted')
  return map(activeTags, (t: any) => ({
    id: t._id as string,
    title: String(t.title ?? ''),
  }))
}

export const deriveTagsFromTitleForTeams = async (ctx: Pick<MutationCtx, 'db'>, teamIds: string[], title: string) => {
  const tagEntries = await loadActiveTagEntriesForTeams(ctx, teamIds)
  return deriveTagsFromTitle(title, tagEntries)
}
