import React, { useMemo, useCallback } from 'react'
import { View, ScrollView, Pressable } from 'react-native'
import {
  Inbox,
  Sun,
  CalendarDays,
  List,
  Plus,
  Pencil,
  Trash2,
  LayoutGrid,
  Archive,
  CheckCheck,
  MoreVertical,
  Repeat,
  Share2,
  Bell,
  CloudOff,
  Settings,
} from 'lucide-react-native'
import * as DropdownMenu from '@rn-primitives/dropdown-menu'
import { useRouter, useGlobalSearchParams, usePathname } from 'expo-router'
import { filter, find, get, head, map } from 'lodash'

import { useDidNotSaveMark } from '@/hooks/useTaskDidNotSaveMark'
import { jumpToOrgTab } from '@/logic/orgEntry'

import {
  getManageFiltersEditRoute,
  getManageFiltersNewRoute,
  getManageListsEditRoute,
  getManageListsNewRoute,
  getManageTagsEditRoute,
  getManageTagsNewRoute,
  getTaskListRoute,
  resolveTasksDrawerSelectedList,
  type TaskListContext,
} from '@/logic/routes'
import {
  buildTasksDrawerPlanningNavItems,
  planTasksDrawerPlanningNavigate,
  tasksDrawerNavButtonA11y,
  type TasksDrawerPlanningNavId,
  type TasksDrawerPlanningNavItem,
} from '@/logic/tasksDrawerNav'
import { createTasksDrawerDeleteChrome, isTasksDrawerSelectedList } from '@karine/task-logic/tasks-drawer-chrome'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { showToast } from '@/components/ui/toast'

import { Text } from '@/components/ui/text'
import { useDrawerTeams, useDeleteTeam, type ConvexTeam } from '@/hooks/team'
import { useDrawerTags, useDeleteTag, type ConvexTag } from '@/hooks/tags'
import { useDashboards, useDeleteDashboard, type ConvexDashboard } from '@/hooks/dashboards'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { cn } from '@/lib/utils'
import { colors } from '@/lib/design-tokens'
import { ICON_SIZE_SM, ICON_SIZE_XS } from '@/lib/constants'
import { leaveRoute } from '@/logic/leaveRoute'

interface ContextualSidebarProps {
  onCloseSidebar?: () => void
}

const ACTIVE_COLOR = colors.text
const INACTIVE_COLOR = colors.textSecondary

const NAV_ITEM_BASE = 'mx-2 flex-row items-center gap-2.5 min-h-11 px-3 py-1.5 rounded-md'

const navItemStyle = (isActive: boolean) => (isActive ? { backgroundColor: colors.surfaceActive } : undefined)

const NAV_LABEL = 'text-base text-primary'

const PLANNING_NAV_ICONS: Record<TasksDrawerPlanningNavId, React.ElementType> = {
  sharedInbox: Share2,
  today: Sun,
  next7Days: CalendarDays,
  catchUp: Bell,
  habits: Repeat,
}

const NavItem = ({
  icon: Icon,
  label,
  isActive,
  onPress,
}: {
  icon: React.ElementType
  label: string
  isActive: boolean
  onPress: () => void
}) => (
  <Pressable
    className={NAV_ITEM_BASE}
    style={navItemStyle(isActive)}
    onPress={onPress}
    {...tasksDrawerNavButtonA11y(label)}
  >
    <Icon size={ICON_SIZE_SM} strokeWidth={1.75} color={isActive ? ACTIVE_COLOR : INACTIVE_COLOR} />
    <Text className={NAV_LABEL}>{label}</Text>
  </Pressable>
)

const SectionHeader = ({ title, onAdd }: { title: string; onAdd?: () => void }) => (
  <View className="pl-5 pr-3 pb-1 pt-1 flex-row items-center justify-between">
    <Text className="text-xs text-tertiary">{title}</Text>
    {onAdd && (
      <Pressable
        className="flex items-center justify-center min-h-11 min-w-11 rounded-md"
        onPress={onAdd}
        {...tasksDrawerNavButtonA11y(`Add ${title}`)}
      >
        <Plus size={ICON_SIZE_SM} strokeWidth={1.75} color={colors.textTertiary} />
      </Pressable>
    )}
  </View>
)

const Divider = () => <View className="border-t border-line-subtle my-2 mx-4" />

