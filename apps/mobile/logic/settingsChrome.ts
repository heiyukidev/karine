import type { ReviewTimes } from '@karine/types/catch-up'
import { get, isEqual, isNil } from 'lodash'

export type SettingsChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type SettingsConfirmButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  role: 'cancel' | 'confirm'
}

export type SettingsConfirm = {
  title: string
  body: string
  buttons: SettingsConfirmButton[]
}

export type SettingsPresent = {
  alert: (title: string, message: string) => void
  confirm: (confirm: SettingsConfirm) => Promise<boolean>
}

export type SettingsChromePorts = {
  updateProfile: (args: { firstName: string; lastName: string }) => Promise<unknown>
  signOut: () => Promise<unknown>
  leaveToSignIn: () => void
  updateReviewTimes: (args: Partial<ReviewTimes>) => Promise<unknown>
  /** Starts deleting the account on the server (ADR-0015); the server also deletes the Clerk user. */
  deleteAccount: () => Promise<unknown>
}

export type SettingsSavedProfile = {
  firstName?: string | null
  lastName?: string | null
} | null

export type SettingsProfileDraft = {
  firstName: string
  lastName: string
  saved: SettingsSavedProfile
}

export type SettingsChrome = {
  hasProfileChanges: (draft: SettingsProfileDraft) => boolean
  saveProfile: (draft: SettingsProfileDraft) => Promise<SettingsChromeWrite>
  signOut: () => Promise<SettingsChromeWrite>
  /** For a session that has already ended, so there is nothing to confirm and a failed sign out must not block. */
  signInAgain: () => Promise<SettingsChromeWrite>
  setReviewTimes: (reviewTimes: Partial<ReviewTimes>) => Promise<SettingsChromeWrite>
  deleteAccount: () => Promise<SettingsChromeWrite>
}

const SKIP: SettingsChromeWrite = { kind: 'skip' }
const DONE: SettingsChromeWrite = { kind: 'done' }

const SIGN_OUT_CONFIRM = {
  title: 'Sign Out',
  body: 'Are you sure you want to sign out?',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Sign Out', style: 'destructive', role: 'confirm' },
  ],
} as const satisfies SettingsConfirm

const DELETE_ACCOUNT_CONFIRM = {
  title: 'Delete your account?',
  body: 'This permanently deletes your Tasks, Lists you alone belong to, Habits and files. Tasks in Lists you share move to another member. This cannot be undone.',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Delete Account', style: 'destructive', role: 'confirm' },
  ],
} as const satisfies SettingsConfirm

const messageFromClerkError = (err: unknown, fallback: string): string =>
  get(err, 'errors[0].longMessage') || get(err, 'message', fallback)

const savedName = (saved: Exclude<SettingsSavedProfile, null>, key: 'firstName' | 'lastName'): string =>
  get(saved, key) ?? ''

const hasProfileChanges = (draft: SettingsProfileDraft): boolean => {
  if (isNil(draft.saved)) return false
  return !isEqual(
    { firstName: draft.firstName, lastName: draft.lastName },
    { firstName: savedName(draft.saved, 'firstName'), lastName: savedName(draft.saved, 'lastName') },
  )
}

const runWrite = async (
  write: () => Promise<unknown>,
  onSuccess: () => void,
  fallback: string,
  present: SettingsPresent,
): Promise<SettingsChromeWrite> => {
  try {
    await write()
    onSuccess()
    return DONE
  } catch (err) {
    present.alert('Error', messageFromClerkError(err, fallback))
    return SKIP
  }
}

export const createSettingsChrome = ({
  ports,
  present,
}: {
  ports: SettingsChromePorts
  present: SettingsPresent
}): SettingsChrome => ({
  hasProfileChanges,
  saveProfile: async (draft) => {
    if (!hasProfileChanges(draft)) return SKIP
    return runWrite(
      () => ports.updateProfile({ firstName: draft.firstName, lastName: draft.lastName }),
      () => present.alert('Success', 'Your profile has been updated.'),
      'Failed to update profile.',
      present,
    )
  },
  signOut: async () => {
    const confirmed = await present.confirm(SIGN_OUT_CONFIRM)
    if (!confirmed) return SKIP
    return runWrite(
      () => ports.signOut(),
      () => ports.leaveToSignIn(),
      'Failed to sign out.',
      present,
    )
  },
  signInAgain: async () => {
    await ports.signOut().catch(() => undefined)
    ports.leaveToSignIn()
    return DONE
  },
  setReviewTimes: (reviewTimes) =>
    runWrite(
      () => ports.updateReviewTimes(reviewTimes),
      () => undefined,
      'Failed to update Review times.',
      present,
    ),
  deleteAccount: async () => {
    const confirmed = await present.confirm(DELETE_ACCOUNT_CONFIRM)
    if (!confirmed) return SKIP
    return runWrite(
      async () => {
        await ports.deleteAccount()
        // The account is already going; a failed sign out must not keep the user on a dead session.
        await ports.signOut().catch(() => undefined)
      },
      () => ports.leaveToSignIn(),
      'Failed to delete your account.',
      present,
    )
  },
})
