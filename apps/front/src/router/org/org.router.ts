import teamRouter from '@/router/org/team/team.router'
import { syncUserToBackend } from '@/hooks/sync.hooks'
import { fetchConvexUserProfile, waitForClerk } from '@/middlewares/auth'
import { getPostAuthLandingPath } from '@/logic/home'
import { REVIEW_ROUTE, reviewKindFromSlug, reviewLocation } from '@/logic/review'
import { REVIEW_KIND } from '@karine/types/catch-up'

const Base = import('@/views/BaseView.vue')
const TasksBase = import('@/views/org/team/task/TasksBase.vue')
const TaskNoSection = import('@/views/org/team/task/TaskNoSection.vue')

const redirectToHome = async (_: unknown, __: unknown, next: (path?: string) => void) => {
  await waitForClerk()
  let syncResult: Awaited<ReturnType<typeof syncUserToBackend>> | null = null
  try {
    syncResult = await syncUserToBackend()
  } catch (error) {
    console.error('Error syncing user data:', error)
  }

  if (syncResult) {
    if (syncResult.teams && syncResult.teams.length > 0) {
      const homePath = getPostAuthLandingPath(syncResult.teams)
      if (homePath) {
        next(homePath)
        return
      }
    }
  }

  try {
    const profile = await fetchConvexUserProfile()
    if (profile?.teams && profile.teams.length > 0) {
      const homePath = getPostAuthLandingPath(profile.teams)
      if (homePath) {
        next(homePath)
        return
      }
    }
  } catch (error) {
    console.error('Error fetching Convex user profile:', error)
  }

  next('/onboarding/create-org')
}

export default [
  {
    path: '',
    beforeEnter: redirectToHome,
    component: () => Base,
  },
  {
    path: ':orgId/home',
    name: 'org-home',
    component: () => import('@/views/org/Home.vue'),
  },
  {
    path: ':orgId/tasks',
    component: () => TasksBase,
    children: [
      {
        path: '',
        redirect: { name: 'org-tasks-inbox' },
      },
      {
        path: 'inbox',
        name: 'org-tasks-inbox',
        component: () => TaskNoSection,
      },
      {
        path: 'shared-inbox',
        name: 'org-tasks-shared-inbox',
        component: () => TaskNoSection,
      },
      {
        path: 'today',
        name: 'org-tasks-today',
        component: () => TaskNoSection,
      },
      {
        path: 'next-7-days',
        name: 'org-tasks-next-seven-days',
        component: () => TaskNoSection,
      },
      {
        path: 'archived',
        name: 'org-tasks-archived',
        component: () => TaskNoSection,
      },
      {
        path: 'completed',
        name: 'org-tasks-completed',
        component: () => TaskNoSection,
      },
      {
        path: 'tags/:tagId',
        name: 'org-tasks-tag',
        component: () => TaskNoSection,
      },
      {
        path: 'inbox/:taskId',
        name: 'org-tasks-inbox-edit-task',
        component: () => TaskNoSection,
      },
      {
        path: 'shared-inbox/:taskId',
        name: 'org-tasks-shared-inbox-edit-task',
        component: () => TaskNoSection,
      },
      {
        path: 'today/:taskId',
        name: 'org-tasks-today-edit-task',
        component: () => TaskNoSection,
      },
      {
        path: 'next-7-days/:taskId',
        name: 'org-tasks-next-seven-days-edit-task',
        component: () => TaskNoSection,
      },
      {
        path: 'archived/:taskId',
        name: 'org-tasks-archived-edit-task',
        component: () => TaskNoSection,
      },
      {
        path: 'completed/:taskId',
        name: 'org-tasks-completed-edit-task',
        component: () => TaskNoSection,
      },
      {
        path: 'tags/:tagId/:taskId',
        name: 'org-tasks-tag-edit-task',
        component: () => TaskNoSection,
      },
    ],
  },
  {
    path: ':orgId/review',
    redirect: (to: { params: Record<string, unknown> }) =>
      reviewLocation(String(to.params.orgId), REVIEW_KIND.startTheDay),
  },
  {
    path: ':orgId/review/:kind',
    name: REVIEW_ROUTE,
    component: () => import('@/views/org/review/ReviewView.vue'),
    beforeEnter: (to: { params: Record<string, unknown> }) =>
      reviewKindFromSlug(to.params.kind) ? true : reviewLocation(String(to.params.orgId), REVIEW_KIND.startTheDay),
  },
  {
    // Links from before the Assistant was removed land on the Org's Home.
    path: ':orgId/assistant/:conversationId?',
    redirect: (to: { params: Record<string, unknown> }) => `/org/${String(to.params.orgId)}/home`,
  },
  {
    path: ':orgId/habits',
    component: () => Base,
    children: [
      {
        path: '',
        name: 'org-habits',
        component: () => import('@/views/org/habitLedger/HabitLedger.vue'),
      },
      // Old links: the ledger was /habits/ledger and a Series Habit was /habits/:taskId.
      { path: 'ledger', redirect: { name: 'org-habits' } },
      { path: ':taskId', redirect: { name: 'org-habits' } },
    ],
  },
  {
    path: ':orgId/teams',
    component: () => Base,
    children: [{ path: '', redirect: { name: 'org-tasks-inbox' } }, ...teamRouter],
  },
]
