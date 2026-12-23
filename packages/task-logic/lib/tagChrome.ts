import { filter, forEach, get, includes, isEmpty, keyBy, map, sortBy, toLower, trim } from 'lodash'
import {
  appendHashFragmentToTitle,
  DEFAULT_TAG_COLOR,
  deriveTagsFromTitle,
  filterTagsByHashPrefix,
  parseHashTokenSpans,
  tagCatalogForNlp,
  type TagCatalogSource,
  type TagTitleEntry,
} from './titleTags'

export type TagPickerSource = TagCatalogSource & {
  color?: string
  teamId?: string
}

export type TagPickerRow = {
  id: string
  title: string
  color: string
}

export type TagChromePorts = {
  createTag: (args: {
    teamId: string
    title: string
    color?: string
  }) => Promise<{ _id?: string; id?: string; title: string } | null | undefined>
}

export type TagChromePresent = {
  alert: (title: string, message: string) => void
}

export type TagChromeCreateSkip = { kind: 'skip' }

export type TagChromeCreateOutcome = TagChromeCreateSkip | { kind: 'created'; tag: { id: string; title: string } }

type TagChromeCreateReady = {
  kind: 'ready'
  title: string
  teamId: string
}

type TagChromeCreateWrite = TagChromeCreateOutcome | { kind: 'alert'; title: 'Error'; message: 'Could not create tag.' }

export type TagChromeView = {
  pickerRows: TagPickerRow[]
  selectedRows: TagPickerRow[]
  canCreate: boolean
}

export type TagChrome = {
  view: (input: {
    tags: TagPickerSource[]
    query: string
    title?: string
    tagIds?: string[]
    teamId: string
  }) => TagChromeView
  pick: (input: { title: string; tagTitle: string; catalog: TagTitleEntry[]; existingTagIds?: string[] }) => {
    title: string
    tagIds: string[]
  }
  create: (input: { query: string; teamId: string; color?: string }) => Promise<TagChromeCreateOutcome>
}

const CREATE_TAG_ALERT_TITLE = 'Error'
const CREATE_TAG_ALERT_MESSAGE = 'Could not create tag.'

const tagIdOf = (tag: TagPickerSource): string => (get(tag, 'id') ?? get(tag, '_id')) as string

function presentTagPickerCatalog(input: { tags: TagPickerSource[]; query: string; title?: string }): TagPickerRow[] {
  const catalog = tagCatalogForNlp(input.tags)
  const matched = filterTagsByHashPrefix(toLower(trim(input.query)), catalog)
  const matchedIds = map(matched, 'id')
  const appliedIds = input.title ? deriveTagsFromTitle(input.title, catalog).tagIds : []
  const rows = map(
    filter(input.tags, (tag) => {
      const id = tagIdOf(tag)
      return includes(matchedIds, id) && !includes(appliedIds, id)
    }),
    (tag) => ({
      id: tagIdOf(tag),
      title: get(tag, 'title') ?? '',
      color: get(tag, 'color') || DEFAULT_TAG_COLOR,
    }),
  )
  return sortBy(rows, (row) => toLower(row.title))
}

function presentSelectedRows(input: { tags: TagPickerSource[]; title?: string; tagIds?: string[] }): TagPickerRow[] {
  const allRows = presentTagPickerCatalog({ tags: input.tags, query: '' })
  const catalog = tagCatalogForNlp(input.tags)
  const derivedIds = input.title ? deriveTagsFromTitle(input.title, catalog).tagIds : []
  const displayIds = !isEmpty(derivedIds) ? derivedIds : (input.tagIds ?? [])
  return filter(allRows, (row) => includes(displayIds, row.id))
}

function presentCreateTag(input: { query: string; teamId: string }): TagChromeCreateSkip | TagChromeCreateReady {
  const title = trim(input.query)
  const teamId = trim(input.teamId)
  if (isEmpty(title) || isEmpty(teamId)) return { kind: 'skip' }
  return { kind: 'ready', title, teamId }
}

async function runCreateTag(
  ports: TagChromePorts,
  input: { query: string; teamId: string; color?: string },
): Promise<TagChromeCreateWrite> {
  const presented = presentCreateTag(input)
  if (presented.kind === 'skip') return presented
  try {
    const created = await ports.createTag({
      teamId: presented.teamId,
      title: presented.title,
      ...(input.color ? { color: input.color } : {}),
    })
    const id = get(created, '_id') ?? get(created, 'id')
    const title = get(created, 'title')
    if (typeof id !== 'string' || isEmpty(id) || typeof title !== 'string' || isEmpty(title)) {
      return { kind: 'skip' }
    }
    return { kind: 'created', tag: { id, title } }
  } catch {
    return {
      kind: 'alert',
      title: CREATE_TAG_ALERT_TITLE,
      message: CREATE_TAG_ALERT_MESSAGE,
    }
  }
}

function presentPickedTag(input: {
  title: string
  tagTitle: string
  catalog: TagTitleEntry[]
  existingTagIds?: string[]
}): { title: string; tagIds: string[] } {
  let title = appendHashFragmentToTitle(input.title, input.tagTitle)
  const byId = keyBy(input.catalog, 'id')
  forEach(input.existingTagIds, (id) => {
    const tag = get(byId, id)
    if (!tag) return
    if (includes(deriveTagsFromTitle(title, input.catalog).tagIds, id)) return
    title = appendHashFragmentToTitle(title, get(tag, 'title') ?? '')
  })
  return { title, tagIds: deriveTagsFromTitle(title, input.catalog).tagIds }
}

export function presentTagIdsSyncFromTitle(input: {
  previousTitle: string
  nextTitle: string
  catalog: TagTitleEntry[]
  previousTagIds: string[]
}): string[] {
  const previousHadHash = !isEmpty(parseHashTokenSpans(input.previousTitle))
  const nextHasHash = !isEmpty(parseHashTokenSpans(input.nextTitle))
  if (!previousHadHash && !nextHasHash) return input.previousTagIds
  return deriveTagsFromTitle(input.nextTitle, input.catalog).tagIds
}

export const createTagChrome = ({
  ports,
  present,
}: {
  ports: TagChromePorts
  present: TagChromePresent
}): TagChrome => ({
  view: (input) => ({
    pickerRows: presentTagPickerCatalog({ tags: input.tags, query: input.query, title: input.title }),
    selectedRows: presentSelectedRows({ tags: input.tags, title: input.title, tagIds: input.tagIds }),
    canCreate: presentCreateTag({ query: input.query, teamId: input.teamId }).kind === 'ready',
  }),
  pick: presentPickedTag,
  create: async (input) => {
    const outcome = await runCreateTag(ports, input)
    if (outcome.kind === 'alert') {
      present.alert(outcome.title, outcome.message)
      return { kind: 'skip' }
    }
    return outcome
  },
})
