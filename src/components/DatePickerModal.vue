<script setup>
import { ref, computed, watch } from 'vue'
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { getTodayStr, getCurrentMonthStr, toDateStr } from '../utils/format'
import { useBackClose } from '../composables/useBackClose'

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'day' }, // 'day' | 'month'
  modelValue: { type: String, default: '' }, // 'YYYY-MM-DD' or 'YYYY-MM'
  title: { type: String, default: '' },
  allowClear: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'select', 'clear'])

// 原生 App 内打开时，系统返回键优先关闭本弹层
useBackClose(
  computed(() => props.open),
  () => emit('close')
)

const viewYear = ref(new Date().getFullYear())
const viewMonth = ref(new Date().getMonth() + 1) // 1..12

const todayStr = computed(() => getTodayStr())
const currentMonthStr = computed(() => getCurrentMonthStr())

const yesterdayStr = computed(() => {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return toDateStr(d)
})

const dayBeforeYesterdayStr = computed(() => {
  const d = new Date()
  d.setDate(d.getDate() - 2)
  return toDateStr(d)
})

watch(
  () => [props.open, props.modelValue, props.mode],
  ([isOpen, val]) => {
    if (!isOpen) return
    if (val && /^\d{4}-\d{2}/.test(val)) {
      const parts = val.split('-').map(Number)
      viewYear.value = parts[0]
      viewMonth.value = parts[1]
    } else {
      const now = new Date()
      viewYear.value = now.getFullYear()
      viewMonth.value = now.getMonth() + 1
    }
  },
  { immediate: true }
)

const weekdays = ['日', '一', '二', '三', '四', '五', '六']

const calendarCells = computed(() => {
  const firstDay = new Date(viewYear.value, viewMonth.value - 1, 1)
  const startWeekday = firstDay.getDay()
  const daysInMonth = new Date(viewYear.value, viewMonth.value, 0).getDate()

  const cells = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ empty: true, key: `e-${i}` })
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${viewYear.value}-${String(viewMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    cells.push({
      empty: false,
      key: dateStr,
      day: d,
      dateStr,
      isToday: dateStr === todayStr.value,
      isSelected: dateStr === props.modelValue
    })
  }
  return cells
})

function prevMonth() {
  if (viewMonth.value === 1) {
    viewYear.value -= 1
    viewMonth.value = 12
  } else {
    viewMonth.value -= 1
  }
}

function nextMonth() {
  if (viewMonth.value === 12) {
    viewYear.value += 1
    viewMonth.value = 1
  } else {
    viewMonth.value += 1
  }
}

function selectDay(dateStr) {
  emit('select', dateStr)
  emit('close')
}

function selectMonth(m) {
  const val = `${viewYear.value}-${String(m).padStart(2, '0')}`
  emit('select', val)
  emit('close')
}

