import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import { createSettingsChrome, type SettingsChromePorts, type SettingsPresent } from '../settingsChrome'

const memoryPorts = (overrides: Partial<SettingsChromePorts> = {}): SettingsChromePorts =>
  assign(
    {
      updateProfile: vi.fn(async () => undefined),
      signOut: vi.fn(async () => undefined),
      leaveToSignIn: vi.fn(),
      updateReviewTimes: vi.fn(async () => undefined),
      deleteAccount: vi.fn(async () => undefined),
    },
    overrides,
  )

const memoryPresent = (overrides: Partial<SettingsPresent> = {}): SettingsPresent =>
  assign(
    {
      alert: vi.fn(),
      confirm: vi.fn(async () => true),
    },
    overrides,
  )

const chromeFor = (ports: SettingsChromePorts, present: SettingsPresent = memoryPresent()) =>
  createSettingsChrome({ ports, present })

const adaSaved = { firstName: 'Ada', lastName: 'Lovelace' }

const SIGN_OUT_CONFIRM = {
  title: 'Sign Out',
  body: 'Are you sure you want to sign out?',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Sign Out', style: 'destructive', role: 'confirm' },
  ],
}

describe('createSettingsChrome saveProfile', () => {
  it('skips and does not write when there is no saved profile', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const outcome = await chromeFor(ports, present).saveProfile({
      firstName: 'Ada',
      lastName: 'Lovelace',
      saved: null,
    })

    expect(outcome).toEqual({ kind: 'skip' })
    expect(ports.updateProfile).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('skips and does not write when first and last name match the saved profile', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const outcome = await chromeFor(ports, present).saveProfile({
      firstName: 'Ada',
      lastName: 'Lovelace',
      saved: adaSaved,
    })

    expect(outcome).toEqual({ kind: 'skip' })
    expect(ports.updateProfile).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('treats null saved names as empty when deciding skip vs write', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = chromeFor(ports, present)

    expect(
      await chrome.saveProfile({
        firstName: '',
        lastName: '',
        saved: { firstName: null, lastName: null },
      }),
    ).toEqual({ kind: 'skip' })
    expect(ports.updateProfile).not.toHaveBeenCalled()

    expect(
      await chrome.saveProfile({
        firstName: 'Ada',
        lastName: '',
        saved: { firstName: null, lastName: null },
      }),
    ).toEqual({ kind: 'done' })
    expect(ports.updateProfile).toHaveBeenCalledWith({ firstName: 'Ada', lastName: '' })
    expect(present.alert).toHaveBeenCalledWith('Success', 'Your profile has been updated.')
  })

  it('alerts success after updating first and last name', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const outcome = await chromeFor(ports, present).saveProfile({
      firstName: 'Grace',
      lastName: 'Hopper',
      saved: adaSaved,
    })

    expect(outcome).toEqual({ kind: 'done' })
    expect(present.alert).toHaveBeenCalledWith('Success', 'Your profile has been updated.')
    expect(ports.updateProfile).toHaveBeenCalledWith({ firstName: 'Grace', lastName: 'Hopper' })
  })

  it('alerts Clerk longMessage, message, or the profile fallback', async () => {
    const longPresent = memoryPresent()
    const longMessageChrome = chromeFor(
      memoryPorts({
        updateProfile: vi.fn(async () => {
          throw { errors: [{ longMessage: 'Name too short' }] }
        }),
      }),
      longPresent,
    )
    expect(
      await longMessageChrome.saveProfile({
        firstName: 'Grace',
        lastName: 'Hopper',
        saved: adaSaved,
      }),
    ).toEqual({ kind: 'skip' })
    expect(longPresent.alert).toHaveBeenCalledWith('Error', 'Name too short')

    const messagePresent = memoryPresent()
    const messageChrome = chromeFor(
      memoryPorts({
        updateProfile: vi.fn(async () => {
          throw new Error('network')
        }),
      }),
      messagePresent,
    )
    expect(
      await messageChrome.saveProfile({
        firstName: 'Grace',
        lastName: 'Hopper',
        saved: adaSaved,
      }),
    ).toEqual({ kind: 'skip' })
    expect(messagePresent.alert).toHaveBeenCalledWith('Error', 'network')

    const fallbackPresent = memoryPresent()
    const fallbackChrome = chromeFor(
      memoryPorts({
        updateProfile: vi.fn(async () => {
          throw 'nope'
        }),
      }),
      fallbackPresent,
    )
    expect(
      await fallbackChrome.saveProfile({
        firstName: 'Grace',
        lastName: 'Hopper',
        saved: adaSaved,
      }),
    ).toEqual({ kind: 'skip' })
    expect(fallbackPresent.alert).toHaveBeenCalledWith('Error', 'Failed to update profile.')
  })
})

describe('createSettingsChrome hasProfileChanges', () => {
  it('is false with no saved profile or matching names, true when either name differs', () => {
    const chrome = chromeFor(memoryPorts())

    expect(chrome.hasProfileChanges({ firstName: 'Ada', lastName: 'Lovelace', saved: null })).toBe(false)
    expect(chrome.hasProfileChanges({ firstName: 'Ada', lastName: 'Lovelace', saved: adaSaved })).toBe(false)
    expect(
      chrome.hasProfileChanges({
        firstName: '',
        lastName: '',
        saved: { firstName: null, lastName: undefined },
      }),
    ).toBe(false)
    expect(chrome.hasProfileChanges({ firstName: 'Grace', lastName: 'Lovelace', saved: adaSaved })).toBe(true)
    expect(chrome.hasProfileChanges({ firstName: 'Ada', lastName: 'Hopper', saved: adaSaved })).toBe(true)
  })
})

