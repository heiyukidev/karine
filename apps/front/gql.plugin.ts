const fileRegex: any = /\.gql$/

export default function myPlugin() {
  return {
    name: 'gql-custom-plugin',

    transform(code: string, id: string) {
      if (fileRegex.test(id)) {
        return {
          code: `
          import { gql } from '@apollo/client'
          export default gql\`${code}\``,
        }
      }
    },
  }
}
