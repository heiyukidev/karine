import { defineStore } from 'pinia'
import { type Tag } from '@/types/Tag'
import { TagStatus } from '@karine/types'

export interface Filters {
  title: string | undefined
  status: TagStatus
}

export interface TagsStoreState {
  tags: Tag[]
  filters: Filters
  isLoading: boolean
}

export const useTagsStore = defineStore('tags', {
  state: (): TagsStoreState => ({
    tags: [],
    isLoading: false,
    filters: {
      title: '',
      status: TagStatus.active,
    },
  }),
  actions: {
    updateTagsFilters(params: Partial<Filters>): void {
      this.filters = { ...this.filters, ...params }
    },
  },
})
