import type { ListKind } from '@karine/task-logic/list-kind'
import { filter, find, sortBy, trim } from 'lodash'
import { useMemo } from 'react'

import { committed, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { type ConvexTeam, useCatalogWatch, useShownCatalog } from '@/hooks/liveLoad'
import { activeCatalogLists } from '@/logic/catalogLists'

export type { ConvexTeam } from '@/hooks/liveLoad'

/** Lists for pickers and Inbox routing: the server's while Convex answers for the caller, the Device copy's otherwise. */
export const useTeams = () => {
  const { rows, isLoading } = useShownCatalog('lists')
  return useMemo(() => ({ teams: rows, isLoading }), [isLoading, rows])
}

/** List pickers: live Convex teams without archived Lists, except `keepId` (the List already picked). */
export const useActiveTeams = (keepId?: string) => {
  const { teams: all, isLoading } = useTeams()
  const teams = useMemo(() => activeCatalogLists<ConvexTeam>(all, keepId), [all, keepId])
  return { teams, isLoading }
}

/**
 * Every List the User can read, archived included, as the Device copy shows it: the server's rows
 * (the copy's while the server has not answered), unsent Create ids, Pending edits and deletes.
 */
const useCatalogTeams = () => {
  const { rows, isLoading } = useCatalogWatch('lists')
  return { teams: rows, isLoading }
}

/** Lists drawer: the catalog without archived Lists. */
export const useDrawerTeams = () => {
  const { teams: all, isLoading } = useCatalogTeams()
  const teams = useMemo(() => activeCatalogLists(all), [all])
  return { teams, isLoading }
}

/** Manage Lists' Archived section: the catalog's archived Lists. */
export const useArchivedTeams = () => {
  const { teams: all, isLoading } = useCatalogTeams()
  const teams = useMemo(
    () =>
      sortBy(
        filter(all, (t) => t.isActive === false),
        'name',
      ),
    [all],
  )
  return { teams, isLoading }
}

export const useTeamById = (teamId: string) => {
  const { teams } = useCatalogTeams()
  const team = useMemo(() => find(teams, (t) => t._id === teamId) ?? null, [teams, teamId])
  return { team }
}

export function useUpdateTeam() {
  const copy = useOrgDeviceCopy()
  return (args: { teamId: string; name?: string; pictureUrl?: string; kind?: ListKind }) =>
    committed(
      copy.write({
        type: 'editList',
        listId: trim(args.teamId),
        patch: {
          ...(args.name !== undefined ? { name: args.name } : {}),
          ...(args.pictureUrl !== undefined ? { pictureUrl: args.pictureUrl } : {}),
          ...(args.kind !== undefined ? { kind: args.kind } : {}),
        },
      }),
    )
}

export function useDeleteTeam() {
  const copy = useOrgDeviceCopy()
  return (args: { teamId: string }) => committed(copy.write({ type: 'deleteList', listId: trim(args.teamId) }))
}

/** Archives a List the User owns; the server refuses the Inbox. */
export function useArchiveTeam() {
  const copy = useOrgDeviceCopy()
  return (args: { teamId: string }) => committed(copy.write({ type: 'archiveList', listId: trim(args.teamId) }))
}

export function useUnarchiveTeam() {
  const copy = useOrgDeviceCopy()
  return (args: { teamId: string }) => committed(copy.write({ type: 'unarchiveList', listId: trim(args.teamId) }))
}
