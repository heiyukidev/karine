import type { Team } from './Team'
import type { ShareUpdateChannel } from './Contact'
import type { Appearance } from '@/lib/appearance'

export interface User {
  _id: string
  clerkId?: string
  email: string
  firstName?: string
  lastName?: string
  pictureUrl?: string
  appearance?: Appearance
  shareUpdateChannel: ShareUpdateChannel
  teams: Team[]
}
