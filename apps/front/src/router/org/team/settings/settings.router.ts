const Integrations = import('@/views/org/team/settings/Integrations.vue')
const TeamsSettings = import('@/views/org/team/settings/TeamsSettings.vue')
const McpSettings = import('@/views/org/team/settings/McpSettings.vue')
const AccountManagement = import('@/views/org/team/settings/AccountManagement.vue')
const ContactsSettings = import('@/views/org/team/settings/ContactsSettings.vue')
const DashboardsBase = import('@/views/org/dashboards/DashboardsBase.vue')
const DashboardCreate = import('@/views/org/dashboards/DashboardCreate.vue')
const DashboardEdit = import('@/views/org/dashboards/DashboardEdit.vue')

export default [
  {
    path: 'account',
    name: 'settings-account',
    component: () => AccountManagement,
  },
  {
    path: 'contacts',
    name: 'settings-contacts',
    component: () => ContactsSettings,
  },
  {
    path: '',
    redirect: { name: 'settings-account' },
  },
  {
    path: 'integrations',
    name: 'integrations',
    component: () => Integrations,
  },
  {
    path: 'mcp',
    name: 'settings-mcp',
    component: () => McpSettings,
  },
  {
    path: 'teams',
    name: 'settings-teams',
    component: () => TeamsSettings,
  },
  {
    path: 'dashboards',
    name: 'settings-dashboards',
    component: () => DashboardsBase,
  },
  {
    path: 'dashboards/new',
    name: 'settings-dashboard-create',
    component: () => DashboardCreate,
  },
  {
    path: 'dashboards/:dashboardId/edit',
    name: 'settings-dashboard-edit',
    component: () => DashboardEdit,
  },
]
