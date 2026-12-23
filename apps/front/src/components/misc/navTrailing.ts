import { get } from 'lodash'
import { Pencil, SquarePlus, Trash2 } from 'lucide-vue-next'
import type { TasksNavRow } from '@karine/task-logic/tasks-frame'

declare const positiveCountBrand: unique symbol
declare const navTrailingBrand: unique symbol

export type PositiveCount = number & { readonly [positiveCountBrand]: true }

type NavTrailingCount = { readonly kind: 'count'; readonly count: PositiveCount } & {
  readonly [navTrailingBrand]: true
}
type NavTrailingSwap = { readonly kind: 'swap'; readonly count: number } & {
  readonly [navTrailingBrand]: true
}
type NavTrailingMenu = { readonly kind: 'menu' } & { readonly [navTrailingBrand]: true }

export type NavTrailing = NavTrailingCount | NavTrailingSwap | NavTrailingMenu

const DEFAULT_MENU_ROW_CLASS =
  'flex items-center gap-2 min-h-11 md:min-h-8 px-2 py-1.5 text-base md:text-sm text-primary rounded-sm cursor-pointer hover:bg-selected data-[highlighted]:bg-selected outline-none' as const

const DANGER_MENU_ROW_CLASS =
  'flex items-center gap-2 min-h-11 md:min-h-8 px-2 py-1.5 text-base md:text-sm text-danger rounded-sm cursor-pointer hover:bg-danger/15 data-[highlighted]:bg-danger/15 outline-none' as const

const ADD_TASK_ICON = SquarePlus
const EDIT_ICON = Pencil
const DELETE_ICON = Trash2

type DefaultMenuRowClass = typeof DEFAULT_MENU_ROW_CLASS
type DangerMenuRowClass = typeof DANGER_MENU_ROW_CLASS

type PresentedAddTask<Team> = {
  readonly kind: 'add-task'
  readonly teamId: string
  readonly label: 'Add task'
  readonly icon: typeof ADD_TASK_ICON
  readonly rowClass: DefaultMenuRowClass
  readonly team: Team
}

type PresentedEditList<Team> = {
  readonly kind: 'edit-list'
  readonly teamId: string
  readonly label: 'Edit list'
  readonly icon: typeof EDIT_ICON
  readonly rowClass: DefaultMenuRowClass
  readonly team: Team
}

type PresentedDeleteList<Team> = {
  readonly kind: 'delete-list'
  readonly teamId: string
  readonly label: 'Delete list'
  readonly icon: typeof DELETE_ICON
  readonly rowClass: DangerMenuRowClass
  readonly team: Team
}

type PresentedEditFilter<Filter> = {
  readonly kind: 'edit-filter'
  readonly filterId: string
  readonly label: 'Edit filter'
  readonly icon: typeof EDIT_ICON
  readonly rowClass: DefaultMenuRowClass
  readonly filter: Filter
}

type PresentedDeleteFilter<Filter> = {
  readonly kind: 'delete-filter'
  readonly filterId: string
  readonly label: 'Delete filter'
  readonly icon: typeof DELETE_ICON
  readonly rowClass: DangerMenuRowClass
  readonly filter: Filter
}

type PresentedEditTag<Tag> = {
  readonly kind: 'edit-tag'
  readonly tagId: string
  readonly label: 'Edit tag'
  readonly icon: typeof EDIT_ICON
  readonly rowClass: DefaultMenuRowClass
  readonly tag: Tag
}

type PresentedDeleteTag<Tag> = {
  readonly kind: 'delete-tag'
  readonly tagId: string
  readonly label: 'Delete tag'
  readonly icon: typeof DELETE_ICON
  readonly rowClass: DangerMenuRowClass
  readonly tag: Tag
}

export type PresentedNavItem<Team, Filter, Tag> =
  | PresentedAddTask<Team>
  | PresentedEditList<Team>
  | PresentedDeleteList<Team>
  | PresentedEditFilter<Filter>
  | PresentedDeleteFilter<Filter>
  | PresentedEditTag<Tag>
  | PresentedDeleteTag<Tag>

export type PresentedNavMenu<Team, Filter, Tag> =
  | {
      readonly triggerLabel: 'Open Inbox actions' | 'Open Today actions' | 'Open Next 7 days actions'
      readonly items: readonly [PresentedAddTask<Team>]
    }
  | {
      readonly triggerLabel: 'Open list actions'
      readonly items: readonly [PresentedAddTask<Team>, PresentedEditList<Team>, PresentedDeleteList<Team>]
    }
  | {
      readonly triggerLabel: 'Open filter actions'
      readonly items: readonly [PresentedEditFilter<Filter>, PresentedDeleteFilter<Filter>]
    }
  | {
      readonly triggerLabel: 'Open tag actions'
      readonly items: readonly [PresentedEditTag<Tag>, PresentedDeleteTag<Tag>]
    }

export type PresentedTasksNavRow<Team, Filter, Tag> =
  | { readonly trailing: NavTrailingCount | null; readonly menu: null }
  | { readonly trailing: NavTrailingSwap; readonly menu: PresentedNavMenu<Team, Filter, Tag> }

