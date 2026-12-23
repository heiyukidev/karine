import { Router } from 'express'
import integrationsRouter from './integrations'
import googleEventsRouter from './googleEvents.router'
import notificationsRouter from './notifications.router'

const router = Router()

router.use('/integrations', integrationsRouter)
router.use('/google-events', googleEventsRouter)
router.use('/notifications', notificationsRouter)

export default router
