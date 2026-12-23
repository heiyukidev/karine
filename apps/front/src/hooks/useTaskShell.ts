import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import { find, get } from 'lodash'
import { useTags } from '@/hooks/tag.hooks'
import { useTeams } from '@/hooks/team.hooks'
import { shellHeading, type ShellHeadingPlace } from '@/logic/taskShell'

const routeParam = (params: object, key: string): string | undefined => {
  const value = get(params, key)
  return typeof value === 'string' && value ? value : undefined
}

export function useTaskShellWide() {
  return useMediaQuery('(min-width: 768px)')
}

export function useShellHeading(place: ShellHeadingPlace) {
  const route = useRoute()
  const wide = useTaskShellWide()
  const { teams } = useTeams()
  const { data: tags } = useTags()

  return computed(() => {
    const routeName = get(route, 'name')
    const tagId = routeParam(route.params, 'tagId')
    const teamId = routeParam(route.params, 'teamId')
    const tag = tagId ? find(tags.value, (item) => get(item, '_id') === tagId || get(item, 'id') === tagId) : undefined
    const team = teamId
      ? find(teams.value, (item) => get(item, '_id') === teamId || get(item, 'id') === teamId)
      : undefined

    return shellHeading({
      routeName: typeof routeName === 'string' ? routeName : undefined,
      place,
      wide: wide.value,
      tagName: get(tag, 'title'),
      teamName: get(team, 'name'),
    })
  })
}
