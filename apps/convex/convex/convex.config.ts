import pushNotifications from '@convex-dev/expo-push-notifications/convex.config.js'
import { defineApp } from 'convex/server'

const app: ReturnType<typeof defineApp> = defineApp()
app.use(pushNotifications)

export default app
