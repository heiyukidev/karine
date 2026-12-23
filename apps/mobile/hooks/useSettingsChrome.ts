import { useMemo } from 'react'
import { useAuth, useUser } from '@clerk/clerk-expo'
import { useRouter } from 'expo-router'
import { useDeleteCurrentUser, useUpdateReviewTimes } from '@/hooks/auth'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { createSettingsChrome } from '@/logic/settingsChrome'

export const useSettingsChrome = () => {
  const { user } = useUser()
  const { signOut } = useAuth()
  const router = useRouter()
  const updateReviewTimes = useUpdateReviewTimes()
  const deleteCurrentUser = useDeleteCurrentUser()

  return useMemo(
    () =>
      createSettingsChrome({
        ports: {
          updateProfile: async ({ firstName, lastName }) => {
            if (!user) return
            await user.update({ firstName, lastName })
          },
          signOut,
          leaveToSignIn: () => {
            getDeviceCopy().session.signOut()
            router.replace('/')
          },
          updateReviewTimes,
          deleteAccount: () => deleteCurrentUser({}),
        },
        present: {
          alert: presentAlert,
          confirm: presentConfirm,
        },
      }),
    [deleteCurrentUser, router, signOut, updateReviewTimes, user],
  )
}
