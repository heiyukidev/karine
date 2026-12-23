import { includes, startsWith, trim } from 'lodash'

const APP_LINK_HOST = 'app.karine.invalid'

const pathnameAndSearch = (raw: string): { pathname: string; search: string } | null => {
  const input = trim(raw)
  if (!input) return null

  if (includes(input, '://')) {
    try {
      const url = new URL(input)
      if (url.hostname !== APP_LINK_HOST) return null
      return { pathname: url.pathname || '/', search: url.search }
    } catch {
      return null
    }
  }

  const q = input.indexOf('?')
  if (q < 0) {
    return { pathname: input, search: '' }
  }
  return { pathname: input.slice(0, q), search: input.slice(q) }
}

const canonicalizeNestedTaskEdit = (pathname: string): string | null => {
  const tagTask = pathname.match(/^\/org\/([^/]+)\/tasks\/tags\/[^/]+\/([^/]+)\/?$/)
  if (tagTask) {
    return `/org/${tagTask[1]}/task/${tagTask[2]}`
  }

  const listTask = pathname.match(/^\/org\/([^/]+)\/tasks\/[^/]+\/([^/]+)\/?$/)
  if (listTask) {
    return `/org/${listTask[1]}/task/${listTask[2]}`
  }

  const teamTask = pathname.match(/^\/org\/([^/]+)\/teams\/[^/]+\/tasks\/([^/]+)\/?$/)
  if (teamTask) {
    return `/org/${teamTask[1]}/task/${teamTask[2]}`
  }

  return null
}

/** Map an app.karine.invalid Universal / App Link path onto a mobile expo-router path. */
export const mapAppLinkPath = (raw: string): string | null => {
  const parsed = pathnameAndSearch(raw)
  if (!parsed) return null

  let { pathname } = parsed
  const { search } = parsed

  if (!startsWith(pathname, '/org/') && pathname !== '/org') {
    return null
  }

  if (pathname === '/org' || /^\/org\/[^/]+$/.test(pathname)) {
    return `${pathname}${search}`
  }

  // Web's home has no mobile screen, and the Assistant is gone (KRN-1): both open the Org on its Tasks home.
  const homeMatch = pathname.match(/^\/org\/([^/]+)\/(?:home|assistant(?:\/[^/]*)?)\/?$/)
  if (homeMatch) {
    return `/org/${homeMatch[1]}${search}`
  }

  const canonicalTask = canonicalizeNestedTaskEdit(pathname)
  if (canonicalTask) {
    return `${canonicalTask}${search}`
  }

  pathname = pathname.replace(/\/tasks\/next-7-days(\/|$)/, '/tasks/next-seven-days$1')

  return `${pathname}${search}`
}
