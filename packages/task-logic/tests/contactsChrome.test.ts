import { assign, map } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import * as contactsChromeExports from '../contacts-chrome'
import {
  createContactsChrome,
  resolveContactsChromeView,
  type ContactsChromePorts,
  type ContactsPresent,
} from '../contacts-chrome'

const memoryPorts = (overrides: Partial<ContactsChromePorts> = {}): ContactsChromePorts =>
  assign(
    {
      inviteByEmail: vi.fn(async () => undefined),
      resendInvite: vi.fn(async () => undefined),
      cancelInvite: vi.fn(async () => undefined),
      acceptInvite: vi.fn(async () => undefined),
      refuseInvite: vi.fn(async () => undefined),
      removeContact: vi.fn(async () => undefined),
      updateShareChannel: vi.fn(async () => undefined),
    },
    overrides,
  )

const memoryPresent = (overrides: Partial<ContactsPresent> = {}): ContactsPresent =>
  assign(
    {
      alert: vi.fn(),
      confirm: vi.fn(async () => true),
      toast: vi.fn(),
    },
    overrides,
  )

const chromeFor = (ports: ContactsChromePorts, present: ContactsPresent = memoryPresent()) =>
  createContactsChrome({ ports, present })

const REMOVE_ADA_CONFIRM = {
  title: 'Remove contact',
  body: 'Remove Ada from your contacts?',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Remove', style: 'destructive', role: 'confirm' },
  ],
}

describe('Contacts chrome public interface', () => {
  it('re-exports createContactsChrome and resolveContactsChromeView from the kebab entry', () => {
    expect(contactsChromeExports.createContactsChrome).toBe(createContactsChrome)
    expect(contactsChromeExports.resolveContactsChromeView).toBe(resolveContactsChromeView)
  })
})

describe('createContactsChrome invite', () => {
  it('alerts when email is empty and does not write', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const outcome = await chromeFor(ports, present).invite('   ')

    expect(outcome).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Email required', 'Enter an email address to invite someone.')
    expect(ports.inviteByEmail).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('toasts and writes the trimmed email on success', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const outcome = await chromeFor(ports, present).invite('  ada@example.com  ')

    expect(outcome).toEqual({ kind: 'done' })
    expect(ports.inviteByEmail).toHaveBeenCalledWith({ email: 'ada@example.com' })
    expect(present.toast).toHaveBeenCalledWith('Invite sent')
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts the write error message, or the fallback when the error is not an Error', async () => {
    const present = memoryPresent()
    const chrome = chromeFor(
      memoryPorts({
        inviteByEmail: vi.fn(async () => {
          throw new Error('Already invited')
        }),
      }),
      present,
    )
    expect(await chrome.invite('ada@example.com')).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Invite failed', 'Already invited')
    expect(present.toast).not.toHaveBeenCalled()

    const fallbackPresent = memoryPresent()
    const fallbackChrome = chromeFor(
      memoryPorts({
        inviteByEmail: vi.fn(async () => {
          throw 'nope'
        }),
      }),
      fallbackPresent,
    )
    expect(await fallbackChrome.invite('ada@example.com')).toEqual({ kind: 'skip' })
    expect(fallbackPresent.alert).toHaveBeenCalledWith('Invite failed', 'Unable to send invite.')
  })

  it('shows the ConvexError payload instead of the [CONVEX] wrapper', async () => {
    const present = memoryPresent()
    const told = new Error('[CONVEX M(contacts:inviteByEmail)] [Request ID: abc] Server Error')
    Object.assign(told, { data: 'You can invite them again from 21 Nov 2026.' })
    const chrome = chromeFor(
      memoryPorts({
        inviteByEmail: vi.fn(async () => {
          throw told
        }),
      }),
      present,
    )

    expect(await chrome.invite('ada@example.com')).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Invite failed', 'You can invite them again from 21 Nov 2026.')
  })
})

describe('createContactsChrome inbound and outbound writes', () => {
  it('accepts, refuses, resends, and cancels with toast or error alert', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = chromeFor(ports, present)

    expect(await chrome.accept('c_in')).toEqual({ kind: 'done' })
    expect(ports.acceptInvite).toHaveBeenCalledWith({ contactId: 'c_in' })
    expect(present.toast).toHaveBeenCalledWith('Invite accepted')

    expect(await chrome.refuse('c_in')).toEqual({ kind: 'done' })
    expect(ports.refuseInvite).toHaveBeenCalledWith({ contactId: 'c_in' })
    expect(present.toast).toHaveBeenCalledWith('Invite declined')

    expect(await chrome.resend('c_out')).toEqual({ kind: 'done' })
    expect(ports.resendInvite).toHaveBeenCalledWith({ contactId: 'c_out' })
    expect(present.toast).toHaveBeenCalledWith('Invite resent')

    expect(await chrome.cancel('c_out')).toEqual({ kind: 'done' })
    expect(ports.cancelInvite).toHaveBeenCalledWith({ contactId: 'c_out' })
    expect(present.toast).toHaveBeenCalledWith('Invite cancelled')

    const failingPresent = memoryPresent()
    const failing = chromeFor(
      memoryPorts({
        acceptInvite: vi.fn(async () => {
          throw new Error('gone')
        }),
        refuseInvite: vi.fn(async () => {
          throw 'x'
        }),
        resendInvite: vi.fn(async () => {
          throw new Error('rate limited')
        }),
        cancelInvite: vi.fn(async () => {
          throw 'x'
        }),
      }),
      failingPresent,
    )

    expect(await failing.accept('c_in')).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'gone')
    expect(await failing.refuse('c_in')).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'Unable to decline invite.')
    expect(await failing.resend('c_out')).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'rate limited')
    expect(await failing.cancel('c_out')).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'Unable to cancel.')
  })
})

