import { find, get, some, trim } from 'lodash'

type TeamLike = {
  isDeletable?: boolean
  orgId?: string
  org?: { id?: string }
}

const teamOrgId = (team: TeamLike): string => trim(get(team, 'orgId') || get(team, 'org.id') || '')

export const resolveInboxOrgId = (teams: TeamLike[]): string | null => {
  const inbox = find(teams, (team) => team.isDeletable === false)
  const fromInbox = inbox ? teamOrgId(inbox) : ''
  if (fromInbox !== '') return fromInbox
  const first = teams[0]
  const fromFirst = first ? teamOrgId(first) : ''
  return fromFirst !== '' ? fromFirst : null
}

export const planOrgParamCorrection = ({
  routeOrgId,
  teams,
  teamsLoaded,
}: {
  routeOrgId?: string
  teams: TeamLike[]
  teamsLoaded: boolean
}): { kind: 'stay' } | { kind: 'replaceOrgId'; orgId: string } => {
  if (!teamsLoaded) return { kind: 'stay' }
  const currentOrgId = trim(routeOrgId ?? '')
  if (currentOrgId === '') return { kind: 'stay' }
  if (teams.length === 0) return { kind: 'stay' }
  if (some(teams, (team) => teamOrgId(team) === currentOrgId)) return { kind: 'stay' }
  const nextOrgId = resolveInboxOrgId(teams)
  if (!nextOrgId || nextOrgId === currentOrgId) return { kind: 'stay' }
  return { kind: 'replaceOrgId', orgId: nextOrgId }
}
