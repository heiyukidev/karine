import express from 'express'
import history from 'connect-history-api-fallback'
import lodash from 'lodash'
import {
  buildAndroidAssetLinks,
  buildAppleAppSiteAssociation,
  parseAndroidFingerprintEnv,
} from './appLinkAssociation.mjs'

const { some, startsWith, toLower } = lodash

const PUBLIC_SHARE_PREFIXES = ['/p/', '/l/']

// Vue Router matches paths case-insensitively, so /P/<token> opens the same public view.
const isPublicSharePath = (pathname) => some(PUBLIC_SHARE_PREFIXES, (prefix) => startsWith(toLower(pathname), prefix))

// connect-history-api-fallback rewrites only GET. HEAD to a client route would
// miss the SPA shell and 404. Pretend GET for that rewrite, then restore HEAD
// so the static handler sends headers and no body.
const rewriteSpaGet = history()

const spaHistoryFallback = (req, res, next) => {
  if (req.method !== 'HEAD') {
    rewriteSpaGet(req, res, next)
    return
  }
  req.method = 'GET'
  rewriteSpaGet(req, res, (err) => {
    req.method = 'HEAD'
    next(err)
  })
}

const sendJson = (res, body) => {
  res.setHeader('Content-Type', 'application/json')
  res.status(200).send(JSON.stringify(body))
}

export const createApp = ({ staticRoot = 'dist' } = {}) => {
  const app = express()

  app.get('/.well-known/apple-app-site-association', (_req, res) => {
    const body = buildAppleAppSiteAssociation(process.env.APPLE_TEAM_ID ?? '')
    if (!body) {
      res.status(404).end()
      return
    }
    sendJson(res, body)
  })

  app.get('/apple-app-site-association', (_req, res) => {
    const body = buildAppleAppSiteAssociation(process.env.APPLE_TEAM_ID ?? '')
    if (!body) {
      res.status(404).end()
      return
    }
    sendJson(res, body)
  })

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const body = buildAndroidAssetLinks(parseAndroidFingerprintEnv(process.env.ANDROID_SHA256_CERT_FINGERPRINTS))
    if (body.length === 0) {
      res.status(404).end()
      return
    }
    sendJson(res, body)
  })

  app.use((req, res, next) => {
    if (isPublicSharePath(req.path)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    }
    next()
  })

  app.use(spaHistoryFallback)
  app.use('/', express.static(staticRoot))
  return app
}
