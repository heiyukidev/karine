export interface Dashboard {
  _id: string
  _creationTime?: number
  name: string
  userId: string
  orgId: string
  teamIds: string[]
  isActive: boolean
}

export interface DashboardInput {
  name: string
  orgId: string
  teamIds: string[]
}

export interface DashboardUpdateInput {
  name?: string
  teamIds?: string[]
}
