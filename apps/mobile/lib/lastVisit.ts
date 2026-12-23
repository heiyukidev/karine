import AsyncStorage from '@react-native-async-storage/async-storage'
import { Effect, Layer } from 'effect'
import { createLastVisit, VisitStore, VisitStoreError } from '@/logic/lastVisit'

const asyncStorageVisitStore = Layer.succeed(VisitStore, {
  get: (key) =>
    Effect.tryPromise({
      try: () => AsyncStorage.getItem(key),
      catch: (error) => new VisitStoreError({ message: String(error) }),
    }),
  set: (key, value) =>
    Effect.tryPromise({
      try: () => AsyncStorage.setItem(key, value),
      catch: (error) => new VisitStoreError({ message: String(error) }),
    }),
})

export const lastVisit = createLastVisit(asyncStorageVisitStore, Date.now())