const TeamRow = ({
  team,
  orgId,
  isActive,
  onPress,
  onEdit,
  onDelete,
}: {
  team: ConvexTeam
  orgId: string
  isActive: boolean
  onPress: () => void
  onEdit: () => void
  onDelete: () => void
}) => {
  const didNotSave = useDidNotSaveMark(team._id, orgId)
  return (
    <View style={navItemStyle(isActive)} className={cn(NAV_ITEM_BASE, 'flex-row items-center  pr-14')}>
      <Pressable
        className="flex-1 flex-row items-center gap-2.5"
        onPress={onPress}
        {...tasksDrawerNavButtonA11y(team.name)}
      >
        <List size={ICON_SIZE_SM} strokeWidth={1.75} color={isActive ? ACTIVE_COLOR : INACTIVE_COLOR} />
        {didNotSave ? (
          <View accessibilityLabel="Didn't save" testID={`list-did-not-save-${team._id}`}>
            <CloudOff size={ICON_SIZE_XS} color={colors.warning} />
          </View>
        ) : null}
        <Text className={cn('flex-shrink', NAV_LABEL)} numberOfLines={1}>
          {team.name}
        </Text>
      </Pressable>
      <DropdownMenu.Root className="flex-0">
        <DropdownMenu.Trigger asChild>
          <Pressable {...tasksDrawerNavButtonA11y('More')}>
            <MoreVertical size={ICON_SIZE_SM} strokeWidth={1.75} color={colors.textTertiary} />
          </Pressable>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Overlay className="bg-scrim/30" />
          <DropdownMenu.Content
            className="bg-overlay p-1 rounded-lg border border-line min-w-[160px] z-50"
            sideOffset={6}
            align="end"
          >
            <DropdownMenu.Item
              onPress={onEdit}
              className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-selected"
            >
              <Pencil size={ICON_SIZE_SM} color={colors.text} />
              <Text className="text-primary">Edit list</Text>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onPress={onDelete}
              className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-danger/20"
            >
              <Trash2 size={ICON_SIZE_SM} color={colors.danger} />
              <Text className="text-danger">Delete list</Text>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </View>
  )
}

const FilterRow = ({
  dashboard,
  isActive,
  onPress,
  onEdit,
  onDelete,
}: {
  dashboard: ConvexDashboard
  isActive: boolean
  onPress: () => void
  onEdit: () => void
  onDelete: () => void
}) => (
  <View style={navItemStyle(isActive)} className={cn(NAV_ITEM_BASE, 'flex-row items-center pr-14')}>
    <Pressable
      className="flex-1 flex-row items-center gap-2.5"
      onPress={onPress}
      {...tasksDrawerNavButtonA11y(dashboard.name)}
    >
      <LayoutGrid size={ICON_SIZE_SM} strokeWidth={1.75} color={isActive ? ACTIVE_COLOR : INACTIVE_COLOR} />
      <Text className={cn('flex-shrink', NAV_LABEL)} numberOfLines={1}>
        {dashboard.name}
      </Text>
    </Pressable>
    <DropdownMenu.Root className="flex-0">
      <DropdownMenu.Trigger asChild>
        <Pressable {...tasksDrawerNavButtonA11y('More')}>
          <MoreVertical size={ICON_SIZE_SM} strokeWidth={1.75} color={colors.textTertiary} />
        </Pressable>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Overlay className="bg-scrim/30" />
        <DropdownMenu.Content
          className="bg-overlay p-1 rounded-lg border border-line min-w-[160px] z-50"
          sideOffset={6}
          align="end"
        >
          <DropdownMenu.Item
            onPress={onEdit}
            className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-selected"
          >
            <Pencil size={ICON_SIZE_SM} color={colors.text} />
            <Text className="text-primary">Edit filter</Text>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onPress={onDelete}
            className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-danger/20"
          >
            <Trash2 size={ICON_SIZE_SM} color={colors.danger} />
            <Text className="text-danger">Delete filter</Text>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  </View>
)

const TagRow = ({
  tag,
  orgId,
  isActive,
  onPress,
  onEdit,
  onDelete,
}: {
  tag: ConvexTag
  orgId: string
  isActive: boolean
  onPress: () => void
  onEdit: () => void
  onDelete: () => void
}) => {
  const didNotSave = useDidNotSaveMark(tag._id, orgId)
  return (
    <View style={navItemStyle(isActive)} className={cn(NAV_ITEM_BASE, 'flex-row items-center pr-14')}>
      <Pressable
        className="flex-1 flex-row items-center gap-2.5"
        onPress={onPress}
        {...tasksDrawerNavButtonA11y(tag.title)}
      >
        <View className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tag.color }} />
        {didNotSave ? (
          <View accessibilityLabel="Didn't save" testID={`tag-did-not-save-${tag._id}`}>
            <CloudOff size={ICON_SIZE_XS} color={colors.warning} />
          </View>
        ) : null}
        <Text className={cn('flex-shrink', NAV_LABEL)} numberOfLines={1}>
          {tag.title}
        </Text>
      </Pressable>
      <DropdownMenu.Root className="flex-0">
        <DropdownMenu.Trigger asChild>
          <Pressable {...tasksDrawerNavButtonA11y('More')}>
            <MoreVertical size={ICON_SIZE_SM} strokeWidth={1.75} color={colors.textTertiary} />
          </Pressable>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Overlay className="bg-scrim/30" />
          <DropdownMenu.Content
            className="bg-overlay p-1 rounded-lg border border-line min-w-[160px] z-50"
            sideOffset={6}
            align="end"
          >
            <DropdownMenu.Item
              onPress={onEdit}
              className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-selected"
            >
              <Pencil size={ICON_SIZE_SM} color={colors.text} />
              <Text className="text-primary">Edit tag</Text>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onPress={onDelete}
              className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-danger/20"
            >
              <Trash2 size={ICON_SIZE_SM} color={colors.danger} />
              <Text className="text-danger">Delete tag</Text>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </View>
  )
}

