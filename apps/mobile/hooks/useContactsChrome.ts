import { useMemo } from 'react'
import { showToast } from '@/components/ui/toast'
import { useUpdateShareUpdateChannel } from '@/hooks/auth'
import {
  useAcceptContactInvite,
  useCancelContactInvite,
  useInviteContactByEmail,
  useRefuseContactInvite,
  useRemoveContact,
  useResendContactInvite,
} from '@/hooks/contacts'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { createContactsChrome } from '@karine/task-logic/contacts-chrome'

export const useContactsChrome = () => {
  const inviteByEmail = useInviteContactByEmail()
  const resendInvite = useResendContactInvite()
  const cancelInvite = useCancelContactInvite()
  const acceptInvite = useAcceptContactInvite()
  const refuseInvite = useRefuseContactInvite()
  const removeContact = useRemoveContact()
  const updateShareChannel = useUpdateShareUpdateChannel()

  return useMemo(
    () =>
      createContactsChrome({
        ports: {
          inviteByEmail,
          resendInvite,
          cancelInvite,
          acceptInvite,
          refuseInvite,
          removeContact,
          updateShareChannel,
        },
        present: {
          alert: presentAlert,
          confirm: presentConfirm,
          toast: showToast,
        },
      }),
    [acceptInvite, cancelInvite, inviteByEmail, refuseInvite, removeContact, resendInvite, updateShareChannel],
  )
}
