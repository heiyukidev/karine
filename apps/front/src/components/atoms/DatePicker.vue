<script setup lang="ts">
import {
  DatePickerArrow,
  DatePickerCalendar,
  DatePickerCell,
  DatePickerCellTrigger,
  DatePickerContent,
  DatePickerField,
  DatePickerGrid,
  DatePickerGridBody,
  DatePickerGridHead,
  DatePickerGridRow,
  DatePickerHeadCell,
  DatePickerHeader,
  DatePickerHeading,
  DatePickerInput,
  DatePickerNext,
  DatePickerPrev,
  DatePickerRoot,
  DatePickerTrigger,
} from 'reka-ui'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import type { CalendarDate } from '@internationalized/date'
import ButtonIcon from './ButtonIcon.vue'
import Field from '@/components/forms/Field.vue'
import { fieldTriggerClass } from '@/components/forms/input-classes'
import { computed, ref, watch, withDefaults } from 'vue'
import { calendarDateToDate, dateToCalendarDate } from './taskEditInputValues'

const value = defineModel<Date | null>({ default: null })
const calendarValue = computed({
  get: () => dateToCalendarDate(value.value),
  set: (next: CalendarDate | null) => {
    value.value = calendarDateToDate(next, value.value)
  },
})

const emit = defineEmits<{
  (event: 'blur'): void
}>()

const props = withDefaults(
  defineProps<{
    id: string
    label?: string
    placeholder?: string
    disabled?: boolean
    labelVariant?: 'default' | 'section'
  }>(),
  {
    labelVariant: 'section',
  },
)

const isOpen = ref(false)

watch(isOpen, (newVal: boolean) => {
  if (!newVal) {
    emit('blur')
  }
})
</script>

<template>
  <Field :label="label" :html-for="id" :variant="props.labelVariant">
    <DatePickerRoot v-model="calendarValue" :id="id" :disabled="disabled" v-model:open="isOpen">
      <DatePickerField
        v-slot="{ segments }"
        :class="[fieldTriggerClass, 'w-36 text-center data-[invalid]:border-danger']"
      >
        <div class="flex flex-1 items-center justify-center h-full min-h-0">
          <template v-for="item in segments" :key="item.part">
            <DatePickerInput v-if="item.part === 'literal'" :part="item.part">
              {{ item.value }}
            </DatePickerInput>
            <DatePickerInput v-else :part="item.part" class="rounded-sm p-0.5 data-[placeholder]:text-primary">
              {{ item.value }}
            </DatePickerInput>
          </template>
        </div>

        <DatePickerTrigger as-child>
          <button
            type="button"
            aria-label="Open date picker"
            class="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-active"
          >
            <Calendar class="w-4 h-4" />
          </button>
        </DatePickerTrigger>
      </DatePickerField>

      <DatePickerContent :side-offset="4" class="rounded-lg bg-overlay">
        <DatePickerArrow class="fill-[rgb(var(--bg-overlay))] stroke-line" />
        <DatePickerCalendar v-slot="{ weekDays, grid }" class="p-3 border rounded-lg shadow-popover">
          <DatePickerHeader class="flex items-center justify-between">
            <DatePickerPrev as-child>
              <ButtonIcon
                ariaLabel="Previous month"
                iconButtonClass="cursor-pointer text-primary bg-transparent hover:bg-selected focus-visible:ring-2 focus-visible:ring-focus"
              >
                <ChevronLeft class="w-4 h-4" />
              </ButtonIcon>
            </DatePickerPrev>

            <DatePickerHeading class="text-primary font-medium" />
            <DatePickerNext as-child>
              <ButtonIcon
                ariaLabel="Next month"
                iconButtonClass="cursor-pointer text-primary bg-transparent hover:bg-selected focus-visible:ring-2 focus-visible:ring-focus"
              >
                <ChevronRight class="w-4 h-4" />
              </ButtonIcon>
            </DatePickerNext>
          </DatePickerHeader>
          <div class="flex flex-col space-y-4 pt-4 sm:flex-row sm:space-x-4 sm:space-y-0">
            <DatePickerGrid
              v-for="month in grid"
              :key="month.value.toString()"
              class="w-full -collapse select-none space-y-1"
            >
              <DatePickerGridHead>
                <DatePickerGridRow class="mb-1 flex w-full justify-between">
                  <DatePickerHeadCell
                    v-for="day in weekDays"
                    :key="day"
                    class="w-11 md:w-8 rounded-md text-xs text-tertiary"
                  >
                    {{ day }}
                  </DatePickerHeadCell>
                </DatePickerGridRow>
              </DatePickerGridHead>
              <DatePickerGridBody>
                <DatePickerGridRow
                  v-for="(weekDates, index) in month.rows"
                  :key="`weekDate-${index}`"
                  class="flex w-full"
                >
                  <DatePickerCell v-for="weekDate in weekDates" :key="weekDate.toString()" :date="weekDate">
                    <DatePickerCellTrigger
                      :day="weekDate"
                      :month="month.value"
                      class="relative flex items-center justify-center rounded-md text-base md:text-sm text-primary w-11 md:w-8 h-11 md:h-8 outline-none hover:bg-selected data-[selected]:bg-accent data-[selected]:text-on-accent data-[outside-view]:text-tertiary data-[unavailable]:pointer-events-none data-[unavailable]:text-tertiary data-[unavailable]:line-through before:absolute before:top-2 before:hidden before:rounded-full before:w-1 before:h-1 before:bg-overlay data-[today]:border-accent data-[today]:border"
                    />
                  </DatePickerCell>
                </DatePickerGridRow>
              </DatePickerGridBody>
            </DatePickerGrid>
          </div>
        </DatePickerCalendar>
      </DatePickerContent>
    </DatePickerRoot>
  </Field>
</template>
