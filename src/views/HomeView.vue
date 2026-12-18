<script setup>
import { ref, computed, watch, nextTick, onActivated, onDeactivated } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  Search,
  BellRing,
  Check,
  X,
  Sparkles,
  SlidersHorizontal,
  Calendar,
  ChevronDown,
  List,
  CalendarDays,
  Plus,
  Lock,
  Download,
  Flame,
  ListChecks,
  Trash2,
  Tag,
  FolderPen,
  Wallet,
  Sun,
  Moon
} from 'lucide-vue-next'
import CategoryIcon from '../components/CategoryIcon.vue'
import DatePickerModal from '../components/DatePickerModal.vue'
import SwipeTransactionItem from '../components/SwipeTransactionItem.vue'
import CategoryPickerModal from '../components/CategoryPickerModal.vue'
import { useLedger, showToast } from '../composables/useLedger'
import { useBackClose } from '../composables/useBackClose'
import { usePrivacyLock } from '../composables/usePrivacyLock'
import { useTheme } from '../composables/useTheme'
import {
  exportJsonBackup,
  shouldRemindBackup,
  dismissBackupReminder
} from '../utils/backup'
import {
  formatMoney,
  formatMonthLabel,
  formatDayHeading,
  getCurrentMonthStr,
  getTodayStr,
  shiftMonth
} from '../utils/format'

const emit = defineEmits(['edit-tx', 'add-tx-date', 'go-budget'])

const {
  transactions,
  categories,
  categoryMap,
  totalBudget,
  pendingRecurring,
  confirmPendingRecurring,
  skipPendingRecurring,
  duplicateTransaction,
  deleteTransaction,
  seedDemoData,
  bulkUpdateTransactions,
  bulkDeleteTransactions,
  expenseCategories,
  incomeCategories,
  accountsEnabled,
  accounts,
  accountBalances,
  totalAssets
} = useLedger()

const { enabled: lockEnabled, lockNow } = usePrivacyLock()
const { isDarkTheme, setThemeMode } = useTheme()

// 顶部一键深浅切换：深色显示太阳（切回暖昼），浅色显示月亮（切到暖夜）
function toggleTheme() {
  const next = isDarkTheme.value ? 'light' : 'dark'
  setThemeMode(next)
  showToast(next === 'dark' ? '已切换暖夜模式' : '已切换暖昼模式')
}

const viewMode = ref('list') // 'list' | 'calendar'
const selectedMonth = ref(getCurrentMonthStr())
const selectedDay = ref('') // 列表模式下精准筛选某一天
const calendarActiveDay = ref(getTodayStr()) // 日历模式下当前选中的日期
const rangeStart = ref('')
const rangeEnd = ref('')
const monthPickerOpen = ref(false)
const dayPickerOpen = ref(false)
const rangePickerTarget = ref('') // '' | 'start' | 'end'
const searchKeyword = ref('')
const searchScope = ref('month') // 'month' 仅本月 | 'all' 跨全部历史
const tagFilter = ref('') // 点击标签徽章进入的一键筛选
const multiSelectMode = ref(false) // 批量多选模式
const checkedIds = ref([]) // 多选勾选的账单 id
const filterType = ref('all') // 'all' | 'expense' | 'income'
const filterCategoryId = ref('')
const showFilters = ref(false)
const searchOpen = ref(false)
const searchInputEl = ref(null)
const assetsExpanded = ref(false)

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    nextTick(() => searchInputEl.value?.focus())
  }
}

// 除搜索关键词外的筛选是否生效（用于筛选按钮橙点提示）
const hasFilterConditions = computed(() =>
  Boolean(
    filterType.value !== 'all' ||
      filterCategoryId.value ||
      selectedDay.value ||
      rangeStart.value ||
      rangeEnd.value
  )
)

const monthTransactions = computed(() =>
  transactions.value.filter((tx) => tx.date.startsWith(selectedMonth.value))
)

const monthExpense = computed(() =>
  monthTransactions.value
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + Number(tx.amount), 0)
)

const monthIncome = computed(() =>
  monthTransactions.value
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + Number(tx.amount), 0)
)

const monthBalance = computed(() => monthIncome.value - monthExpense.value)

const budgetPercent = computed(() => {
  if (!totalBudget.value) return 0
  return Math.round((monthExpense.value / totalBudget.value) * 100)
})

const filteredTransactions = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase()
  const useCustomRange = Boolean(rangeStart.value || rangeEnd.value)
  const source = useCustomRange
    ? transactions.value
    : searchScope.value === 'all'
      ? transactions.value
      : monthTransactions.value

  return source.filter((tx) => {
    if (selectedDay.value && tx.date !== selectedDay.value) return false
    if (rangeStart.value && tx.date < rangeStart.value) return false
    if (rangeEnd.value && tx.date > rangeEnd.value) return false
    if (filterType.value !== 'all' && tx.type !== filterType.value) return false
    if (filterCategoryId.value && tx.categoryId !== filterCategoryId.value) return false
    if (tagFilter.value && !(Array.isArray(tx.tags) && tx.tags.includes(tagFilter.value))) {
      return false
    }
    if (kw) {
      const catName = categoryMap.value.get(tx.categoryId)?.name || ''
      const note = tx.note || ''
      const tags = Array.isArray(tx.tags) ? tx.tags.join(' ') : ''
      if (
        !catName.toLowerCase().includes(kw) &&
        !note.toLowerCase().includes(kw) &&
        !tags.toLowerCase().includes(kw)
      ) {
        return false
      }
    }
    return true
  })
})

const selectedDayShort = computed(() => {
  if (!selectedDay.value) return ''
  const [, m, d] = selectedDay.value.split('-').map(Number)
  return `${m}月${d}日`
})

