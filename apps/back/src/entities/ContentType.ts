class ContentDataType {
  text?: string

  level?: number

  items?: CheckListItemType[]

  style?: string

  contentString?: string[]
}

export class ContentType {
  data!: ContentDataType

  type!: string
}

export class CheckListItemType {
  text?: string

  checked?: boolean
}

export class CheckListItemTypeInput {
  text?: string

  checked?: boolean
}

class ContentDataTypeInput {
  text?: string

  level?: number

  items?: CheckListItemTypeInput[]

  style?: string

  contentString?: string[]
}

export class ContentTypeInput {
  id?: string

  data!: ContentDataTypeInput

  type!: string
}
