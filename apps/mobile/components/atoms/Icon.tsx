import { icons } from 'lucide-react-native'
import { useResolveClassNames } from 'uniwind'
import { memo } from 'react'
import { get } from 'lodash'

type IconName = keyof typeof icons
type IconProps = { name: IconName; className?: string }

const IconComponent: React.FC<IconProps> = memo(({ name, className }) => {
  const style = useResolveClassNames(className ?? '')
  const LucideIcon = get(icons, name) as (typeof icons)[IconName]

  return (
    <LucideIcon
      color={get(style, 'color') as string | undefined}
      size={get(style, 'width') as number | undefined}
      style={style}
    />
  )
})

IconComponent.displayName = 'IconComponent'

export default IconComponent
