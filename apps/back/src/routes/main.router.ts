import { Router } from 'express'
import v1Router from './v1/v1.router'

const router = Router()

router.use('/v1', v1Router)

// Note: Email validation is now handled by Clerk

export default router