const hasActiveFilter = computed(() =>
  Boolean(
    searchKeyword.value.trim() ||
      filterType.value !== 'all' ||
      filterCategoryId.value ||
      tagFilter.value ||
      selectedDay.value ||
      rangeStart.value ||
      rangeEnd.value
  )
)

const filteredSummary = computed(() => {
  let expense = 0
  let income = 0
  for (const tx of filteredTransactions.value) {
    if (tx.type === 'expense') expense += Number(tx.amount)
    else income += Number(tx.amount)
  }
  return {
    count: filteredTransactions.value.length,
    expense,
    income
  }
})

const defaultDayPickerValue = computed(() => {
  if (selectedDay.value) return selectedDay.value
  return selectedMonth.value === getCurrentMonthStr()
    ? getTodayStr()
    : `${selectedMonth.value}-01`
})

const PAGE_SIZE = 50
const visibleCount = ref(PAGE_SIZE)
const backupBannerHidden = ref(false)

// 提醒去叠罗汉：待入账卡片存在时自动延后防丢失备份提醒，首屏最多出现 1 个提醒区块
const showBackupBanner = computed(
  () =>
    !backupBannerHidden.value &&
    shouldRemindBackup(transactions.value.length) &&
    pendingRecurring.value.length === 0
)

async function handleQuickBackup() {
  await exportJsonBackup()
  backupBannerHidden.value = true
  showToast('JSON 备份已导出到本地')
}

function handleDismissBackup() {
  dismissBackupReminder()
  backupBannerHidden.value = true
}

watch(
  [selectedMonth, searchKeyword, searchScope, filterType, filterCategoryId, tagFilter, selectedDay, rangeStart, rangeEnd],
  () => {
    visibleCount.value = PAGE_SIZE
  }
)

