import { castArray, compact, get, head, indexOf, trim } from 'lodash'

export const resolvedRouteParam = (value?: string | string[] | null): string => {
  const resolved = trim(head(castArray(value ?? '')) ?? '')
  if (resolved === '' || (resolved.startsWith('[') && resolved.endsWith(']'))) {
    return ''
  }
  return resolved
}

export const resolveOrgIdFromRoute = (rawOrgId?: string | string[] | null, pathname?: string): string => {
  const fromParams = resolvedRouteParam(rawOrgId)
  if (fromParams !== '') {
    return fromParams
  }
  if (!pathname) {
    return ''
  }
  const segments = compact(pathname.split('/'))
  const orgIdx = indexOf(segments, 'org')
  return resolvedRouteParam(get(segments, orgIdx + 1, '') as string)
}
