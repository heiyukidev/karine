import { cloneDeep, forEach, get, isArray, isPlainObject, isString, map } from 'lodash'

/**
 * Id paths into an intent and the payload its kind stores: `taskId`, `patch.teamId`, or
 * `create.tagIds[]` for an array of ids. A kind keeps each id at the same path in both, and
 * lists the paths where one may be another entity's Create id.
 */
export type IdRefs = readonly string[]

const pathOf = (ref: string): { keys: string[]; many: boolean } => {
  const many = ref.endsWith('[]')
  return { keys: (many ? ref.slice(0, -2) : ref).split('.'), many }
}

const parsed = (payload: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(payload)
    return isPlainObject(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The ids a stored payload holds at these paths. */
export const refsIn = (payload: string, idRefs: IdRefs): string[] => {
  const record = parsed(payload)
  const ids: string[] = []
  if (!record) return ids
  forEach(idRefs, (ref) => {
    const { keys, many } = pathOf(ref)
    const value: unknown = get(record, keys)
    const values: unknown[] = many ? (isArray(value) ? value : []) : [value]
    forEach(values, (id) => {
      if (isString(id) && id !== '') ids.push(id)
    })
  })
  return ids
}

/** A copy of the record with each id at these paths passed through `to`. Null when none changed. */
export const mapRefs = <T extends object>(record: T, idRefs: IdRefs, to: (id: string) => string): T | null => {
  const next = cloneDeep(record)
  let changed = false
  const swap = (id: unknown): unknown => {
    if (!isString(id) || id === '') return id
    const mapped = to(id)
    if (mapped !== id) changed = true
    return mapped
  }
  forEach(idRefs, (ref) => {
    const { keys, many } = pathOf(ref)
    const parent: unknown = keys.length === 1 ? next : get(next, keys.slice(0, -1))
    if (!isPlainObject(parent)) return
    const holder = parent as Record<string, unknown>
    const key = keys[keys.length - 1] as string
    const value = holder[key]
    if (many && isArray(value)) holder[key] = map(value, swap)
    else if (!many && isString(value)) holder[key] = swap(value)
  })
  return changed ? next : null
}

/** The stored payload with `from` swapped for `to` at these paths. Null when it holds no `from`. */
export const retargetIn = (payload: string, idRefs: IdRefs, from: string, to: string): string | null => {
  const record = parsed(payload)
  if (!record) return null
  const next = mapRefs(record, idRefs, (id) => (id === from ? to : id))
  return next ? JSON.stringify(next) : null
}
