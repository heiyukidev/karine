import { find, get } from 'lodash'

/** The part of a Clerk SignIn the password login reads to pick its next step. */
export type PasswordSignInResult = {
  status: string | null
  createdSessionId: string | null
  supportedSecondFactors:
    | { strategy: string; safeIdentifier?: string; emailAddressId?: string; primary?: boolean }[]
    | null
}

/** The emailed code a sign-in waits for: the address Clerk shows, and the one it sends to. */
export type EmailCodeStep = { sentTo: string | null; emailAddressId: string | null }

/** Asks Clerk to email the code to the address the step names, not whichever it picks. */
export const emailCodeFactor = (step: EmailCodeStep) => ({
  strategy: 'email_code' as const,
  ...(step.emailAddressId ? { emailAddressId: step.emailAddressId } : {}),
})

export type PasswordSignInStep =
  | { type: 'done'; sessionId: string }
  | ({ type: 'email-code' } & EmailCodeStep)
  | { type: 'incomplete'; message: string }

export const SIGN_IN_INCOMPLETE = 'Sign-in incomplete. Please try again.'
export const SECOND_STEP_UNSUPPORTED =
  "This account needs a second sign-in step the app can't do yet. Sign in with Google or on app.karine.invalid."

/**
 * Next step after a password or code attempt. A sign-in from a new device can stop at
 * `needs_client_trust` (missing from Clerk's SignInStatus type), and an account with 2FA at
 * `needs_second_factor`: both finish with a code Clerk emails, when the account offers one.
 * An account with several addresses gets the code at its primary one.
 */
export const passwordSignInStep = (result: PasswordSignInResult): PasswordSignInStep => {
  if (result.status === 'complete' && result.createdSessionId) {
    return { type: 'done', sessionId: result.createdSessionId }
  }
  if (result.status === 'needs_client_trust' || result.status === 'needs_second_factor') {
    const emailCode =
      find(result.supportedSecondFactors, { strategy: 'email_code', primary: true }) ??
      find(result.supportedSecondFactors, { strategy: 'email_code' })
    return emailCode
      ? {
          type: 'email-code',
          sentTo: emailCode.safeIdentifier ?? null,
          emailAddressId: emailCode.emailAddressId ?? null,
        }
      : { type: 'incomplete', message: SECOND_STEP_UNSUPPORTED }
  }
  return { type: 'incomplete', message: SIGN_IN_INCOMPLETE }
}

/** The message to show for a failed Clerk call: Clerk's own long message when it sends one. */
export const clerkErrorMessage = (err: unknown, fallback: string): string => {
  const message = get(err, ['errors', 0, 'longMessage']) ?? get(err, ['message'])
  return typeof message === 'string' && message !== '' ? message : fallback
}
