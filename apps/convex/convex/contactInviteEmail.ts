import { createConsoleLogger } from '@karine/logger'
import { trim } from 'lodash'
import { v } from 'convex/values'
import { internalAction } from './_generated/server'
import { buildContactInviteAcceptUrl } from './lib/contactTokens'
import { escapeHtml } from './lib/escapeHtml'

const log = createConsoleLogger({ defaultMeta: { component: 'contactInviteEmail' } })

const resendFromEmail = (): string => {
  const raw = process.env.RESEND_FROM_EMAIL
  if (raw === undefined || trim(raw) === '') {
    return 'Karine <invites@karine.invalid>'
  }
  return trim(raw)
}

export const sendContactInviteEmail = internalAction({
  args: {
    toEmail: v.string(),
    inviterDisplayName: v.string(),
    inviteToken: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey || trim(apiKey) === '') {
      log.warn('RESEND_API_KEY not set; skipping contact invite email', { toEmail: '[redacted]' })
      return null
    }

    const acceptUrl = buildContactInviteAcceptUrl(args.inviteToken)
    const inviterName = escapeHtml(args.inviterDisplayName)
    const safeAcceptUrl = escapeHtml(acceptUrl)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFromEmail(),
        to: [args.toEmail],
        subject: `${args.inviterDisplayName} wants to connect on Karine`,
        html: `<p>${inviterName} invited you to connect as a Contact on Karine.</p><p><a href="${safeAcceptUrl}">Accept or review invite</a></p><p>If you do not have an account yet, you can sign up with this email address and then accept the invite.</p>`,
      }),
    })

    if (!res.ok) {
      log.error('Resend contact invite email failed', {
        status: res.status,
        body: await res.text().catch(() => ''),
      })
    }

    return null
  },
})
