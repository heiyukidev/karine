import type { Team, TeamInput } from '@/types/Team'
import { computed, toValue, type MaybeRef, type ComputedRef } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { filter, map, some } from 'lodash'
import { listKindOf } from '@karine/task-logic/list-kind'
import { api } from '@convex/api'
import type { FunctionReturnType } from 'convex/server'
import type { Id } from '@convex/dataModel'
import type { OptimisticLocalStore } from 'convex/browser'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import { useMe } from '@/hooks/me.hooks'

type TeamDoc = FunctionReturnType<typeof api.teams.listForCurrentUser>[number]
type TeamsListArgs = {
  orgId?: string
  isActive?: boolean
  isOwner?: boolean
}

export const isOptimisticTeamId = (teamId: string) => teamId.startsWith('optimistic-')

const teamNameKey = (team: Pick<TeamDoc, 'orgId' | 'name'>) => `${team.orgId}|${team.name.trim().toLowerCase()}`

export const dedupeTeamsByName = <T extends { _id?: string; id?: string; orgId: string; name: string }>(
  teams: T[],
): T[] => {
  const realNameKeys = new Set(
    map(
      filter(teams, (team) => !isOptimisticTeamId(String(team._id || team.id || ''))),
      teamNameKey,
    ),
  )

  return filter(teams, (team) => {
    const teamId = String(team._id || team.id || '')
    if (!isOptimisticTeamId(teamId)) return true
    return !realNameKeys.has(teamNameKey(team))
  })
}

const toTeam = (team: {
  _id: string
  name: string
  pictureUrl?: string
  isDeletable: boolean
  orgId: string
  isActive?: boolean
  kind?: Team['kind']
  ownerIds?: string[]
}): Team => ({
  _id: team._id,
  id: team._id,
  name: team.name,
  pictureUrl: team.pictureUrl,
  isDeletable: team.isDeletable,
  orgId: team.orgId,
  isActive: team.isActive ?? true,
  kind: listKindOf(team),
  ownerIds: team.ownerIds,
})

const normalizeTeamsListArgs = (args: TeamsListArgs) => {
  const normalized: TeamsListArgs = {}
  if (args.orgId !== undefined) normalized.orgId = args.orgId
  if (args.isActive !== undefined) normalized.isActive = args.isActive
  if (args.isOwner !== undefined) normalized.isOwner = args.isOwner

  const key = [
    normalized.orgId ?? '',
    normalized.isActive === undefined ? '' : String(normalized.isActive),
    normalized.isOwner === undefined ? '' : String(normalized.isOwner),
  ].join('|')

  return { key, args: normalized }
}

const teamMatchesListQuery = (team: TeamDoc, queryArgs: TeamsListArgs, userId: string) => {
  if (queryArgs.orgId !== undefined && team.orgId !== queryArgs.orgId) return false
  if (queryArgs.isActive !== undefined && team.isActive !== queryArgs.isActive) return false
  if (queryArgs.isOwner && !team.ownerIds.includes(userId)) return false
  return true
}

const appendTeamToList = (teams: TeamDoc[], incoming: TeamDoc) => {
  const incomingKey = teamNameKey(incoming)
  const incomingId = String(incoming._id)

  const withoutDuplicates = filter(teams, (team) => {
    const teamId = String(team._id)
    if (teamId === incomingId) return false
    if (isOptimisticTeamId(teamId) && teamNameKey(team) === incomingKey) return false
    return true
  })

  const hasRealMatch = some(
    withoutDuplicates,
    (team) => !isOptimisticTeamId(String(team._id)) && teamNameKey(team) === incomingKey,
  )
  if (hasRealMatch) return withoutDuplicates

  return [...withoutDuplicates, incoming]
}

