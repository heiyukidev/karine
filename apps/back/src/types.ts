import { Request } from 'express'

export interface MyRequestUser {
  _id: string
  id: string
  clerkId?: string
  firstName: string
  lastName: string
  email: string
  isActive: boolean
  isBlocked: boolean
  isEmailValid: boolean
  isAgreeingToTermsOfService: boolean
  subscriptionEndAt?: number
  pictureUrl?: string
}

export interface RequestContext {
  requestId: string
  startTime: number
  logContext?: Record<string, unknown>
}

export interface MyRequest extends Request {
  user: MyRequestUser
  ctx?: RequestContext
  rawBody?: Buffer
}
export interface MyRequestWithTeam extends MyRequest {
  team: any
}
