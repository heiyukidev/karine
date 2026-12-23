import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { notify } from '@/lib/toast'

import onboardingRouter from '@/router/onboarding.router'
import orgRouter from '@/router/org/org.router'
const Login = import('@/views/LoginPublic.vue')
const Register = import('@/views/RegisterPublic.vue')
const Base = import('@/views/BaseView.vue')
const OrgBase = import('@/views/org/BaseOrg.vue')
import { checkShouldBeAuthenticated, checkShouldNotBeAuthenticated, redirectToSettings } from '@/middlewares/auth'
import { usePostHog } from '@/hooks/posthog.hooks'
import { oldBoardLinkLocation } from '@/logic/taskEditRoutes'

const routes: Array<RouteRecordRaw> = [
  {
    path: '/p/:token',
    name: 'public-task',
    component: () => import('@/views/PublicTaskView.vue'),
  },
  {
    path: '/l/:token',
    name: 'public-list',
    component: () => import('@/views/PublicListView.vue'),
  },
  {
    path: '/',
    name: 'login',
    component: () => Login,
    beforeEnter: checkShouldNotBeAuthenticated,
  },
  {
    path: '/register',
    name: 'register',
    component: () => Register,
    beforeEnter: checkShouldNotBeAuthenticated,
  },
  {
    // Links from before the Assistant was removed land on the signed-in User's Home.
    path: '/:retired(assistant|search|memory)/:rest(.*)*',
    redirect: '/org',
  },
  {
    path: '/settings/contacts/accept',
    name: 'contact-invite-accept',
    component: () => import('@/views/ContactInviteAcceptView.vue'),
    beforeEnter: checkShouldBeAuthenticated,
  },
  {
    path: '/settings',
    name: 'settings-entry',
    // beforeEnter always leaves this route. The component is only here so the record has one.
    component: { render: () => null },
    beforeEnter: redirectToSettings,
  },
  {
    path: '/onboarding',
    component: () => Base,
    children: onboardingRouter,
    beforeEnter: checkShouldBeAuthenticated,
  },
  {
    path: '/org/:orgId/board/:rest(.*)*',
    redirect: (to) => oldBoardLinkLocation(String(to.params.orgId), to.query.task),
  },
  {
    path: '/org',
    component: () => OrgBase,
    children: orgRouter,
    beforeEnter: checkShouldBeAuthenticated,
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: () => {
      // The first URL resolves inside app.use(router), before the notifications host mounts.
      void router.isReady().then(() => notify({ text: "That page doesn't exist.", type: 'error' }))
      return '/org'
    },
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { posthog } = usePostHog()

export default router
