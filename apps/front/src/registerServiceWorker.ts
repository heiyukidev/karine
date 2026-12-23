// /* eslint-disable no-console */

import { register } from 'register-service-worker'
import { notifyAppUpdated } from '@/lib/toast'
import { VERSION_FILE, fetchDeployedBuild, isNewBuild } from '@/logic/appUpdate'

if (import.meta.env.PROD) {
  register(`${import.meta.env.BASE_URL}service-worker.js`, {
    ready() {
      console.log(
        'App is being served from cache by a service worker.\n' + 'For more details, visit https://goo.gl/AFskqB',
      )
    },
    registered() {
      console.log('Service worker has been registered.')
    },
    cached() {
      console.log('Content has been cached for offline use.')
    },
    updatefound() {
      console.log('New content is downloading.')
    },
    updated() {
      notifyAppUpdated()
    },
    offline() {
      console.log('No internet connection found. App is running in offline mode.')
    },
    error(error) {
      console.error('Error during service worker registration:', error)
    },
  })
}

// A code-split file failed to load: either a deploy replaced it, or the network is down. Only a deployed build
// that differs from this tab's says Karine has updated; offline stays quiet. Handling it here stops Vite from
// rethrowing, so a route whose stylesheet preload failed still opens.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  void fetchDeployedBuild(`${import.meta.env.BASE_URL}${VERSION_FILE}`).then((deployed) => {
    if (isNewBuild(__APP_BUILD__, deployed)) notifyAppUpdated()
  })
})
