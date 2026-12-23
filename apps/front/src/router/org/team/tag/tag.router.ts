const TagNoSection = import('@/views/org/team/tag/TagNoSection.vue')
import EditTag from '@/views/org/team/tag/EditTag.vue'

export default [
  {
    path: '',
    name: 'tags',
    component: () => TagNoSection,
  },
  {
    path: ':tagId',
    name: 'edit-tag',
    component: EditTag,
  },
]