describe('createContactsChrome remove confirm', () => {
  it('presents remove confirm and does not write when declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })
    expect(await chromeFor(ports, present).remove('c_1', 'Ada')).toEqual({ kind: 'skip' })
    expect(present.confirm).toHaveBeenCalledWith(REMOVE_ADA_CONFIRM)
    expect(ports.removeContact).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('toasts after a confirmed remove and alerts on failure', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    expect(await chromeFor(ports, present).remove('c_1', 'Ada')).toEqual({ kind: 'done' })
    expect(present.confirm).toHaveBeenCalledWith(REMOVE_ADA_CONFIRM)
    expect(ports.removeContact).toHaveBeenCalledWith({ contactId: 'c_1' })
    expect(present.toast).toHaveBeenCalledWith('Contact removed')

    const failingPresent = memoryPresent()
    const failing = chromeFor(
      memoryPorts({
        removeContact: vi.fn(async () => {
          throw new Error('still linked')
        }),
      }),
      failingPresent,
    )
    expect(await failing.remove('c_1', 'Ada')).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'still linked')
    expect(failingPresent.toast).not.toHaveBeenCalled()
  })
})

describe('createContactsChrome channel', () => {
  it('writes the channel silently on success and alerts on failure', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    expect(await chromeFor(ports, present).setChannel('email')).toEqual({ kind: 'done' })
    expect(ports.updateShareChannel).toHaveBeenCalledWith({ channel: 'email' })
    expect(present.toast).not.toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()

    const failingPresent = memoryPresent()
    const failing = chromeFor(
      memoryPorts({
        updateShareChannel: vi.fn(async () => {
          throw new Error('offline')
        }),
      }),
      failingPresent,
    )
    expect(await failing.setChannel('both')).toEqual({ kind: 'skip' })
    expect(failingPresent.alert).toHaveBeenCalledWith('Error', 'offline')
  })
})

describe('resolveContactsChromeView', () => {
  const now = Date.UTC(2026, 7, 24, 12, 0, 0)

  it('splits accepted, pending, and refused rows', () => {
    const view = resolveContactsChromeView({
      contacts: [
        { _id: 'a', status: 'accepted' },
        { _id: 'p', status: 'pending' },
        { _id: 'r', status: 'refused' },
        { _id: 'x', status: 'accepted' },
      ],
    })

    expect(view.accepted).toEqual([
      { _id: 'a', status: 'accepted' },
      { _id: 'x', status: 'accepted' },
    ])
    expect(view.outboundPending).toEqual([{ _id: 'p', status: 'pending', cooldownLabel: '' }])
    expect(view.refused).toEqual([{ _id: 'r', status: 'refused', cooldownLabel: '' }])
  })

  it('returns empty copy when there is no end time', () => {
    const view = resolveContactsChromeView({
      contacts: [{ _id: 'p', status: 'pending' }],
      now,
    })
    expect(view.outboundPending[0].cooldownLabel).toBe('')
  })

  it('reports whole days left, including a one-day singular', () => {
    expect(
      resolveContactsChromeView({
        contacts: [{ _id: 'p', status: 'pending', cooldownEndsAt: now + 2 * 24 * 60 * 60 * 1000 }],
        now,
      }).outboundPending[0].cooldownLabel,
    ).toBe('You can invite again in 2 days')
    expect(
      resolveContactsChromeView({
        contacts: [{ _id: 'p', status: 'pending', cooldownEndsAt: now + 1 * 24 * 60 * 60 * 1000 }],
        now,
      }).outboundPending[0].cooldownLabel,
    ).toBe('You can invite again in 1 day')
  })

  it('reports the cooldown is over when the end time is not in the future', () => {
    expect(
      resolveContactsChromeView({
        contacts: [{ _id: 'p', status: 'pending', cooldownEndsAt: now }],
        now,
      }).outboundPending[0].cooldownLabel,
    ).toBe('You can invite again')
    expect(
      resolveContactsChromeView({
        contacts: [{ _id: 'p', status: 'pending', cooldownEndsAt: now - 1000 }],
        now,
      }).outboundPending[0].cooldownLabel,
    ).toBe('You can invite again')
  })

  it('exposes the Push / Email / Both channel options', () => {
    const view = resolveContactsChromeView({ contacts: [] })
    expect(map(view.channelOptions, (option) => [option.value, option.label])).toEqual([
      ['push', 'Push'],
      ['email', 'Email'],
      ['both', 'Both'],
    ])
  })
})
