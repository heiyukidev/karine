/* eslint-disable */
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}
declare module '*.gql' {
  import { documentnode } from 'graphql'

  const value: documentnode
  export = value
}
