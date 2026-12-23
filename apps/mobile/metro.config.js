const fs = require('fs')
const path = require('path')
const _ = require('lodash')
const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro')

const config = getDefaultConfig(__dirname)
config.projectRoot = __dirname
const backendPath = path.resolve(__dirname, '../back')
const convexAppPath = path.resolve(__dirname, '../convex')
const workspaceConvexGeneratedPath = path.resolve(convexAppPath, 'convex/_generated')
const backendGeneratedPath = path.resolve(backendPath, 'convex/_generated')
const localGeneratedPath = path.resolve(__dirname, 'convex/_generated')

const convexGeneratedPath = fs.existsSync(workspaceConvexGeneratedPath)
  ? workspaceConvexGeneratedPath
  : fs.existsSync(backendGeneratedPath)
    ? backendGeneratedPath
    : localGeneratedPath

// Watch every Convex output tree that exists. When backend _generated exists we still
// resolve @convex/* there, but tooling or stale imports can touch apps/mobile/convex/_generated;
// omitting it from watchFolders breaks Metro SHA-1 for those paths.
const convexGeneratedWatchDirs = _.compact([
  fs.existsSync(localGeneratedPath) && localGeneratedPath,
  fs.existsSync(backendGeneratedPath) && backendGeneratedPath,
  fs.existsSync(workspaceConvexGeneratedPath) && workspaceConvexGeneratedPath,
])

if (fs.existsSync(backendPath)) {
  // Keep Expo monorepo defaults (workspace node_modules, packages). Replacing them
  // breaks pnpm: symlinks under apps/mobile/node_modules resolve into root .pnpm.
  config.watchFolders = _.uniq([...(config.watchFolders ?? []), backendPath, ...convexGeneratedWatchDirs])
  config.resolver.nodeModulesPaths = _.uniq([
    ...(config.resolver.nodeModulesPaths ?? []),
    path.resolve(__dirname, 'node_modules'),
    path.resolve(backendPath, 'node_modules'),
  ])
} else {
  console.log('No backend found, watching local generated files')
  config.watchFolders = _.uniq([...(config.watchFolders ?? []), ...convexGeneratedWatchDirs])
}

const defaultResolveRequest = config.resolver.resolveRequest

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith('@convex/')) {
    const rest = moduleName.slice('@convex/'.length)
    return {
      type: 'sourceFile',
      filePath: path.resolve(convexGeneratedPath, rest + '.js'),
    }
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform)
  }
  return context.resolveRequest(context, moduleName, platform)
}

const finalConfig = withUniwindConfig(config, {
  cssEntryFile: './global.css',
})

// expo-sqlite's web worker imports wa-sqlite.wasm. Metro 500s the page when wasm
// is not an asset, and Playwright then waits out the whole server timeout.
finalConfig.resolver.assetExts = _.uniq([...(finalConfig.resolver.assetExts ?? []), 'wasm'])

// The same worker needs SharedArrayBuffer, which browsers only expose on a
// cross-origin isolated page. Without these headers the web app dies on the
// first Device copy read.
const defaultEnhanceMiddleware = finalConfig.server?.enhanceMiddleware
finalConfig.server = {
  ...finalConfig.server,
  enhanceMiddleware: (middleware, server) => {
    const enhanced = defaultEnhanceMiddleware ? defaultEnhanceMiddleware(middleware, server) : middleware
    return (req, res, next) => {
      res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless')
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
      return enhanced(req, res, next)
    }
  },
}

// Custom resolveRequest targets can miss lazy SHA-1 bookkeeping; compute hashes eagerly.
finalConfig.watcher = {
  ...finalConfig.watcher,
  unstable_lazySha1: false,
}

module.exports = finalConfig
