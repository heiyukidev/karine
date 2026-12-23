import { useMemo } from 'react'
import { showToast } from '@/components/ui/toast'
import { useSetTaskPublicLink, useShareToContact, useUnshareFromContact, useUnshareFromUser } from '@/hooks/taskSharing'
import { presentAlert, presentClipboard, presentConfirm, presentOpenUrl } from '@/logic/rnPresent'
import { createTaskShareChrome } from '@karine/task-logic/share-chrome'

export const useTaskShareChrome = (taskId: string) => {
  const shareToContact = useShareToContact()
  const unshareFromContact = useUnshareFromContact()
  const unshareFromUser = useUnshareFromUser()
  const setTaskPublicLink = useSetTaskPublicLink()

  return useMemo(
    () =>
      createTaskShareChrome({
        taskId,
        ports: {
          shareToContact,
          unshareFromContact,
          unshareFromUser,
          setTaskPublicLink,
        },
        present: {
          alert: presentAlert,
          confirm: presentConfirm,
          toast: showToast,
          clipboard: presentClipboard,
          openUrl: presentOpenUrl,
        },
      }),
    [setTaskPublicLink, shareToContact, taskId, unshareFromContact, unshareFromUser],
  )
}
