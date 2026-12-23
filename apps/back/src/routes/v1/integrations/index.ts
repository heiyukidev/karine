import { Router } from 'express'
import { googleCalendarIngressRouter } from '../googleEvents.router'

const router = Router()
router.use('/calendar', googleCalendarIngressRouter)

export default router