export const ContextualSidebar = ({ onCloseSidebar }: ContextualSidebarProps) => {
  const insets = useSafeAreaInsets()
  const { teams = [] } = useDrawerTeams()
  const { tags } = useDrawerTags()
  const deleteTeam = useDeleteTeam()
  const deleteDashboard = useDeleteDashboard()
  const deleteTag = useDeleteTag()
  const router = useRouter()
  const pathname = usePathname()
  const params = useGlobalSearchParams<{
    teamId?: string
    orgId?: string
    filterId?: string
    tagId?: string
  }>()
  const inboxTeam = useMemo(() => find(teams, (t) => t.isDeletable === false) ?? null, [teams])

  const userTeams = useMemo(() => filter(teams, (t) => t.isDeletable !== false), [teams])

  const orgId = useMemo(
    () => params.orgId ?? inboxTeam?.orgId ?? head(teams)?.orgId ?? '',
    [params.orgId, inboxTeam, teams],
  )

  const { dashboards } = useDashboards(orgId)

  const inboxTeamId = get(inboxTeam, '_id') ?? null
  const firstDashboardId = get(head(dashboards), '_id') ?? null

  const selectedList = useMemo(
    () =>
      resolveTasksDrawerSelectedList({
        pathname,
        params: {
          teamId: get(params, 'teamId'),
          filterId: get(params, 'filterId'),
          tagId: get(params, 'tagId'),
        },
        inboxTeamId,
        firstDashboardId,
      }),
    [pathname, params.teamId, params.filterId, params.tagId, inboxTeamId, firstDashboardId],
  )

  const navigateTo = useCallback(
    (context: TaskListContext) => {
      const route = getTaskListRoute(orgId, context)
      router.replace(route)
      onCloseSidebar?.()
    },
    [router, orgId, onCloseSidebar],
  )

  const planningNavItems = useMemo(() => buildTasksDrawerPlanningNavItems(orgId), [orgId])

  const isPlanningNavActive = useCallback(
    (id: TasksDrawerPlanningNavId) => isTasksDrawerSelectedList(selectedList, { type: 'planning', id }),
    [selectedList],
  )

  const navigatePlanningNav = useCallback(
    (item: TasksDrawerPlanningNavItem) => {
      const plan = planTasksDrawerPlanningNavigate(item)
      if (plan.method === 'replace') {
        router.replace(plan.route)
      } else {
        router.push(plan.route)
      }
      onCloseSidebar?.()
    },
    [onCloseSidebar, router],
  )

  const navigateToArchive = useCallback(() => navigateTo({ type: 'archived' }), [navigateTo])
  const navigateToCompleted = useCallback(() => navigateTo({ type: 'completed' }), [navigateTo])

  const navigateToTeam = useCallback(
    (team: ConvexTeam) => {
      const route = getTaskListRoute(team.orgId, {
        type: 'team',
        teamId: team._id,
      })
      router.replace(route)
      onCloseSidebar?.()
    },
    [router, onCloseSidebar],
  )

  const navigateToInbox = useCallback(() => {
    if (!inboxTeam) return
    navigateToTeam(inboxTeam)
  }, [inboxTeam, navigateToTeam])

  const deleteChrome = useMemo(
    () =>
      createTasksDrawerDeleteChrome({
        present: {
          alert: presentAlert,
          confirm: presentConfirm,
          toast: showToast,
          navigate: (intent) => {
            leaveRoute(router)(intent)
            onCloseSidebar?.()
          },
        },
      }),
    [router, onCloseSidebar],
  )

  const showDividerAfterTopNav = useMemo(
    () => userTeams.length > 0 || dashboards.length > 0 || tags.length > 0,
    [userTeams, dashboards, tags],
  )

  return (
    <ScrollView className="flex-1 bg-sidebar border-r border-line-subtle" style={{ paddingTop: insets.top }}>
      <View className="flex-col py-3">
        <NavItem
          icon={Settings}
          label="Settings"
          isActive={false}
          onPress={() => {
            onCloseSidebar?.()
            jumpToOrgTab('settings')
          }}
        />

        <Divider />

        <View className="pl-5 pr-3 pb-1">
          <Text className="text-xs text-tertiary">Tasks</Text>
        </View>

        <NavItem
          icon={Inbox}
          label="Inbox"
          isActive={
            inboxTeamId ? isTasksDrawerSelectedList(selectedList, { type: 'inbox', teamId: inboxTeamId }) : false
          }
          onPress={navigateToInbox}
        />
        {map(planningNavItems, (item) => (
          <NavItem
            key={item.id}
            icon={PLANNING_NAV_ICONS[item.id]}
            label={item.label}
            isActive={isPlanningNavActive(item.id)}
            onPress={() => navigatePlanningNav(item)}
          />
        ))}

        {showDividerAfterTopNav && <Divider />}

        <SectionHeader title="Lists" onAdd={() => router.push(getManageListsNewRoute(orgId))} />
        {userTeams.length > 0 ? (
          map(userTeams, (team) => (
            <TeamRow
              key={team._id}
              team={team}
              orgId={orgId}
              isActive={isTasksDrawerSelectedList(selectedList, { type: 'list', teamId: team._id })}
              onPress={() => navigateToTeam(team)}
              onEdit={() => router.push(getManageListsEditRoute(orgId, team._id))}
              onDelete={() =>
                void deleteChrome.deleteList({
                  orgId,
                  teamId: team._id,
                  selected: selectedList,
                  inboxTeamId,
                  write: () => deleteTeam({ teamId: team._id }),
                })
              }
            />
          ))
        ) : (
          <Pressable
            className={NAV_ITEM_BASE}
            onPress={() => router.push(getManageListsNewRoute(orgId))}
            {...tasksDrawerNavButtonA11y('No lists yet')}
          >
            <Plus size={ICON_SIZE_SM} strokeWidth={1.75} color={colors.textTertiary} />
            <Text className="text-base text-tertiary">No lists yet</Text>
          </Pressable>
        )}

        {userTeams.length > 0 && <Divider />}

        <SectionHeader title="Filters" onAdd={() => router.push(getManageFiltersNewRoute(orgId))} />
        {dashboards.length > 0 ? (
          map(dashboards, (dashboard) => (
            <FilterRow
              key={dashboard._id}
              dashboard={dashboard}
              isActive={isTasksDrawerSelectedList(selectedList, { type: 'filter', dashboardId: dashboard._id })}
              onPress={() => navigateTo({ type: 'dashboard', filterId: dashboard._id })}
              onEdit={() => router.push(getManageFiltersEditRoute(orgId, dashboard._id))}
              onDelete={() =>
                void deleteChrome.deleteFilter({
                  orgId,
                  dashboardId: dashboard._id,
                  selected: selectedList,
                  inboxTeamId,
                  write: () => deleteDashboard({ dashboardId: dashboard._id }),
                })
              }
            />
          ))
        ) : (
          <Pressable
            className={NAV_ITEM_BASE}
            onPress={() => router.push(getManageFiltersNewRoute(orgId))}
            {...tasksDrawerNavButtonA11y('No filters yet')}
          >
            <Plus size={ICON_SIZE_SM} strokeWidth={1.75} color={colors.textTertiary} />
            <Text className="text-base text-tertiary">No filters yet</Text>
          </Pressable>
        )}

        {tags.length > 0 && (
          <>
            {(userTeams.length > 0 || dashboards.length > 0) && <Divider />}
            <SectionHeader title="Tags" onAdd={() => router.push(getManageTagsNewRoute(orgId))} />
            {map(tags, (tag) => (
              <TagRow
                key={tag._id}
                tag={tag}
                orgId={orgId}
                isActive={isTasksDrawerSelectedList(selectedList, { type: 'tag', tagId: tag._id })}
                onPress={() => navigateTo({ type: 'tag', tagId: tag._id })}
                onEdit={() => router.push(getManageTagsEditRoute(orgId, tag._id))}
                onDelete={() =>
                  void deleteChrome.deleteTag({
                    orgId,
                    tagId: tag._id,
                    selected: selectedList,
                    inboxTeamId,
                    write: () => deleteTag({ tagId: tag._id }),
                  })
                }
              />
            ))}
          </>
        )}

        <Divider />

        <NavItem
          icon={Archive}
          label="Archive"
          isActive={isTasksDrawerSelectedList(selectedList, { type: 'archive' })}
          onPress={navigateToArchive}
        />
        <NavItem
          icon={CheckCheck}
          label="Completed"
          isActive={isTasksDrawerSelectedList(selectedList, { type: 'completed' })}
          onPress={navigateToCompleted}
        />
      </View>
    </ScrollView>
  )
}