export type NavEntityLookup<Team, Filter, Tag> = {
  readonly team: (teamId: string) => Team | undefined
  readonly filter: (filterId: string) => Filter | undefined
  readonly tag: (tagId: string) => Tag | undefined
}

const shownCount = (row: TasksNavRow): number => {
  if (get(row, ['badge', 'kind']) !== 'count') return 0
  const count = get(row, ['badge', 'count'])
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return 0
  return count
}

const countFace = (count: number): NavTrailingCount | null =>
  count > 0 ? ({ kind: 'count', count } as NavTrailingCount) : null

/** A plain count on a row with no menu; none for zero. */
export const navCountTrailing = (count: number | undefined): NavTrailing | null => countFace(count ?? 0)

const swapFace = (count: number): NavTrailingSwap => ({ kind: 'swap', count }) as NavTrailingSwap

const closedPresentation = <Team, Filter, Tag>(count: number): PresentedTasksNavRow<Team, Filter, Tag> => ({
  menu: null,
  trailing: countFace(count),
})

const addTaskItem = <Team>(teamId: string, team: Team): PresentedAddTask<Team> => ({
  kind: 'add-task',
  teamId,
  label: 'Add task',
  icon: ADD_TASK_ICON,
  rowClass: DEFAULT_MENU_ROW_CLASS,
  team,
})

export function presentTasksNavRow<Team, Filter, Tag>(
  row: TasksNavRow,
  lookup: NavEntityLookup<Team, Filter, Tag>,
): PresentedTasksNavRow<Team, Filter, Tag> {
  const count = shownCount(row)
  if (get(row, 'enabled') !== true || get(row, ['menu', 'kind']) === 'none') {
    return closedPresentation(count)
  }

  switch (row.menu.kind) {
    case 'none':
      return closedPresentation(count)
    case 'add-task': {
      const teamId = get(row.menu, 'teamId')
      const team = lookup.team(teamId)
      if (!team) return closedPresentation(count)
      return {
        trailing: swapFace(count),
        menu: {
          triggerLabel: get(row.menu, 'triggerLabel'),
          items: [addTaskItem(teamId, team)],
        },
      }
    }
    case 'list': {
      const teamId = get(row.menu, 'teamId')
      const team = lookup.team(teamId)
      if (!team) return closedPresentation(count)
      return {
        trailing: swapFace(count),
        menu: {
          triggerLabel: get(row.menu, 'triggerLabel'),
          items: [
            addTaskItem(teamId, team),
            {
              kind: 'edit-list',
              teamId,
              label: 'Edit list',
              icon: EDIT_ICON,
              rowClass: DEFAULT_MENU_ROW_CLASS,
              team,
            },
            {
              kind: 'delete-list',
              teamId,
              label: 'Delete list',
              icon: DELETE_ICON,
              rowClass: DANGER_MENU_ROW_CLASS,
              team,
            },
          ],
        },
      }
    }
    case 'filter': {
      const filterId = get(row.menu, 'filterId')
      const navFilter = lookup.filter(filterId)
      if (!navFilter) return closedPresentation(count)
      return {
        trailing: swapFace(count),
        menu: {
          triggerLabel: get(row.menu, 'triggerLabel'),
          items: [
            {
              kind: 'edit-filter',
              filterId,
              label: 'Edit filter',
              icon: EDIT_ICON,
              rowClass: DEFAULT_MENU_ROW_CLASS,
              filter: navFilter,
            },
            {
              kind: 'delete-filter',
              filterId,
              label: 'Delete filter',
              icon: DELETE_ICON,
              rowClass: DANGER_MENU_ROW_CLASS,
              filter: navFilter,
            },
          ],
        },
      }
    }
    case 'tag': {
      const tagId = get(row.menu, 'tagId')
      const tag = lookup.tag(tagId)
      if (!tag) return closedPresentation(count)
      return {
        trailing: swapFace(count),
        menu: {
          triggerLabel: get(row.menu, 'triggerLabel'),
          items: [
            {
              kind: 'edit-tag',
              tagId,
              label: 'Edit tag',
              icon: EDIT_ICON,
              rowClass: DEFAULT_MENU_ROW_CLASS,
              tag,
            },
            {
              kind: 'delete-tag',
              tagId,
              label: 'Delete tag',
              icon: DELETE_ICON,
              rowClass: DANGER_MENU_ROW_CLASS,
              tag,
            },
          ],
        },
      }
    }
    default: {
      const unreachable: never = row.menu
      return unreachable
    }
  }
}

export const navItemClass = (isActive: boolean, isPlaceholder = false, layout: 'flex' | 'grid' = 'flex') => {
  const base =
    layout === 'grid'
      ? 'mx-2 w-[calc(100%-1rem)] items-center min-h-11 md:min-h-9 rounded-md px-3 py-1.5 text-base md:text-sm text-primary transition-colors duration-fast focus-within:outline-none focus-within:ring-2 focus-within:ring-focus/50'
      : 'mx-2 flex w-[calc(100%-1rem)] items-center gap-2.5 min-h-11 md:min-h-9 rounded-md px-3 py-1.5 text-base md:text-sm text-primary transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/50'
  if (isActive) return `${base} cursor-pointer bg-active`
  if (isPlaceholder) return `${base} text-tertiary cursor-default`
  return `${base} cursor-pointer hover:bg-hover`
}
