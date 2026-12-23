import { createConsoleLogger } from '@karine/logger'
import { trim } from 'lodash'
import { v } from 'convex/values'
import { internalAction } from './_generated/server'
import { escapeHtml } from './lib/escapeHtml'

const log = createConsoleLogger({ defaultMeta: { component: 'taskShareNotifyEmail' } })

const resendFromEmail = (): string => {
  const raw = process.env.RESEND_FROM_EMAIL
  if (raw === undefined || trim(raw) === '') {
    return 'Karine <invites@karine.invalid>'
  }
  return trim(raw)
}

export const sendShareUpdateEmail = internalAction({
  args: {
    toEmail: v.string(),
    taskTitle: v.string(),
    summaryBody: v.string(),
    taskUrl: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey || trim(apiKey) === '') {
      log.warn('RESEND_API_KEY not set; skipping share update email', { toEmail: '[redacted]' })
      return null
    }

    const safeTitle = escapeHtml(args.taskTitle)
    const safeSummary = escapeHtml(args.summaryBody)
    const safeTaskUrl = escapeHtml(args.taskUrl)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFromEmail(),
        to: [args.toEmail],
        subject: `Updates on ${args.taskTitle}`,
        html: `<p>Your shared task <strong>${safeTitle}</strong> has new activity:</p><p>${safeSummary}</p><p><a href="${safeTaskUrl}">Open task</a></p>`,
      }),
    })

    if (!res.ok) {
      log.error('Resend share update email failed', {
        status: res.status,
        body: await res.text().catch(() => ''),
      })
    }

    return null
  },
})
