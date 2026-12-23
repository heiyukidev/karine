import { createConsoleLogger } from '@karine/logger'
import { trim } from 'lodash'
import { v } from 'convex/values'
import { internalAction } from './_generated/server'
import { escapeHtml } from './lib/escapeHtml'

const log = createConsoleLogger({ defaultMeta: { component: 'taskReminderEmail' } })

const resendFromEmail = (): string => {
  const raw = process.env.RESEND_FROM_EMAIL
  if (raw === undefined || trim(raw) === '') {
    return 'Karine <invites@karine.invalid>'
  }
  return trim(raw)
}

export const sendTaskReminderEmail = internalAction({
  args: {
    toEmail: v.string(),
    taskTitle: v.string(),
    taskUrl: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey || trim(apiKey) === '') {
      log.warn('RESEND_API_KEY not set; skipping task reminder email', { toEmail: '[redacted]' })
      return null
    }

    const safeTitle = escapeHtml(args.taskTitle)
    const safeTaskUrl = escapeHtml(args.taskUrl)
    const linkHtml = trim(args.taskUrl) === '' ? '' : `<p><a href="${safeTaskUrl}">Open task</a></p>`

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFromEmail(),
        to: [args.toEmail],
        subject: `Reminder: ${args.taskTitle}`,
        html: `<p>Reminder for your task <strong>${safeTitle}</strong>.</p>${linkHtml}`,
      }),
    })

    if (!res.ok) {
      log.error('Resend task reminder email failed', {
        status: res.status,
        body: await res.text().catch(() => ''),
      })
    }

    return null
  },
})
