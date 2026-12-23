import type { InjectionKey, Ref } from 'vue'

export const fieldControlIdKey: InjectionKey<Ref<string>> = Symbol('fieldControlId')
