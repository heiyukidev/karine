import taskRouter from '@/router/org/team/task/task.router'
import tagRouter from '@/router/org/team/tag/tag.router'
import settingsRouter from '@/router/org/team/settings/settings.router'
import profileRouter from '@/router/org/team/profile/profile.router'
const DashboardBase = import('@/views/org/team/dashboard/DashboardBase.vue')
const TasksBase = import('@/views/org/team/task/TasksBase.vue')
const TagsBase = import('@/views/org/team/tag/TagsBase.vue')
const SettingsBase = import('@/views/org/team/settings/SettingsBase.vue')
const ProfileBase = import('@/views/org/team/profile/ProfileBase.vue')
const TaskNoSection = import('@/views/org/team/task/TaskNoSection.vue')

export default [
  {
    path: 'dashboard',
    component: () => DashboardBase,
    children: [
      {
        path: '',
        name: 'dashboard',
        component: () => TaskNoSection,
      },
      {
        path: ':taskId',
        name: 'dashboard-edit-task',
        component: () => TaskNoSection,
      },
    ],
  },
  {
    path: ':teamId/dashboard',
    component: () => DashboardBase,
  },
  {
    path: ':teamId/tasks',
    component: () => TasksBase,
    children: taskRouter,
  },
  {
    path: ':teamId/tags',
    component: () => TagsBase,
    children: tagRouter,
  },
  {
    path: ':teamId/settings',
    component: () => SettingsBase,
    children: settingsRouter,
  },
  {
    path: ':teamId/profile',
    component: () => ProfileBase,
    children: profileRouter,
  },
]
