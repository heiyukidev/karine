import { Router, RequestHandler } from 'express'
import { get } from 'lodash'
import { z } from 'zod'
import { convexNotifications } from '../../modules/convex'
import type { MyRequest } from '../../types'

const router = Router()

const sendNotificationSchema = z.object({
  userId: z.string().optional(),
  title: z.string().min(1).max(200),
  body: z.string().max(500).optional(),
  data: z.record(z.string(), z.string()).optional(),
})

const sendNotification: RequestHandler = async (req, res) => {
  const r = req as MyRequest
  try {
    const authedUserId = get(r.user, '_id') as string | undefined
    if (!authedUserId) {
      res.status(401).json({
        errors: [{ field: 'auth', message: 'Unauthorized' }],
      })
      return
    }

    const parsed = sendNotificationSchema.safeParse(r.body)
    if (!parsed.success) {
      res.status(400).json({
        errors: parsed.error.issues.map((e) => ({
          field: e.path.join('.'),
          message: e.message,
        })),
      })
      return
    }

    const { userId: bodyUserId, title, body, data } = parsed.data

    if (bodyUserId !== undefined && bodyUserId !== authedUserId) {
      res.status(403).json({
        errors: [
          {
            field: 'userId',
            message: 'Cannot send notifications for another user',
          },
        ],
      })
      return
    }

    const result = await convexNotifications.sendToUser({
      userId: authedUserId,
      title,
      body,
      data,
    })

    if (result === null) {
      res.status(503).json({
        errors: [
          {
            field: 'server',
            message: 'Notification service temporarily unavailable',
          },
        ],
      })
      return
    }

    res.status(200).json({ success: true })
  } catch (error) {
    console.error('Send notification failed:', error)
    res.status(500).json({
      errors: [{ field: 'server', message: 'Failed to send notification' }],
    })
  }
}

router.post('/send', sendNotification)

export default router
