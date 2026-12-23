/** The build id file a deploy serves next to `index.html`, written by `buildStamp` in `vite.config.mts`. */
export const VERSION_FILE = 'version.json'

/**
 * Whether a new version of Karine is out: the deployed build differs from the one this tab runs. No answer
 * (offline, a dev server with no version file, an unreadable reply) is no update.
 */
export const isNewBuild = (running: string, deployed: string | undefined): boolean =>
  !!running && !!deployed && deployed !== running

/** The build id the server has now, bypassing every cache; undefined when it can't be read, as offline. */
export const fetchDeployedBuild = async (url: string, fetchFn: typeof fetch = fetch): Promise<string | undefined> => {
  try {
    const response = await fetchFn(url, { cache: 'no-store' })
    if (!response.ok) return undefined
    const body: unknown = await response.json()
    const build = (body as { build?: unknown } | null)?.build
    return typeof build === 'string' ? build : undefined
  } catch {
    return undefined
  }
}