describe('createSettingsChrome sign out confirm', () => {
  it('leaves for the sign-in screen after a confirmed Sign Out', async () => {
    const ports = memoryPorts()
    expect(await chromeFor(ports).signOut()).toEqual({ kind: 'done' })
    expect(ports.leaveToSignIn).toHaveBeenCalledOnce()
  })

  it('stays put when Sign Out fails', async () => {
    const ports = memoryPorts({ signOut: vi.fn(async () => Promise.reject(new Error('offline'))) })
    await chromeFor(ports).signOut()
    expect(ports.leaveToSignIn).not.toHaveBeenCalled()
  })

  it('reaches the sign-in screen with no confirm when the session has already ended', async () => {
    const ports = memoryPorts({ signOut: vi.fn(async () => Promise.reject(new Error('no session'))) })
    const present = memoryPresent()
    expect(await chromeFor(ports, present).signInAgain()).toEqual({ kind: 'done' })
    expect(present.confirm).not.toHaveBeenCalled()
    expect(ports.leaveToSignIn).toHaveBeenCalledOnce()
  })

  it('presents Sign Out confirm and does not write when declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    expect(await chromeFor(ports, present).signOut()).toEqual({ kind: 'skip' })
    expect(present.confirm).toHaveBeenCalledWith(SIGN_OUT_CONFIRM)
    expect(ports.signOut).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('signs out silently on confirm and alerts Clerk error or fallback', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    expect(await chromeFor(ports, present).signOut()).toEqual({ kind: 'done' })
    expect(present.confirm).toHaveBeenCalledWith(SIGN_OUT_CONFIRM)
    expect(ports.signOut).toHaveBeenCalledWith()
    expect(present.alert).not.toHaveBeenCalled()

    const longPresent = memoryPresent()
    const longMessageChrome = chromeFor(
      memoryPorts({
        signOut: vi.fn(async () => {
          throw { errors: [{ longMessage: 'Session expired' }] }
        }),
      }),
      longPresent,
    )
    expect(await longMessageChrome.signOut()).toEqual({ kind: 'skip' })
    expect(longPresent.alert).toHaveBeenCalledWith('Error', 'Session expired')

    const fallbackPresent = memoryPresent()
    const fallbackChrome = chromeFor(
      memoryPorts({
        signOut: vi.fn(async () => {
          throw 'nope'
        }),
      }),
      fallbackPresent,
    )
    expect(await fallbackChrome.signOut()).toEqual({ kind: 'skip' })
    expect(fallbackPresent.alert).toHaveBeenCalledWith('Error', 'Failed to sign out.')
  })
})

describe('createSettingsChrome setReviewTimes', () => {
  it('writes the changed Review time online and alerts on failure', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const weeklyReview = { weekday: 7, hour: 19, minute: 30 }
    expect(await chromeFor(ports, present).setReviewTimes({ weeklyReview })).toEqual({ kind: 'done' })
    expect(ports.updateReviewTimes).toHaveBeenCalledWith({ weeklyReview })
    expect(present.alert).not.toHaveBeenCalled()

    const failingPresent = memoryPresent()
    const failing = chromeFor(
      memoryPorts({
        updateReviewTimes: vi.fn(async () => {
          throw 'offline'
        }),
      }),
      failingPresent,
    )
    expect(await failing.setReviewTimes({ closeOut: { hour: 18, minute: 0 } })).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'Failed to update Review times.')
  })
})

describe('createSettingsChrome deleteAccount', () => {
  it('does nothing when the confirm is declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    expect(await chromeFor(ports, present).deleteAccount()).toEqual({ kind: 'skip' })
    expect(ports.deleteAccount).not.toHaveBeenCalled()
    expect(ports.signOut).not.toHaveBeenCalled()
  })

  it('deletes, signs out and leaves for sign-in, even when sign out fails', async () => {
    const ports = memoryPorts({ signOut: vi.fn(async () => Promise.reject(new Error('no session'))) })
    const present = memoryPresent()
    expect(await chromeFor(ports, present).deleteAccount()).toEqual({ kind: 'done' })
    expect(present.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete your account?' }))
    expect(ports.deleteAccount).toHaveBeenCalledOnce()
    expect(ports.leaveToSignIn).toHaveBeenCalledOnce()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('stays signed in and alerts when the server refuses', async () => {
    const ports = memoryPorts({ deleteAccount: vi.fn(async () => Promise.reject(new Error('offline'))) })
    const present = memoryPresent()
    expect(await chromeFor(ports, present).deleteAccount()).toEqual({ kind: 'skip' })
    expect(ports.signOut).not.toHaveBeenCalled()
    expect(ports.leaveToSignIn).not.toHaveBeenCalled()
    expect(present.alert).toHaveBeenCalledWith('Error', 'offline')
  })
})
