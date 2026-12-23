import { createApp } from './server/createApp.mjs'

const app = createApp()
app.set('port', process.env.PORT || 3000)
app.listen(app.get('port'))
console.log(`app is running on port ${app.get('port')}`)