const patchTeamsListQueries = (localStore: OptimisticLocalStore, optimisticTeam: TeamDoc, userId: string) => {
  const queries = localStore.getAllQueries(api.teams.listForCurrentUser)
  const patchedKeys = new Set<string>()

  for (const query of queries) {
    const { key, args } = normalizeTeamsListArgs(query.args)
    if (patchedKeys.has(key)) continue
    patchedKeys.add(key)

    if (!teamMatchesListQuery(optimisticTeam, args, userId)) continue

    const current = query.value ?? []
    localStore.setQuery(api.teams.listForCurrentUser, args, appendTeamToList(current, optimisticTeam))
  }
}

const mapTeamsResult = (result: FunctionReturnType<typeof api.teams.listForCurrentUser>) =>
  dedupeTeamsByName(map(result, toTeam))

export function useCreateTeam() {
  const me = useMe()
  const { mutate } = useConvexMutation(api.teams.createForCurrentUser, {
    optimisticUpdate: (localStore, args) => {
      const userId = me.value?._id
      if (!userId) return

      const optimisticTeam: TeamDoc = {
        // A placeholder id until the server answers, as Convex's optimistic updates do; `isOptimisticTeamId` tells them apart.
        _id: `optimistic-${crypto.randomUUID()}` as Id<'teams'>,
        _creationTime: Date.now(),
        name: args.name,
        orgId: args.orgId,
        memberIds: [userId],
        ownerIds: [userId],
        isActive: true,
        isDeletable: true,
        pictureUrl: args.pictureUrl,
      }

      patchTeamsListQueries(localStore, optimisticTeam, userId)
    },
  })

  return async (team: TeamInput) => {
    const result = await mutate({
      name: team.name,
      orgId: team.orgId,
      pictureUrl: team.pictureUrl,
    })
    if (!result) throw new Error('The new list could not be read back')
    return toTeam(result)
  }
}

export function useDeleteTeam() {
  const { mutate } = useConvexMutation(api.teams.deleteForCurrentUser)

  return async (teamId: string) => {
    await mutate({ teamId })
  }
}

export function useArchiveTeam() {
  const { mutate } = useConvexMutation(api.teams.archiveForCurrentUser)

  return async (teamId: string) => {
    await mutate({ teamId })
  }
}

export function useUnarchiveTeam() {
  const { mutate } = useConvexMutation(api.teams.unarchiveForCurrentUser)

  return async (teamId: string) => {
    await mutate({ teamId })
  }
}

export function useUpdateTeam() {
  const { mutate } = useConvexMutation(api.teams.updateForCurrentUser)

  return async (teamId: string, input: Partial<TeamInput>) => {
    const result = await mutate({
      teamId,
      name: input.name,
      pictureUrl: input.pictureUrl,
      kind: input.kind,
    })
    return result
  }
}

export const useTeams = () => {
  const { data, isPending } = useReactiveConvexQuery(
    api.teams.listForCurrentUser,
    { isActive: true },
    {
      transform: mapTeamsResult,
    },
  )

  const teams = computed(() => data.value ?? [])

  return { teams, isPending }
}

/** Every List of the User's, in every Org and archived ones too, to find the Org a Task now lives in. */
export const useEveryTeam = () => {
  const { data, isPending } = useReactiveConvexQuery(
    api.teams.listForCurrentUser,
    {},
    {
      transform: mapTeamsResult,
    },
  )

  const teams = computed(() => data.value ?? [])

  return { teams, isPending }
}

export const useAllTeams = (orgId: MaybeRef<string | undefined> | ComputedRef<string | undefined>) => {
  const isEnabled = computed(() => !!toValue(orgId))
  const resolvedArgs = computed(() => {
    const org = toValue(orgId)
    return org ? { orgId: org } : {}
  })

  const { data, isPending } = useReactiveConvexQuery(api.teams.listForCurrentUser, resolvedArgs, {
    enabled: isEnabled,
    transform: mapTeamsResult,
  })

  const teams = computed(() => data.value ?? [])

  return { teams, isPending }
}
