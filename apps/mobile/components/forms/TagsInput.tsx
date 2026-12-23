import { useFieldContext } from '@/components/forms/field-context'
import { colors, tagTint } from '@/lib/design-tokens'
import { fieldEmbeddedClass, fieldIconActionClass, fieldTriggerFlexibleClass } from '@/lib/input-styles'
import { useDrawerTags } from '@/hooks/tags'
import { ICON_SIZE_SM } from '@/lib/constants'
import * as DropdownMenu from '@rn-primitives/dropdown-menu'
import { createdId, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { ChevronDown, Plus } from 'lucide-react-native'
import { concat, isEmpty, join, map, trim } from 'lodash'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, Text as RNText, TextInput, View } from 'react-native'
import { cn } from '~/lib/utils'
import { createTagChrome, tagCatalogForNlp } from '@karine/task-logic/title-tags'

import { TAG_ACCENT } from '@/components/tasks/task-form-sheet/styles'

interface TagsInputProps {
  title: string
  tagIds?: string[]
  onApply: (next: { title: string; tagIds: string[] }) => void
  teamId: string
  disabled?: boolean
}

export const TagsInput = ({ title, tagIds = [], onApply, teamId, disabled = false }: TagsInputProps) => {
  const fieldContext = useFieldContext()
  const copy = useOrgDeviceCopy()
  const { tags } = useDrawerTags()
  const [query, setQuery] = useState('')
  const [menuResetKey, setMenuResetKey] = useState(0)
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<DropdownMenu.TriggerRef>(null)

  const chrome = useMemo(
    () =>
      createTagChrome({
        ports: {
          createTag: async (args) => {
            const id = createdId(
              copy.write({
                type: 'createTag',
                teamId: args.teamId,
                title: args.title,
                ...(args.color !== undefined ? { color: args.color } : {}),
              }),
            )
            return id === null ? null : { _id: id, title: args.title }
          },
        },
        present: { alert: Alert.alert },
      }),
    [copy],
  )

  const catalog = useMemo(() => tagCatalogForNlp(tags), [tags])
  const {
    pickerRows,
    selectedRows,
    canCreate: canCreateTag,
  } = useMemo(() => chrome.view({ tags, query, title, tagIds, teamId }), [chrome, query, tagIds, tags, teamId, title])

  const trimmedQuery = trim(query)
  const hasSelectedTags = !isEmpty(selectedRows)
  const selectedTagsSummary = hasSelectedTags ? join(map(selectedRows, 'title'), ', ') : 'None'

  const applyPickedTitle = useCallback(
    (tagTitle: string, extraCatalog = catalog) => {
      onApply(chrome.pick({ title, tagTitle, catalog: extraCatalog, existingTagIds: tagIds }))
      triggerRef.current?.close()
      setQuery('')
    },
    [catalog, chrome, onApply, tagIds, title],
  )

  const handleCreate = useCallback(async () => {
    const outcome = await chrome.create({ query: trimmedQuery, teamId, color: TAG_ACCENT })
    if (outcome.kind !== 'created') return
    applyPickedTitle(outcome.tag.title, concat(catalog, [{ id: outcome.tag.id, title: outcome.tag.title }]))
    setMenuResetKey((k) => k + 1)
  }, [applyPickedTitle, catalog, chrome, teamId, trimmedQuery])

  const openMenu = useCallback(() => triggerRef.current?.open(), [])

  const rowClassName = cn(fieldTriggerFlexibleClass, 'w-full', disabled && 'opacity-[0.55]')

  const searchInputA11yProps = fieldContext?.labelNativeId
    ? {
        accessibilityLabelledBy: fieldContext.labelNativeId,
        accessibilityValue: { text: selectedTagsSummary },
      }
    : { accessibilityLabel: 'Search tags' }

  const leftContent = (
    <View className="flex-1 min-w-0 flex-row items-center">
      {hasSelectedTags ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="flex-1 min-w-0"
          contentContainerClassName="flex-row items-center gap-1 flex-nowrap"
        >
          {map(selectedRows, (item) => (
            <View
              key={item.id}
              className="flex-row items-center gap-1 rounded-md px-1 py-0.5"
              style={{ backgroundColor: tagTint(item.color) }}
            >
              <RNText className="text-sm text-primary">{item.title}</RNText>
            </View>
          ))}
          {!disabled ? (
            <TextInput
              value={query}
              onChangeText={setQuery}
              onFocus={openMenu}
              placeholder="Add tag..."
              placeholderTextColor={colors.textTertiary}
              className={cn(fieldEmbeddedClass, 'flex-1 min-w-0')}
              style={{ minWidth: 48 }}
              {...searchInputA11yProps}
            />
          ) : null}
        </ScrollView>
      ) : disabled ? (
        <RNText className="text-left flex-1 min-w-0 text-base text-tertiary">Tags...</RNText>
      ) : (
        <TextInput
          value={query}
          onChangeText={setQuery}
          onFocus={openMenu}
          placeholder="Tags..."
          placeholderTextColor={colors.textTertiary}
          className={cn(fieldEmbeddedClass, 'flex-1 min-w-0 text-left')}
          {...searchInputA11yProps}
        />
      )}
    </View>
  )

  const chevronColor = disabled ? colors.textTertiary : colors.textSecondary

  const disabledA11yProps = fieldContext?.labelNativeId
    ? {
        accessible: true,
        accessibilityLabelledBy: fieldContext.labelNativeId,
        accessibilityValue: { text: selectedTagsSummary },
      }
    : {
        accessible: true,
        accessibilityLabel: hasSelectedTags ? `Tags, ${selectedTagsSummary}` : 'Tags',
      }

  if (disabled) {
    return (
      <View className={rowClassName} accessibilityState={{ disabled: true }} {...disabledA11yProps}>
        {leftContent}
        <View className={cn(fieldIconActionClass, 'rounded-md')}>
          <ChevronDown size={ICON_SIZE_SM} color={chevronColor} strokeWidth={2} />
        </View>
      </View>
    )
  }

  return (
    <DropdownMenu.Root key={menuResetKey} onOpenChange={setOpen}>
      <View className={rowClassName}>
        {leftContent}
        <DropdownMenu.Trigger ref={triggerRef} asChild>
          <Pressable
            className={cn(fieldIconActionClass, 'rounded-md')}
            accessibilityRole="button"
            accessibilityLabel="Toggle tags list"
            accessibilityState={{ expanded: open }}
          >
            <ChevronDown size={ICON_SIZE_SM} color={chevronColor} strokeWidth={2} />
          </Pressable>
        </DropdownMenu.Trigger>
      </View>
      {/* The app's root portal, not Task edit's Modal host: a Modal would take the keyboard from the search field. */}
      <DropdownMenu.Portal>
        <DropdownMenu.Overlay className="bg-scrim/30" />
        <DropdownMenu.Content
          className="bg-overlay p-1 rounded-lg border border-line min-w-[180px] z-50 max-h-64"
          sideOffset={6}
          align="start"
        >
          {!isEmpty(pickerRows) ? (
            <ScrollView nestedScrollEnabled style={{ maxHeight: 200 }}>
              {map(pickerRows, (tag) => (
                <DropdownMenu.Item
                  key={tag.id}
                  textValue={tag.title}
                  className="px-2 py-1 rounded-md active:bg-selected min-h-11 md:min-h-8 justify-center"
                  onPress={() => applyPickedTitle(tag.title)}
                >
                  <View
                    className="flex-row items-center gap-1 rounded-full px-2 py-0.5 self-start"
                    style={{ backgroundColor: tagTint(tag.color) }}
                  >
                    <RNText className="text-xs font-medium text-primary">{tag.title}</RNText>
                  </View>
                </DropdownMenu.Item>
              ))}
            </ScrollView>
          ) : (
            <RNText className="text-base text-tertiary text-center py-2">No tags found</RNText>
          )}
          {canCreateTag ? (
            <View className="border-t border-line mt-1 pt-1">
              <Pressable
                className="flex-row items-center gap-2 px-2 py-1 min-h-11 md:min-h-8 rounded-md active:bg-selected"
                onPress={handleCreate}
                accessibilityLabel={`Create tag ${trimmedQuery}`}
              >
                <Plus size={ICON_SIZE_SM} color={colors.textSecondary} strokeWidth={2} />
                <RNText className="text-base text-primary">Create tag &quot;{trimmedQuery}&quot;</RNText>
              </Pressable>
            </View>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
