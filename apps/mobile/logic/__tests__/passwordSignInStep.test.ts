import { describe, expect, it } from 'vitest'
import {
  clerkErrorMessage,
  emailCodeFactor,
  passwordSignInStep,
  SECOND_STEP_UNSUPPORTED,
  SIGN_IN_INCOMPLETE,
} from '../passwordSignInStep'

const emailCode = [{ strategy: 'email_code', safeIdentifier: 'k***@karine.invalid', emailAddressId: 'idn_1' }]

describe('passwordSignInStep', () => {
  it('finishes a complete sign-in with its session', () => {
    expect(
      passwordSignInStep({ status: 'complete', createdSessionId: 'sess_1', supportedSecondFactors: null }),
    ).toEqual({ type: 'done', sessionId: 'sess_1' })
  })

  it('asks for the emailed code when Clerk wants to trust a new device', () => {
    expect(
      passwordSignInStep({ status: 'needs_client_trust', createdSessionId: null, supportedSecondFactors: emailCode }),
    ).toEqual({ type: 'email-code', sentTo: 'k***@karine.invalid', emailAddressId: 'idn_1' })
  })

  it('asks for the emailed code when the account has 2FA by email', () => {
    expect(
      passwordSignInStep({
        status: 'needs_second_factor',
        createdSessionId: null,
        supportedSecondFactors: [{ strategy: 'totp' }, ...emailCode],
      }),
    ).toEqual({ type: 'email-code', sentTo: 'k***@karine.invalid', emailAddressId: 'idn_1' })
  })

  it('asks for the code without an address when Clerk names none', () => {
    expect(
      passwordSignInStep({
        status: 'needs_client_trust',
        createdSessionId: null,
        supportedSecondFactors: [{ strategy: 'email_code' }],
      }),
    ).toEqual({ type: 'email-code', sentTo: null, emailAddressId: null })
  })

  it("sends the code to the account's primary address when it has several", () => {
    expect(
      passwordSignInStep({
        status: 'needs_client_trust',
        createdSessionId: null,
        supportedSecondFactors: [
          { strategy: 'email_code', safeIdentifier: 'o***@old.fr', emailAddressId: 'idn_old' },
          { strategy: 'email_code', safeIdentifier: 'k***@karine.invalid', emailAddressId: 'idn_1', primary: true },
        ],
      }),
    ).toEqual({ type: 'email-code', sentTo: 'k***@karine.invalid', emailAddressId: 'idn_1' })
  })

  it('points to Google or the web when no email code is offered', () => {
    expect(
      passwordSignInStep({
        status: 'needs_second_factor',
        createdSessionId: null,
        supportedSecondFactors: [{ strategy: 'totp' }],
      }),
    ).toEqual({ type: 'incomplete', message: SECOND_STEP_UNSUPPORTED })
  })

  it('reports any other status as incomplete', () => {
    expect(
      passwordSignInStep({ status: 'needs_new_password', createdSessionId: null, supportedSecondFactors: null }),
    ).toEqual({ type: 'incomplete', message: SIGN_IN_INCOMPLETE })
  })
})

describe('clerkErrorMessage', () => {
  it("shows Clerk's long message first", () => {
    expect(clerkErrorMessage({ errors: [{ longMessage: 'Incorrect code' }], message: 'x' }, 'Login failed')).toBe(
      'Incorrect code',
    )
  })

  it('falls back to the error message, then to the given text', () => {
    expect(clerkErrorMessage(new Error('network down'), 'Login failed')).toBe('network down')
    expect(clerkErrorMessage(undefined, 'Login failed')).toBe('Login failed')
  })
})

describe('emailCodeFactor', () => {
  it('sends the code to the address the step names', () => {
    expect(emailCodeFactor({ sentTo: 'k***@karine.invalid', emailAddressId: 'idn_1' })).toEqual({
      strategy: 'email_code',
      emailAddressId: 'idn_1',
    })
  })

  it('lets Clerk pick when the step names no address', () => {
    expect(emailCodeFactor({ sentTo: null, emailAddressId: null })).toEqual({ strategy: 'email_code' })
  })
})
