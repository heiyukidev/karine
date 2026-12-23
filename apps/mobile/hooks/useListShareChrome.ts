import { useMemo } from 'react'
import { showToast } from '@/components/ui/toast'
import {
  useSetListPublicLink,
  useShareListToContact,
  useUnshareListFromContact,
  useUnshareListFromUser,
} from '@/hooks/listSharing'
import { presentAlert, presentClipboard, presentConfirm, presentOpenUrl } from '@/logic/rnPresent'
import { createListShareChrome } from '@karine/task-logic/share-chrome'

export const useListShareChrome = (teamId: string) => {
  const shareListToContact = useShareListToContact()
  const unshareListFromContact = useUnshareListFromContact()
  const unshareListFromUser = useUnshareListFromUser()
  const setListPublicLink = useSetListPublicLink()

  return useMemo(
    () =>
      createListShareChrome({
        teamId,
        ports: {
          shareListToContact,
          unshareListFromContact,
          unshareListFromUser,
          setListPublicLink,
        },
        present: {
          alert: presentAlert,
          confirm: presentConfirm,
          toast: showToast,
          clipboard: presentClipboard,
          openUrl: presentOpenUrl,
        },
      }),
    [setListPublicLink, shareListToContact, teamId, unshareListFromContact, unshareListFromUser],
  )
}
