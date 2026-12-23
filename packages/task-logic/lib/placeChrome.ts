import { groupBy, isEmpty, map, trim } from 'lodash'
import { shareWriteErrorMessage } from './shareChromeCore'

export type PlaceChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type PlacePresent = {
  alert: (title: string, message: string) => void
  toast: (message: string) => void
  dismiss: () => void
}

export type PlaceChromePorts = {
  placeMembership: (args: { taskId: string; teamId: string }) => Promise<unknown>
}

export type PlaceChrome = {
  place: (teamId: string) => Promise<PlaceChromeWrite>
}

export type OrgTeamGroup = {
  orgId: string
  teams: { _id: string; name: string }[]
}

export type PlaceChromeView = {
  orgGroups: OrgTeamGroup[]
}

const SKIP: PlaceChromeWrite = { kind: 'skip' }
const DONE: PlaceChromeWrite = { kind: 'done' }

const groupTeamsByOrg = (teams: { _id: string; name: string; orgId: string }[]): OrgTeamGroup[] => {
  const grouped = groupBy(teams, 'orgId')
  return map(grouped, (orgTeams, orgId) => ({
    orgId,
    teams: map(orgTeams, (team) => ({ _id: team._id, name: team.name })),
  }))
}

export const resolvePlaceChromeView = ({
  teams,
}: {
  teams: { _id: string; name: string; orgId: string }[]
}): PlaceChromeView => ({
  orgGroups: groupTeamsByOrg(teams),
})

export const createPlaceChrome = ({
  taskId,
  ports,
  present,
}: {
  taskId: string
  ports: PlaceChromePorts
  present: PlacePresent
}): PlaceChrome => ({
  place: async (teamId) => {
    const boundTaskId = trim(taskId)
    const boundTeamId = trim(teamId)
    if (isEmpty(boundTaskId) || isEmpty(boundTeamId)) {
      return SKIP
    }
    try {
      await ports.placeMembership({ taskId: boundTaskId, teamId: boundTeamId })
      present.toast('Task placed on list')
      present.dismiss()
      return DONE
    } catch (err) {
      present.alert('Place failed', shareWriteErrorMessage(err, 'Unable to place task.'))
      return SKIP
    }
  },
})