// 连续记账天数：从今天（或昨天）起逐日回推有账单记录的连续天数
const streakDays = computed(() => {
  const dates = new Set(
    transactions.value
      .map((t) => String(t.date || '').trim().slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  )
  if (!dates.size) return 0
  const key = (dt) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
  const cursor = new Date()
  if (!dates.has(key(cursor))) {
    cursor.setDate(cursor.getDate() - 1)
    if (!dates.has(key(cursor))) return 0
  }
  let streak = 0
  while (dates.has(key(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
})

const paginatedTransactions = computed(() =>
  filteredTransactions.value.slice(0, visibleCount.value)
)

const remainingCount = computed(() =>
  Math.max(0, filteredTransactions.value.length - visibleCount.value)
)

const groupedByDay = computed(() => {
  const map = new Map()
  for (const tx of paginatedTransactions.value) {
    if (!map.has(tx.date)) {
      map.set(tx.date, { date: tx.date, items: [], expense: 0, income: 0 })
    }
    const group = map.get(tx.date)
    group.items.push(tx)
    if (tx.type === 'expense') group.expense += Number(tx.amount)
    else group.income += Number(tx.amount)
  }
  return Array.from(map.values())
})

// 日历视图数据
const weekdays = ['日', '一', '二', '三', '四', '五', '六']

const dailyTotalsMap = computed(() => {
  const map = new Map()
  for (const tx of monthTransactions.value) {
    if (!map.has(tx.date)) {
      map.set(tx.date, { expense: 0, income: 0, items: [] })
    }
    const entry = map.get(tx.date)
    entry.items.push(tx)
    if (tx.type === 'expense') entry.expense += Number(tx.amount)
    else entry.income += Number(tx.amount)
  }
  return map
})

const calendarCells = computed(() => {
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const firstDay = new Date(y, m - 1, 1)
  const startWeekday = firstDay.getDay()
  const daysInMonth = new Date(y, m, 0).getDate()
  const today = getTodayStr()

  const cells = []
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ empty: true, key: `e-${i}` })
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const totals = dailyTotalsMap.value.get(dateStr) || { expense: 0, income: 0, items: [] }
    cells.push({
      empty: false,
      key: dateStr,
      day: d,
      dateStr,
      isToday: dateStr === today,
      isActive: dateStr === calendarActiveDay.value,
      expense: totals.expense,
      income: totals.income
    })
  }
  return cells
})

const activeCalendarDayData = computed(() => {
  const d = calendarActiveDay.value
  const entry = dailyTotalsMap.value.get(d)
  return {
    date: d,
    expense: entry?.expense || 0,
    income: entry?.income || 0,
    items: entry?.items || []
  }
})

function formatCompactMoney(val) {
  if (val >= 10000) return `${(val / 10000).toFixed(1)}w`
  if (val >= 1000) return `${Math.round(val)}`
  return val % 1 === 0 ? String(val) : val.toFixed(1)
}

function syncCalendarActiveDay(monthStr) {
  const today = getTodayStr()
  if (today.startsWith(monthStr)) {
    calendarActiveDay.value = today
  } else {
    calendarActiveDay.value = `${monthStr}-01`
  }
}

function prevMonth() {
  selectedMonth.value = shiftMonth(selectedMonth.value, -1)
  selectedDay.value = ''
  syncCalendarActiveDay(selectedMonth.value)
}

function nextMonth() {
  selectedMonth.value = shiftMonth(selectedMonth.value, 1)
  selectedDay.value = ''
  syncCalendarActiveDay(selectedMonth.value)
}

function onSelectMonth(val) {
  selectedMonth.value = val
  selectedDay.value = ''
  syncCalendarActiveDay(val)
}

function onSelectDay(val) {
  selectedDay.value = val
  selectedMonth.value = val.slice(0, 7)
  calendarActiveDay.value = val
  rangeStart.value = ''
  rangeEnd.value = ''
}

function onSelectRangeDate(val) {
  selectedDay.value = ''
  if (rangePickerTarget.value === 'start') {
    rangeStart.value = val
    if (rangeEnd.value && rangeEnd.value < val) rangeEnd.value = val
  } else if (rangePickerTarget.value === 'end') {
    rangeEnd.value = val
    if (rangeStart.value && rangeStart.value > val) rangeStart.value = val
  }
  rangePickerTarget.value = ''
}

function resetFilters() {
  searchKeyword.value = ''
  searchScope.value = 'month'
  filterType.value = 'all'
  filterCategoryId.value = ''
  tagFilter.value = ''
  selectedDay.value = ''
  rangeStart.value = ''
  rangeEnd.value = ''
  searchOpen.value = false
}

// 批量多选

let lastLongPressAt = 0
let lastLongPressId = null

function toggleCheck(id) {
  // 长按进入多选后松手会紧跟一次 click，忽略该次切换避免把刚勾选的条目反选掉
  if (lastLongPressId === id && Date.now() - lastLongPressAt < 350) {
    lastLongPressId = null
    return
  }
  const idx = checkedIds.value.indexOf(id)
  if (idx >= 0) checkedIds.value.splice(idx, 1)
  else checkedIds.value.push(id)
}

function exitMultiSelect() {
  multiSelectMode.value = false
  checkedIds.value = []
}

function switchToCalendar() {
  // 切到日历视图时自动退出多选，避免状态残留
  exitMultiSelect()
  viewMode.value = 'calendar'
  if (!calendarActiveDay.value.startsWith(selectedMonth.value)) syncCalendarActiveDay(selectedMonth.value)
}

// KeepAlive 切走后不拦截其他 Tab 的系统返回键
const isHomeActive = ref(true)
onActivated(() => {
  isHomeActive.value = true
})
onDeactivated(() => {
  isHomeActive.value = false
})

// 系统返回键优先退出多选
useBackClose(
  computed(() => isHomeActive.value && multiSelectMode.value),
  exitMultiSelect
)

function toggleSelectAllVisible() {
  const ids = paginatedTransactions.value.map((t) => t.id)
  const allSelected = ids.every((id) => checkedIds.value.includes(id))
  if (allSelected) {
    checkedIds.value = checkedIds.value.filter((id) => !ids.includes(id))
  } else {
    checkedIds.value = [...new Set([...checkedIds.value, ...ids])]
  }
}

async function handleBulkDelete() {
  const count = await bulkDeleteTransactions([...checkedIds.value], true)
  if (count > 0) exitMultiSelect()
}

async function handleBulkCategory(catId) {
  await bulkUpdateTransactions([...checkedIds.value], { categoryId: catId })
  showToast(`已修改 ${checkedIds.value.length} 笔账单分类`)
  batchCatOpen.value = false
  exitMultiSelect()
}

async function handleBulkTag() {
  const t = batchTagInput.value.trim().replace(/^#/, '').slice(0, 12)
  if (!t) return
  await bulkUpdateTransactions([...checkedIds.value], { tags: [t] })
  showToast(`已为 ${checkedIds.value.length} 笔账单加上 #${t}`)
  batchTagOpen.value = false
  batchTagInput.value = ''
  exitMultiSelect()
}

// 长按条目进入多选模式并勾选该笔
let longPressTimer = null
let longPressFired = false
let longPressStartX = 0
let longPressStartY = 0

// 批量改分类 / 打标签弹层
const batchCatOpen = ref(false)
const batchTagOpen = ref(false)
const batchTagInput = ref('')
// 打标签弹层支持系统返回键关闭
useBackClose(batchTagOpen, () => {
  batchTagOpen.value = false
})

// 批量改分类：按所选账单类型过滤可选分类，禁止跨收支类型
const batchCats = computed(() => {
  const selected = transactions.value.filter((t) => checkedIds.value.includes(t.id))
  const hasIncome = selected.some((t) => t.type === 'income')
  return hasIncome ? incomeCategories.value : expenseCategories.value
})

function openBatchCategory() {
  const selected = transactions.value.filter((t) => checkedIds.value.includes(t.id))
  const hasExpense = selected.some((t) => t.type === 'expense')
  const hasIncome = selected.some((t) => t.type === 'income')
  if (hasExpense && hasIncome) {
    showToast('请分开选择支出和收入账单再改分类')
    return
  }
  batchCatOpen.value = true
}

function onItemTouchStart(id, e) {
  if (!multiSelectMode.value && e.touches?.length === 1) {
    longPressFired = false
    longPressStartX = e.touches[0].clientX
    longPressStartY = e.touches[0].clientY
    longPressTimer = setTimeout(() => {
      longPressTimer = null
      longPressFired = true
      multiSelectMode.value = true
      checkedIds.value = [id]
      lastLongPressAt = Date.now()
      lastLongPressId = id
      if (navigator.vibrate) navigator.vibrate(30)
    }, 550)
  }
}

function onItemTouchMove(e) {
  if (!longPressTimer || !e?.touches?.length) return
  // 10px 容差：吸收指腹自然抖动，只有明确上下滚动或左滑才取消长按
  const dx = Math.abs(e.touches[0].clientX - longPressStartX)
  const dy = Math.abs(e.touches[0].clientY - longPressStartY)
  if (dx > 10 || dy > 10) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

function onItemTouchEnd() {
  if (longPressTimer) clearTimeout(longPressTimer)
  longPressTimer = null
  // 长按触发后松手才产生 click，把忽略窗口的起点刷新到松手时刻（兼容长按后继续按住）
  if (longPressFired) {
    lastLongPressAt = Date.now()
    longPressFired = false
  }
}
</script>

<template>
  <div class="px-4 pt-4 pb-6 space-y-4">
    <!-- 顶部品牌与月份选择 -->
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2 flex-wrap">
          <h1 class="text-lg font-bold tracking-tight text-[#3D352E] whitespace-nowrap">暖账手账</h1>
          <button
            v-if="lockEnabled"
            type="button"
            class="w-7 h-7 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] text-[#D97757] flex items-center justify-center active:scale-95 transition shrink-0"
            title="立即锁定手账"
            @click="lockNow"
          >
            <Lock :size="13" />
          </button>
          <button
            type="button"
            class="w-7 h-7 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] text-[#D97757] flex items-center justify-center active:scale-95 transition shrink-0"
            :title="isDarkTheme ? '切换暖昼模式' : '切换暖夜模式'"
            @click="toggleTheme"
          >
            <Sun v-if="isDarkTheme" :size="13" />
            <Moon v-else :size="13" />
          </button>
          <div
            v-if="streakDays > 0"
            class="px-2.5 py-1 rounded-full bg-[#FCEEE8] text-[#D97757] text-[10px] font-semibold inline-flex items-center gap-1 num-font shrink-0 whitespace-nowrap"
            title="连续记账天数"
          >
            <Flame :size="12" />
            连记 {{ streakDays }} 天
          </div>
        </div>
        <p class="text-[11px] text-[#9A8B7E] mt-0.5 truncate">本地离线 · 轻盈记录每一天</p>
      </div>

      <div class="inline-flex items-center gap-0.5 bg-[#FFFDF9] border border-[#EDE4D8] rounded-full px-1 py-1 shadow-2xs shrink-0">
        <button
          class="w-6 h-6 rounded-full flex items-center justify-center text-[#7A6C60] active:bg-[#F3ECE2] shrink-0"
          @click="prevMonth"
          aria-label="上个月"
        >
          <ChevronLeft :size="15" />
        </button>
        <button
          class="inline-flex items-center gap-0.5 text-xs font-semibold text-[#3D352E] px-1 py-0.5 rounded-full active:bg-[#F3ECE2] num-font whitespace-nowrap"
          @click="monthPickerOpen = true"
        >
          <span>{{ formatMonthLabel(selectedMonth) }}</span>
          <ChevronDown :size="13" class="text-[#9A8B7E] shrink-0" />
        </button>
        <button
          class="w-6 h-6 rounded-full flex items-center justify-center text-[#7A6C60] active:bg-[#F3ECE2] shrink-0"
          @click="nextMonth"
          aria-label="下个月"
        >
          <ChevronRight :size="15" />
        </button>
      </div>
    </div>

    <!-- 月度收支手账概览卡片 -->
    <div
      class="relative overflow-hidden rounded-[26px] p-5 bg-gradient-to-br from-[#E99070] via-[#DF7959] to-[#CE6344] text-[#FFFDF9] shadow-[0_14px_30px_-10px_rgba(214,110,79,0.45)]"
    >
      <div class="pointer-events-none absolute -top-10 -right-10 w-36 h-36 rounded-full bg-white/12 blur-xl" />
      <div class="pointer-events-none absolute -bottom-12 -left-8 w-32 h-32 rounded-full bg-[#FFE2C6]/15 blur-xl" />

      <div class="relative z-10">
        <div class="flex items-center justify-between text-xs text-[#FFFDF9]/85">
          <span class="font-medium tracking-wide">本月总支出</span>
          <button
            class="px-2.5 py-0.5 rounded-full bg-white/18 hover:bg-white/25 backdrop-blur-xs text-[11px] font-medium transition active:scale-95"
            @click="emit('go-budget')"
          >
            {{ totalBudget > 0 ? `预算已用 ${budgetPercent}%` : '设置月预算 →' }}
          </button>
        </div>

        <div class="text-[32px] leading-tight font-bold tracking-tight num-font mt-1 mb-4">
          <span class="text-xl font-semibold mr-0.5 opacity-90">¥</span>{{ formatMoney(monthExpense) }}
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <div class="rounded-2xl bg-white/14 backdrop-blur-xs px-3 py-2">
            <div class="text-[11px] text-white/75">本月收入</div>
            <div class="text-sm font-bold num-font mt-0.5">¥{{ formatMoney(monthIncome) }}</div>
          </div>
          <div class="rounded-2xl bg-white/14 backdrop-blur-xs px-3 py-2">
            <div class="text-[11px] text-white/75">本月结余</div>
            <div class="text-sm font-bold num-font mt-0.5">
              {{ monthBalance >= 0 ? '¥' : '-¥' }}{{ formatMoney(Math.abs(monthBalance)) }}
            </div>
          </div>
        </div>

        <div v-if="totalBudget > 0" class="mt-3 space-y-1">
          <div class="h-1.5 w-full rounded-full bg-black/15 overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-300"
              :class="budgetPercent > 100 ? 'bg-[#FFE082]' : 'bg-white'"
              :style="{ width: `${Math.min(budgetPercent, 100)}%` }"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- 资产总览胶囊（启用多账户后显示，默认单行收起，点击展开各账户） -->
    <div v-if="accountsEnabled && accounts.length" class="journal-card rounded-[22px] overflow-hidden">
      <button
        type="button"
        class="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 active:scale-[0.99] transition"
        @click="assetsExpanded = !assetsExpanded"
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <Wallet :size="14" class="text-[#D97757] shrink-0" />
          <span class="text-xs font-medium text-[#5B4F45] whitespace-nowrap">总资产</span>
          <span
            class="text-sm font-bold num-font truncate"
            :class="totalAssets >= 0 ? 'text-[#3D352E]' : 'text-[#D95D5D]'"
          >
            {{ totalAssets >= 0 ? '¥' : '-¥' }}{{ formatMoney(Math.abs(totalAssets)) }}
          </span>
        </div>
        <span class="inline-flex items-center gap-0.5 text-[11px] text-[#9A8B7E] shrink-0 whitespace-nowrap">
          {{ accounts.length }} 个账户
          <ChevronDown
            :size="13"
            class="transition-transform"
            :class="assetsExpanded ? 'rotate-180' : ''"
          />
        </span>
      </button>
      <div
        v-if="assetsExpanded"
        class="px-3.5 pb-3 flex items-center gap-2 overflow-x-auto no-scrollbar"
      >
        <div
          v-for="a in accounts"
          :key="a.id"
          class="shrink-0 px-3 py-1.5 rounded-2xl bg-[#FAF5EE] min-w-[92px]"
        >
          <div class="text-[10px] text-[#9A8B7E] truncate">{{ a.name }}</div>
          <div class="text-xs font-semibold num-font text-[#3D352E] mt-0.5">
            ¥{{ formatMoney(accountBalances.get(a.id) || 0) }}
          </div>
        </div>
      </div>
    </div>

    <!-- 定期防丢失备份温柔提醒 -->
    <div
      v-if="showBackupBanner"
      class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#EEF5FA] border border-[#D4E4F2] text-xs"
    >
      <div class="flex items-center gap-2 min-w-0 text-[#406080]">
        <Download :size="15" class="shrink-0 text-[#5B84B1]" />
        <span class="truncate">已积累 {{ transactions.length }} 笔账单，建议定期导出 JSON 防丢失</span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          class="px-2.5 py-1 rounded-full bg-[#5B84B1] text-white text-[11px] font-semibold active:scale-95"
          @click="handleQuickBackup"
        >
          立即备份
        </button>
        <button
          class="w-6 h-6 rounded-full text-[#7C96B0] flex items-center justify-center"
          aria-label="稍后提醒"
          @click="handleDismissBackup"
        >
          <X :size="13" />
        </button>
      </div>
    </div>

    <!-- 待入账提醒卡片（周期账单） -->
    <div
      v-if="pendingRecurring.length"
      class="rounded-[22px] p-3.5 bg-[#FFF8EB] border border-[#F2DFBA] space-y-2.5"
    >
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-[#9C6B25]">
          <BellRing :size="14" class="text-[#C7923E]" />
          <span>待入账提醒（{{ pendingRecurring.length }} 笔）</span>
        </div>
        <span class="text-[11px] text-[#B3884B]">确认后再记入账单</span>
      </div>

      <div
        v-for="rule in pendingRecurring"
        :key="rule.id"
        class="flex items-center justify-between gap-2 bg-[#FFFDF9] rounded-2xl px-3 py-2.5 border border-[#F3E6CC]"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <CategoryIcon
            :icon="categoryMap.get(rule.categoryId)?.icon"
            :color="categoryMap.get(rule.categoryId)?.color"
            :bg="categoryMap.get(rule.categoryId)?.bg"
            size="sm"
          />
          <div class="min-w-0">
            <div class="text-xs font-semibold text-[#3D352E] truncate">{{ rule.name }}</div>
            <div class="text-[11px] text-[#8C7E72] num-font">
              {{ rule.dueDate }} ·
              <span :class="rule.type === 'expense' ? 'text-[#D95D5D]' : 'text-[#529471]'">
                {{ rule.type === 'expense' ? '-' : '+' }}¥{{ formatMoney(rule.amount) }}
              </span>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <button
            class="w-7 h-7 rounded-full bg-[#F3ECE2] text-[#8C7E72] flex items-center justify-center active:scale-95"
            title="跳过本月"
            @click="skipPendingRecurring(rule)"
          >
            <X :size="14" />
          </button>
          <button
            class="px-2.5 h-7 rounded-full bg-[#D97757] text-white text-[11px] font-medium inline-flex items-center gap-1 active:scale-95"
            @click="confirmPendingRecurring(rule)"
          >
            <Check :size="13" />
            入账
          </button>
        </div>
      </div>
    </div>

    <!-- 列表 / 日历视图切换 -->
    <div class="flex items-center justify-between gap-2">
      <div class="inline-flex p-1 rounded-full journal-segment shrink-0">
        <button
          class="px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
          :class="viewMode === 'list' ? 'bg-[#FFFDF9] text-[#3D352E] shadow-2xs' : 'text-[#8C7E72]'"
          @click="viewMode = 'list'"
        >
          <List :size="13" />
          账单列表
        </button>
        <button
          class="px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
          :class="viewMode === 'calendar' ? 'bg-[#FFFDF9] text-[#3D352E] shadow-2xs' : 'text-[#8C7E72]'"
          @click="switchToCalendar"
        >
          <CalendarDays :size="13" />
          收支日历
        </button>
      </div>

      <!-- 右侧紧凑工具入口：列表模式下搜索 / 筛选 / 批量；多选态显示已选笔数与「完成」 -->
      <div v-if="viewMode === 'list'" class="flex items-center gap-1.5 shrink-0">
        <template v-if="multiSelectMode">
          <span class="text-[11px] font-semibold text-[#D97757] num-font whitespace-nowrap">
            已选 {{ checkedIds.length }} 笔
          </span>
          <button
            class="px-2.5 py-1 rounded-full bg-[#D97757] text-white text-[11px] font-semibold active:scale-95 transition whitespace-nowrap"
            @click="exitMultiSelect"
          >
            完成
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            class="w-8 h-8 rounded-full border flex items-center justify-center active:scale-95 transition shrink-0"
            :class="
              searchOpen || searchKeyword
                ? 'bg-[#FCEEE8] border-[#E8B8A6] text-[#D97757]'
                : 'bg-[#FFFDF9] border-[#EDE4D8] text-[#7A6C60]'
            "
            title="搜索账单"
            @click="toggleSearch"
          >
            <Search :size="14" />
          </button>
          <button
            type="button"
            class="relative w-8 h-8 rounded-full border flex items-center justify-center active:scale-95 transition shrink-0"
            :class="
              showFilters || hasFilterConditions
                ? 'bg-[#FCEEE8] border-[#E8B8A6] text-[#D97757]'
                : 'bg-[#FFFDF9] border-[#EDE4D8] text-[#7A6C60]'
            "
            title="筛选账单"
            @click="showFilters = !showFilters"
          >
            <SlidersHorizontal :size="14" />
            <span
              v-if="hasFilterConditions"
              class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#D97757] border border-[#FFFDF9]"
            />
          </button>
          <button
            v-if="filteredTransactions.length > 0"
            type="button"
            class="w-8 h-8 rounded-full border bg-[#FFFDF9] border-[#EDE4D8] text-[#7A6C60] flex items-center justify-center active:scale-95 transition shrink-0"
            title="批量多选"
            @click="multiSelectMode = true"
          >
            <ListChecks :size="14" />
          </button>
        </template>
      </div>
    </div>

    <!-- ============ 模式一：账单列表 ============ -->
    <template v-if="viewMode === 'list'">
      <!-- 搜索与筛选 -->
      <div class="space-y-2">
        <!-- 搜索框默认收起，点击工具栏 🔍 后展开并自动聚焦 -->
        <Transition name="search-slide">
          <div
            v-if="searchOpen || searchKeyword"
            class="flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#FFFDF9] border border-[#EDE4D8]"
          >
            <Search :size="15" class="text-[#A09183] shrink-0" />
            <input
              ref="searchInputEl"
              v-model="searchKeyword"
              type="text"
              :placeholder="searchScope === 'all' ? '搜索全部历史账单...' : '搜索本月备注或分类...'"
              class="w-full min-w-0 bg-transparent text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none"
            />
            <!-- 搜索范围切换：本月 / 全部历史 -->
            <button
              v-if="searchKeyword"
              type="button"
              class="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold transition active:scale-95"
              :class="searchScope === 'all' ? 'bg-[#D97757] text-white' : 'bg-[#F3ECE2] text-[#7A6C60]'"
              @click="searchScope = searchScope === 'month' ? 'all' : 'month'"
            >
              {{ searchScope === 'all' ? '全部' : '本月' }}
            </button>
            <button v-if="searchKeyword" class="text-[#A09183] shrink-0" @click="searchKeyword = ''">
              <X :size="14" />
            </button>
          </div>
        </Transition>

        <div v-if="showFilters" class="journal-card rounded-2xl p-3 space-y-2.5">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1.5">
              <button
                v-for="opt in [
                  { val: 'all', label: '全部' },
                  { val: 'expense', label: '仅支出' },
                  { val: 'income', label: '仅收入' }
                ]"
                :key="opt.val"
                class="px-2.5 py-1 rounded-full text-xs transition"
                :class="
                  filterType === opt.val
                    ? 'bg-[#D97757] text-white font-medium'
                    : 'bg-[#F3ECE2] text-[#7A6C60]'
                "
                @click="filterType = opt.val"
              >
                {{ opt.label }}
              </button>
            </div>
            <button
              v-if="hasActiveFilter"
              class="text-[11px] text-[#D97757]"
              @click="resetFilters"
            >
              重置
            </button>
          </div>

          <!-- 单日筛选（手账日历弹窗） -->
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FAF5EE] border text-[11px] num-font transition"
              :class="selectedDay ? 'border-[#E8B8A6] text-[#D97757] font-medium' : 'border-[#EDE3D6] text-[#9A8B7E]'"
              @click="dayPickerOpen = true"
            >
              <Calendar :size="12" />
              <span>{{ selectedDay ? selectedDayShort : '按单日筛选' }}</span>
            </button>
            <button
              v-if="selectedDay"
              type="button"
              class="shrink-0 px-2 py-1.5 text-[11px] text-[#7A6C60]"
              @click="selectedDay = ''"
            >
              清除
            </button>
          </div>

          <!-- 日期区间筛选（手账日历弹窗） -->
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FAF5EE] border text-[11px] num-font transition"
              :class="rangeStart ? 'border-[#E8B8A6] text-[#D97757] font-medium' : 'border-[#EDE3D6] text-[#9A8B7E]'"
              @click="rangePickerTarget = 'start'"
            >
              <Calendar :size="12" />
              <span>{{ rangeStart || '开始日期' }}</span>
            </button>
            <span class="text-xs text-[#9A8B7E]">至</span>
            <button
              type="button"
              class="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FAF5EE] border text-[11px] num-font transition"
              :class="rangeEnd ? 'border-[#E8B8A6] text-[#D97757] font-medium' : 'border-[#EDE3D6] text-[#9A8B7E]'"
              @click="rangePickerTarget = 'end'"
            >
              <Calendar :size="12" />
              <span>{{ rangeEnd || '结束日期' }}</span>
            </button>
          </div>

          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              class="shrink-0 px-2.5 py-1 rounded-full text-[11px]"
              :class="filterCategoryId === '' ? 'bg-[#3D352E] text-white' : 'bg-[#F5EFE6] text-[#7A6C60]'"
              @click="filterCategoryId = ''"
            >
              全部分类
            </button>
            <button
              v-for="cat in categories"
              :key="cat.id"
              class="shrink-0 px-2.5 py-1 rounded-full text-[11px]"
              :class="filterCategoryId === cat.id ? 'bg-[#3D352E] text-white' : 'bg-[#F5EFE6] text-[#7A6C60]'"
              @click="filterCategoryId = cat.id"
            >
              {{ cat.name }}
            </button>
          </div>
        </div>

        <!-- 筛选结果小计条（启用搜索、分类、单日或区间筛选时自动出现） -->
        <div
          v-if="hasActiveFilter"
          class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#FFF6EA] border border-[#F0DFC2] text-[11px] text-[#7A5B32]"
        >
          <div class="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 num-font">
            <span class="font-semibold">筛选 {{ filteredSummary.count }} 笔</span>
            <span v-if="filteredSummary.expense > 0" class="text-[#D95D5D]">
              支 ¥{{ formatMoney(filteredSummary.expense) }}
            </span>
            <span v-if="filteredSummary.income > 0" class="text-[#529471]">
              收 ¥{{ formatMoney(filteredSummary.income) }}
            </span>
            <button
              v-if="tagFilter"
              class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FCEEE8] text-[#D97757] font-medium active:scale-95"
              title="点击取消标签筛选"
              @click="tagFilter = ''"
            >
              #{{ tagFilter }}
              <X :size="10" />
            </button>
          </div>
          <button
            class="shrink-0 font-semibold text-[#D97757] underline underline-offset-2"
            @click="resetFilters"
          >
            清空
          </button>
        </div>
      </div>

      <!-- 按日分组明细列表 -->
      <div v-if="groupedByDay.length" class="space-y-3">
        <div
          v-for="group in groupedByDay"
          :key="group.date"
          class="journal-card rounded-[22px] overflow-hidden"
        >
          <div class="flex items-center justify-between px-4 py-2.5 bg-[#FAF5EE]/80 border-b border-[#F2E9DD] text-[11px] text-[#8C7E72]">
            <span class="font-medium text-[#6B5D52]">{{ formatDayHeading(group.date) }}</span>
            <div class="flex items-center gap-2.5 num-font">
              <span v-if="group.expense > 0">支 {{ formatMoney(group.expense) }}</span>
              <span v-if="group.income > 0">收 {{ formatMoney(group.income) }}</span>
            </div>
          </div>

          <div class="divide-y divide-[#F4ECE1]">
            <div
              v-for="tx in group.items"
              :key="tx.id"
              @touchstart="onItemTouchStart(tx.id, $event)"
              @touchmove="onItemTouchMove"
              @touchend="onItemTouchEnd"
              @touchcancel="onItemTouchEnd"
            >
              <SwipeTransactionItem
                :tx="tx"
                :category="categoryMap.get(tx.categoryId)"
                :multi-select-mode="multiSelectMode"
                :checked="checkedIds.includes(tx.id)"
                @edit="(t) => emit('edit-tx', t)"
                @duplicate="duplicateTransaction"
                @delete="(id) => deleteTransaction(id, true)"
                @tag-click="(t) => (tagFilter = t)"
                @toggle-check="toggleCheck"
              />
            </div>
          </div>
        </div>

        <!-- 万级账单分页加载按钮 -->
        <button
          v-if="remainingCount > 0"
          type="button"
          class="w-full py-2.5 rounded-2xl bg-[#FFFDF9] border border-[#EDE4D8] text-xs font-semibold text-[#7A6C60] active:bg-[#F5EFE6] transition num-font"
          @click="visibleCount += PAGE_SIZE"
        >
          加载更多账单（还有 {{ remainingCount }} 笔）
        </button>
      </div>

      <!-- 空状态 -->
      <div v-else class="journal-card rounded-[24px] px-6 py-10 text-center space-y-3">
        <div class="w-12 h-12 rounded-2xl bg-[#FCEEE8] text-[#D97757] mx-auto flex items-center justify-center">
          <Sparkles :size="22" />
        </div>
        <div>
          <p class="text-sm font-semibold text-[#3D352E]">
            {{ transactions.length ? '当前筛选条件下没有账单' : '本月还没有记账记录' }}
          </p>
          <p class="text-xs text-[#9A8B7E] mt-1">
            点击底部中间的「+」号，开始记录你的第一笔暖心手账
          </p>
        </div>

        <button
          v-if="!transactions.length"
          class="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FCEEE8] text-[#D97757] text-xs font-semibold active:scale-95 transition"
          @click="seedDemoData"
        >
          <Sparkles :size="14" />
          载入示例账单体验一下
        </button>
      </div>

      <!-- 列表底部操作提示（不占顶部空间） -->
      <p v-if="filteredTransactions.length" class="text-center text-[10px] text-[#B9AB9D] py-1">
        左滑可再记或删除 · 长按可快速多选
      </p>

      <!-- 批量操作条（多选模式下出现） -->
      <div
        v-if="multiSelectMode"
        class="sticky bottom-0 z-40 flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-[#FFFDF9] border border-[#E8D5C5] shadow-[0_-8px_24px_-12px_rgba(92,68,46,0.3)] safe-bottom"
      >
        <button
          class="px-2.5 py-2 rounded-xl bg-[#F3ECE2] text-[11px] font-semibold text-[#6B5D52] active:scale-95 transition shrink-0"
          @click="toggleSelectAllVisible"
        >
          全选本页
        </button>
        <button
          :disabled="!checkedIds.length"
          class="flex-1 py-2 rounded-xl bg-[#FCEEE8] text-[11px] font-semibold text-[#D97757] inline-flex items-center justify-center gap-1 active:scale-95 transition disabled:opacity-40"
          @click="openBatchCategory"
        >
          <FolderPen :size="13" />
          改分类
        </button>
        <button
          :disabled="!checkedIds.length"
          class="flex-1 py-2 rounded-xl bg-[#FCEEE8] text-[11px] font-semibold text-[#C7923E] inline-flex items-center justify-center gap-1 active:scale-95 transition disabled:opacity-40"
          @click="batchTagOpen = true"
        >
          <Tag :size="13" />
          打标签
        </button>
        <button
          :disabled="!checkedIds.length"
          class="px-2.5 py-2 rounded-xl bg-[#FDECEC] text-[11px] font-semibold text-[#D95D5D] inline-flex items-center gap-1 active:scale-95 transition disabled:opacity-40"
          @click="handleBulkDelete"
        >
          <Trash2 :size="13" />
          删除
        </button>
      </div>
    </template>

    <!-- ============ 模式二：每日收支日历视图 ============ -->
    <template v-else>
      <div class="journal-card rounded-[24px] p-3.5 space-y-2.5">
        <div class="grid grid-cols-7 text-center text-[11px] font-medium text-[#9A8B7E]">
          <span v-for="w in weekdays" :key="w" class="py-1">{{ w }}</span>
        </div>

        <div class="grid grid-cols-7 gap-1">
          <template v-for="cell in calendarCells" :key="cell.key">
            <div v-if="cell.empty" class="h-14" />
            <button
              v-else
              class="h-14 rounded-2xl px-0.5 py-1 flex flex-col items-center justify-start transition active:scale-95 border"
              :class="
                cell.isActive
                  ? 'bg-[#D97757] text-white border-[#D97757] shadow-xs'
                  : cell.isToday
                    ? 'bg-[#FCEEE8] text-[#D97757] border-[#E8B8A6]'
                    : 'bg-[#FAF7F2]/60 text-[#3D352E] border-transparent hover:bg-[#F3ECE2]'
              "
              @click="calendarActiveDay = cell.dateStr"
            >
              <span class="text-xs font-bold num-font leading-tight">{{ cell.day }}</span>
              <span
                v-if="cell.expense > 0"
                class="text-[9px] leading-tight num-font truncate max-w-full mt-0.5"
                :class="cell.isActive ? 'text-white/95' : 'text-[#D95D5D]'"
              >
                -{{ formatCompactMoney(cell.expense) }}
              </span>
              <span
                v-if="cell.income > 0"
                class="text-[9px] leading-tight num-font truncate max-w-full"
                :class="cell.isActive ? 'text-[#E5F9EC]' : 'text-[#529471]'"
              >
                +{{ formatCompactMoney(cell.income) }}
              </span>
            </button>
          </template>
        </div>
      </div>

      <!-- 当日明细卡片 -->
      <div class="journal-card rounded-[22px] overflow-hidden">
        <div class="flex items-center justify-between px-4 py-2.5 bg-[#FAF5EE]/80 border-b border-[#F2E9DD]">
          <div class="text-xs font-semibold text-[#5B4F45]">
            {{ formatDayHeading(activeCalendarDayData.date) }}
          </div>
          <button
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] text-[#D97757] text-[11px] font-semibold active:scale-95"
            @click="emit('add-tx-date', activeCalendarDayData.date)"
          >
            <Plus :size="12" />
            补记一笔
          </button>
        </div>

        <div v-if="activeCalendarDayData.items.length" class="divide-y divide-[#F4ECE1]">
          <SwipeTransactionItem
            v-for="tx in activeCalendarDayData.items"
            :key="tx.id"
            :tx="tx"
            :category="categoryMap.get(tx.categoryId)"
            @edit="(t) => emit('edit-tx', t)"
            @duplicate="duplicateTransaction"
            @delete="(id) => deleteTransaction(id, true)"
          />
        </div>
        <div v-else class="py-7 text-center text-xs text-[#9A8B7E]">
          这一天还没有记账记录
        </div>
      </div>
    </template>

    <!-- 年月选择器 -->
    <DatePickerModal
      :open="monthPickerOpen"
      mode="month"
      :model-value="selectedMonth"
      title="选择账单月份"
      @select="onSelectMonth"
      @close="monthPickerOpen = false"
    />

    <!-- 按日日历选择器 -->
    <DatePickerModal
      :open="dayPickerOpen"
      mode="day"
      :model-value="defaultDayPickerValue"
      title="按日期查看账单"
      :allow-clear="Boolean(selectedDay)"
      @select="onSelectDay"
      @clear="selectedDay = ''"
      @close="dayPickerOpen = false"
    />

    <!-- 日期区间日历选择器 -->
    <DatePickerModal
      :open="Boolean(rangePickerTarget)"
      mode="day"
      :model-value="rangePickerTarget === 'start' ? rangeStart : rangeEnd"
      :title="rangePickerTarget === 'start' ? '选择开始日期' : '选择结束日期'"
      :allow-clear="Boolean(rangePickerTarget === 'start' ? rangeStart : rangeEnd)"
      @select="onSelectRangeDate"
      @clear="
        rangePickerTarget === 'start' ? (rangeStart = '') : (rangeEnd = '');
        rangePickerTarget = ''
      "
      @close="rangePickerTarget = ''"
    />

    <!-- 批量改分类弹窗 -->
    <CategoryPickerModal
      :open="batchCatOpen"
      :categories="batchCats"
      :model-value="''"
      title="批量修改分类"
      @select="handleBulkCategory"
      @close="batchCatOpen = false"
    />

    <!-- 批量打标签弹层 -->
    <Teleport to="body">
      <div
        v-if="batchTagOpen"
        class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="batchTagOpen = false"
      >
        <div class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden safe-bottom">
          <div class="px-5 pt-5 pb-3 space-y-3">
            <h3 class="text-sm font-bold text-[#3D352E]">为所选 {{ checkedIds.length }} 笔账单打标签</h3>
            <input
              v-model="batchTagInput"
              maxlength="12"
              placeholder="输入标签名（如：旅行 / 报销）"
              class="w-full px-3 py-2.5 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757]"
              @keyup.enter="handleBulkTag"
            />
          </div>
          <div class="flex gap-2 px-5 pb-5">
            <button
              class="flex-1 py-2.5 rounded-2xl bg-[#F3ECE2] text-xs font-semibold text-[#6B5D52] active:scale-95 transition"
              @click="batchTagOpen = false"
            >
              取消
            </button>
            <button
              class="flex-1 py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold active:scale-95 transition"
              @click="handleBulkTag"
            >
              确认
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