function handleClear() {
  emit('clear')
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open"
        class="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="emit('close')"
      >
        <div
          class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden safe-bottom"
        >
          <!-- 头部 -->
          <div class="flex items-center justify-between px-4 py-3.5 border-b border-[#EFE6DA]">
            <h3 class="text-sm font-bold text-[#3D352E]">
              {{ title || (mode === 'month' ? '选择月份' : '选择日期') }}
            </h3>
            <div class="flex items-center gap-2">
              <button
                v-if="allowClear && modelValue"
                class="px-2.5 py-1 rounded-full bg-[#F3ECE2] text-[11px] font-medium text-[#7A6C60]"
                @click="handleClear"
              >
                查看整月
              </button>
              <button
                class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center"
                @click="emit('close')"
                aria-label="关闭"
              >
                <X :size="16" />
              </button>
            </div>
          </div>

          <!-- 模式一：年月选择 -->
          <div v-if="mode === 'month'" class="p-4 space-y-4">
            <div class="flex items-center justify-between px-2">
              <button
                class="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] flex items-center justify-center text-[#7A6C60] active:scale-95"
                @click="viewYear -= 1"
              >
                <ChevronLeft :size="16" />
              </button>
              <span class="text-base font-bold text-[#3D352E] num-font">{{ viewYear }}年</span>
              <button
                class="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] flex items-center justify-center text-[#7A6C60] active:scale-95"
                @click="viewYear += 1"
              >
                <ChevronRight :size="16" />
              </button>
            </div>

            <div class="grid grid-cols-4 gap-2">
              <button
                v-for="m in 12"
                :key="m"
                class="py-2.5 rounded-2xl text-xs font-semibold transition active:scale-95 num-font"
                :class="
                  modelValue === `${viewYear}-${String(m).padStart(2, '0')}`
                    ? 'bg-[#D97757] text-white shadow-sm'
                    : currentMonthStr === `${viewYear}-${String(m).padStart(2, '0')}`
                      ? 'bg-[#FCEEE8] text-[#D97757] border border-[#E8B8A6]'
                      : 'bg-[#FFFDF9] text-[#4F443B] border border-[#EFE6DA]'
                "
                @click="selectMonth(m)"
              >
                {{ m }}月
              </button>
            </div>

            <div class="flex justify-center pt-1">
              <button
                class="px-4 py-1.5 rounded-full bg-[#EFE7DC] text-xs font-medium text-[#5B4F45] active:scale-95"
                @click="
                  emit('select', currentMonthStr);
                  emit('close')
                "
              >
                回到本月
              </button>
            </div>
          </div>

          <!-- 模式二：具体日期日历 -->
          <div v-else class="p-4 space-y-3">
            <!-- 快捷日期按钮 -->
            <div class="flex items-center gap-2">
              <button
                v-for="shortcut in [
                  { label: '今天', val: todayStr },
                  { label: '昨天', val: yesterdayStr },
                  { label: '前天', val: dayBeforeYesterdayStr }
                ]"
                :key="shortcut.label"
                class="flex-1 py-1.5 rounded-xl text-xs font-medium transition active:scale-95"
                :class="
                  modelValue === shortcut.val
                    ? 'bg-[#D97757] text-white'
                    : 'bg-[#FFFDF9] border border-[#EDE4D8] text-[#5B4F45]'
                "
                @click="selectDay(shortcut.val)"
              >
                {{ shortcut.label }}
              </button>
            </div>

            <!-- 年月切换栏 -->
            <div class="flex items-center justify-between px-1">
              <button
                class="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] flex items-center justify-center text-[#7A6C60] active:scale-95"
                @click="prevMonth"
              >
                <ChevronLeft :size="16" />
              </button>
              <span class="text-sm font-bold text-[#3D352E] num-font">
                {{ viewYear }}年{{ viewMonth }}月
              </span>
              <button
                class="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] flex items-center justify-center text-[#7A6C60] active:scale-95"
                @click="nextMonth"
              >
                <ChevronRight :size="16" />
              </button>
            </div>

            <!-- 星期表头 -->
            <div class="grid grid-cols-7 text-center text-[11px] font-medium text-[#9A8B7E]">
              <span v-for="w in weekdays" :key="w" class="py-1">{{ w }}</span>
            </div>

            <!-- 日期格子 -->
            <div class="grid grid-cols-7 gap-1">
              <template v-for="cell in calendarCells" :key="cell.key">
                <div v-if="cell.empty" class="h-9" />
                <button
                  v-else
                  class="h-9 rounded-xl text-xs font-semibold flex flex-col items-center justify-center transition active:scale-95 num-font relative"
                  :class="
                    cell.isSelected
                      ? 'bg-[#D97757] text-white shadow-sm'
                      : cell.isToday
                        ? 'bg-[#FCEEE8] text-[#D97757] border border-[#E8B8A6]'
                        : 'text-[#3D352E] hover:bg-[#F3ECE2]'
                  "
                  @click="selectDay(cell.dateStr)"
                >
                  <span>{{ cell.day }}</span>
                  <span
                    v-if="cell.isToday && !cell.isSelected"
                    class="w-1 h-1 rounded-full bg-[#D97757] absolute bottom-1"
                  />
                </button>
              </template>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.18s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
