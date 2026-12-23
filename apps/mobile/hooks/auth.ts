import { useQuery, useMutation } from 'convex/react'
import { api } from '@convex/api'
import { useAuth } from '@clerk/clerk-expo'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'

export const useDeviceUserId = (): string => {
  const { userId } = useAuth()
  if (userId) return userId
  return getDeviceCopy().session.lastUser()?.userId ?? ''
}

export const useMe = () => {
  const { isSignedIn } = useAuth()
  const profile = useQuery(api.users.getCurrentUserProfile, isSignedIn ? {} : 'skip')
  return profile ?? null
}

export const useIsProfileLoaded = () => {
  const { isSignedIn } = useAuth()
  const profile = useQuery(api.users.getCurrentUserProfile, isSignedIn ? {} : 'skip')
  return !isSignedIn || profile !== undefined
}

/** Starts deleting the signed-in account (ADR-0015). */
export const useDeleteCurrentUser = () => {
  return useMutation(api.accountDeletion.deleteCurrentUser)
}

/** The user's Review times and Review completions, for the in-season rule. */
export const useReviewSeason = () => {
  const { isSignedIn } = useAuth()
  return useQuery(api.review.getReviewSeasonForCurrentUser, isSignedIn ? {} : 'skip')
}

/** Online-direct: user settings do not go through Pending writes. */
export const useUpdateReviewTimes = () => {
  return useMutation(api.users.updateReviewTimesForCurrentUser)
}

export type ShareUpdateChannel = 'push' | 'email' | 'both'

export const useUpdateShareUpdateChannel = () => {
  return useMutation(api.users.updateShareUpdateChannelForCurrentUser)
}

export const useSyncUser = () => {
  return useMutation(api.users.syncForCurrentUser)
}
