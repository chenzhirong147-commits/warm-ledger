<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, onActivated, onDeactivated, nextTick } from 'vue'
import * as echarts from 'echarts/core'
import { LineChart, PieChart, BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Calendar,
  TrendingUp,
  TrendingDown,
  Sparkles
} from 'lucide-vue-next'
import CategoryIcon from '../components/CategoryIcon.vue'
import DatePickerModal from '../components/DatePickerModal.vue'
import ReportPosterModal from '../components/ReportPosterModal.vue'
import { useLedger } from '../composables/useLedger'
import { useTheme } from '../composables/useTheme'
import {
  formatMoney,
  formatMonthLabel,
  getCurrentMonthStr,
  getDaysInMonth,
  getTodayStr,
  toDateStr,
  shiftMonth
} from '../utils/format'

echarts.use([LineChart, PieChart, BarChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])

// 图表通用动画配置：略缩短入场时间，减少进入统计页的等待感
const CHART_ANIM = { animationDuration: 400, animationDurationUpdate: 250 }

// 移动端高 DPR 屏幕限制在 2 倍，降低 canvas 像素量与首帧渲染耗时
function initChart(el) {
  return echarts.init(el, null, {
    renderer: 'canvas',
    devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2)
  })
}

const emit = defineEmits(['edit-tx'])

const { transactions, categoryMap } = useLedger()
const { isDarkTheme } = useTheme()

// ECharts 画布不感知 CSS 变量，按当前主题返回动态配色
function chartPalette() {
  const dark = isDarkTheme.value
  return {
    tooltipBg: dark ? '#2b2520' : '#FFFDF9',
    tooltipBorder: dark ? '#4a3e34' : '#EDE4D8',
    tooltipText: dark ? '#EFE5D9' : '#3D352E',
    legendText: dark ? '#a3968a' : '#7A6C60',
    axisLine: dark ? '#3d352d' : '#E8DDD0',
    splitLine: dark ? '#2f2822' : '#F3EAE0',
    axisLabel: dark ? '#96887B' : '#9A8B7E',
    pieBorder: dark ? '#26211d' : '#FFFDF9',
    emptyRing: dark ? '#322b25' : '#EFE7DC'
  }
}

const periodMode = ref('month') // 'month' | 'year' | 'custom'
const statMode = ref('expense') // 'expense' | 'income' | 'compare'
const selectedMonth = ref(getCurrentMonthStr())
const selectedYear = ref(new Date().getFullYear())

// 默认自定义区间为近 30 天
const defaultStartDate = (() => {
  const d = new Date()
  d.setDate(d.getDate() - 29)
  return toDateStr(d)
})()
const customStart = ref(defaultStartDate)
const customEnd = ref(getTodayStr())

const expandedCatId = ref('')
const monthPickerOpen = ref(false)
const rangePickerTarget = ref('') // '' | 'start' | 'end'

const lineChartEl = ref(null)
const pieChartEl = ref(null)
const compareChartEl = ref(null)
let lineChart = null
let pieChart = null
let compareChart = null

const periodLabel = computed(() => {
  if (periodMode.value === 'month') return formatMonthLabel(selectedMonth.value)
  if (periodMode.value === 'year') return `${selectedYear.value}年`
  return `${customStart.value.slice(5)} ~ ${customEnd.value.slice(5)}`
})

function prevPeriod() {
  if (periodMode.value === 'month') {
    selectedMonth.value = shiftMonth(selectedMonth.value, -1)
  } else if (periodMode.value === 'year') {
    selectedYear.value -= 1
  }
}

function nextPeriod() {
  if (periodMode.value === 'month') {
    selectedMonth.value = shiftMonth(selectedMonth.value, 1)
  } else if (periodMode.value === 'year') {
    selectedYear.value += 1
  }
}

function onSelectRangeDate(val) {
  if (rangePickerTarget.value === 'start') {
    customStart.value = val
    if (customEnd.value < val) customEnd.value = val
  } else if (rangePickerTarget.value === 'end') {
    customEnd.value = val
    if (customStart.value > val) customStart.value = val
  }
  rangePickerTarget.value = ''
}

// 当前时间段内的全部账单（含支出和收入）
const periodAllTransactions = computed(() => {
  if (periodMode.value === 'month') {
    return transactions.value.filter((tx) => tx.date.startsWith(selectedMonth.value))
  }
  if (periodMode.value === 'year') {
    return transactions.value.filter((tx) => tx.date.startsWith(`${selectedYear.value}-`))
  }
  return transactions.value.filter(
    (tx) => tx.date >= customStart.value && tx.date <= customEnd.value
  )
})

// 上一个对比周期的全部账单（用于环比上月 / 同比去年）
const prevPeriodAllTransactions = computed(() => {
  if (periodMode.value === 'month') {
    const prevM = shiftMonth(selectedMonth.value, -1)
    return transactions.value.filter((tx) => tx.date.startsWith(prevM))
  }
  if (periodMode.value === 'year') {
    return transactions.value.filter((tx) => tx.date.startsWith(`${selectedYear.value - 1}-`))
  }
  return []
})

const periodExpense = computed(() =>
  periodAllTransactions.value
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + Number(tx.amount), 0)
)

const periodIncome = computed(() =>
  periodAllTransactions.value
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + Number(tx.amount), 0)
)

const periodBalance = computed(() => periodIncome.value - periodExpense.value)

const savingsRate = computed(() => {
  if (periodIncome.value <= 0) return null
  return Math.round((periodBalance.value / periodIncome.value) * 100)
})

const scopedTransactions = computed(() => {
  const targetType = statMode.value === 'income' ? 'income' : 'expense'
  return periodAllTransactions.value.filter((tx) => tx.type === targetType)
})

const totalAmount = computed(() =>
  scopedTransactions.value.reduce((sum, tx) => sum + Number(tx.amount), 0)
)

// 环比/同比涨跌
const comparisonMeta = computed(() => {
  if (periodMode.value === 'custom') return null
  const targetType = statMode.value === 'income' ? 'income' : 'expense'
  const prevSum = prevPeriodAllTransactions.value
    .filter((tx) => tx.type === targetType)
    .reduce((sum, tx) => sum + Number(tx.amount), 0)

  const diff = totalAmount.value - prevSum
  const label = periodMode.value === 'month' ? '较上月' : '较去年'
  if (prevSum === 0) {
    if (totalAmount.value === 0) return { label, text: '持平', isUp: false, neutral: true }
    return { label, text: `+¥${formatMoney(totalAmount.value)}`, isUp: true, neutral: false }
  }
  const pct = Math.round((diff / prevSum) * 1000) / 10
  return {
    label,
    text: `${diff >= 0 ? '+' : ''}${pct}%`,
    isUp: diff > 0,
    neutral: diff === 0
  }
})

// 日均 / 月均
const averageMeta = computed(() => {
  if (periodMode.value === 'year') {
    return { label: '月均', value: totalAmount.value / 12 }
  }
  if (periodMode.value === 'month') {
    const todayMonth = getCurrentMonthStr()
    const days =
      selectedMonth.value === todayMonth
        ? Math.max(1, new Date().getDate())
        : getDaysInMonth(selectedMonth.value)
    return { label: '日均', value: totalAmount.value / days }
  }
  const start = new Date(`${customStart.value}T00:00:00`)
  const end = new Date(`${customEnd.value}T00:00:00`)
  const diffDays = Math.max(1, Math.round((end - start) / 86400000) + 1)
  return { label: `日均(${diffDays}天)`, value: totalAmount.value / diffDays }
})

function enumerateDates(startStr, endStr) {
  const result = []
  const cur = new Date(startStr + 'T00:00:00')
  const end = new Date(endStr + 'T00:00:00')
  let guard = 0
  while (cur <= end && guard < 366) {
    result.push(toDateStr(cur))
    cur.setDate(cur.getDate() + 1)
    guard++
  }
  return result
}

const trendSeries = computed(() => {
  if (periodMode.value === 'month') {
    const days = getDaysInMonth(selectedMonth.value)
    const buckets = Array(days).fill(0)
    for (const tx of scopedTransactions.value) {
      const d = Number(tx.date.slice(8, 10))
      if (d >= 1 && d <= days) buckets[d - 1] += Number(tx.amount)
    }
    return {
      labels: buckets.map((_, i) => `${i + 1}日`),
      values: buckets.map((v) => Math.round(v * 100) / 100)
    }
  }
  if (periodMode.value === 'year') {
    const buckets = Array(12).fill(0)
    for (const tx of scopedTransactions.value) {
      const m = Number(tx.date.slice(5, 7))
      if (m >= 1 && m <= 12) buckets[m - 1] += Number(tx.amount)
    }
    return {
      labels: buckets.map((_, i) => `${i + 1}月`),
      values: buckets.map((v) => Math.round(v * 100) / 100)
    }
  }
  const dates = enumerateDates(customStart.value, customEnd.value)
  const dayMap = new Map(dates.map((d) => [d, 0]))
  for (const tx of scopedTransactions.value) {
    if (dayMap.has(tx.date)) dayMap.set(tx.date, dayMap.get(tx.date) + Number(tx.amount))
  }
  return {
    labels: dates.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`),
    values: dates.map((d) => Math.round((dayMap.get(d) || 0) * 100) / 100)
  }
})

// 结余对比数据（月模式：近6个月；年模式：全年12个月；自定义：区间内每日）
const compareBuckets = computed(() => {
  if (periodMode.value === 'month') {
    const months = []
    for (let i = 5; i >= 0; i--) {
      months.push(shiftMonth(selectedMonth.value, -i))
    }
    return months.map((mStr) => {
      let expense = 0
      let income = 0
      for (const tx of transactions.value) {
        if (!tx.date.startsWith(mStr)) continue
        if (tx.type === 'expense') expense += Number(tx.amount)
        else income += Number(tx.amount)
      }
      return {
        key: mStr,
        label: `${Number(mStr.slice(5, 7))}月`,
        fullLabel: formatMonthLabel(mStr),
        expense: Math.round(expense * 100) / 100,
        income: Math.round(income * 100) / 100,
        balance: Math.round((income - expense) * 100) / 100
      }
    })
  }

  if (periodMode.value === 'year') {
    const rows = Array.from({ length: 12 }, (_, i) => {
      const mStr = `${selectedYear.value}-${String(i + 1).padStart(2, '0')}`
      return {
        key: mStr,
        label: `${i + 1}月`,
        fullLabel: `${selectedYear.value}年${i + 1}月`,
        expense: 0,
        income: 0,
        balance: 0
      }
    })
    for (const tx of periodAllTransactions.value) {
      const m = Number(tx.date.slice(5, 7))
      if (m >= 1 && m <= 12) {
        if (tx.type === 'expense') rows[m - 1].expense += Number(tx.amount)
        else rows[m - 1].income += Number(tx.amount)
      }
    }
    return rows.map((r) => ({
      ...r,
      expense: Math.round(r.expense * 100) / 100,
      income: Math.round(r.income * 100) / 100,
      balance: Math.round((r.income - r.expense) * 100) / 100
    }))
  }

  const dates = enumerateDates(customStart.value, customEnd.value)
  const map = new Map(
    dates.map((d) => [
      d,
      {
        key: d,
        label: `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`,
        fullLabel: d,
        expense: 0,
        income: 0,
        balance: 0
      }
    ])
  )
  for (const tx of periodAllTransactions.value) {
    const entry = map.get(tx.date)
    if (!entry) continue
    if (tx.type === 'expense') entry.expense += Number(tx.amount)
    else entry.income += Number(tx.amount)
  }
  return Array.from(map.values()).map((r) => ({
    ...r,
    expense: Math.round(r.expense * 100) / 100,
    income: Math.round(r.income * 100) / 100,
    balance: Math.round((r.income - r.expense) * 100) / 100
  }))
})

const categoryRanking = computed(() => {
  const map = new Map()
  for (const tx of scopedTransactions.value) {
    if (!map.has(tx.categoryId)) {
      map.set(tx.categoryId, { categoryId: tx.categoryId, amount: 0, count: 0, items: [] })
    }
    const entry = map.get(tx.categoryId)
    entry.amount += Number(tx.amount)
    entry.count += 1
    entry.items.push(tx)
  }
  const total = totalAmount.value || 1
  return Array.from(map.values())
    .sort((a, b) => b.amount - a.amount)
    .map((entry) => {
      const cat = categoryMap.value.get(entry.categoryId) || {
        name: '未分类',
        icon: 'more',
        color: '#8C7E72',
        bg: '#F2ECE4'
      }
      return {
        ...entry,
        cat,
        percent: Math.round((entry.amount / total) * 1000) / 10
      }
    })
})

// 标签排行：周期内带标签的账单按标签聚合
const tagRanking = computed(() => {
  const map = new Map()
  for (const tx of scopedTransactions.value) {
    for (const t of Array.isArray(tx.tags) ? tx.tags : []) {
      if (!map.has(t)) map.set(t, { tag: t, expense: 0, income: 0, count: 0 })
      const entry = map.get(t)
      if (tx.type === 'expense') entry.expense += Number(tx.amount)
      else entry.income += Number(tx.amount)
      entry.count++
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.expense + b.income - (a.expense + a.income))
    .slice(0, 12)
})

function disposeCharts() {
  lineChart?.dispose()
  pieChart?.dispose()
  compareChart?.dispose()
  lineChart = null
  pieChart = null
  compareChart = null
}

function renderCharts() {
  const palette = chartPalette()
  if (statMode.value === 'compare') {
    lineChart?.dispose()
    pieChart?.dispose()
    lineChart = null
    pieChart = null

    if (compareChartEl.value) {
      if (!compareChart) compareChart = initChart(compareChartEl.value)
      const buckets = compareBuckets.value
      compareChart.setOption({
        ...CHART_ANIM,
        legend: {
          top: 0,
          textStyle: { color: palette.legendText, fontSize: 11 },
          itemWidth: 10,
          itemHeight: 10
        },
        grid: { top: 32, right: 12, bottom: 24, left: 46 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: palette.tooltipBg,
          borderColor: palette.tooltipBorder,
          textStyle: { color: palette.tooltipText, fontSize: 12 }
        },
        xAxis: {
          type: 'category',
          data: buckets.map((b) => b.label),
          axisLine: { lineStyle: { color: palette.axisLine } },
          axisLabel: { color: palette.axisLabel, fontSize: 10 },
          axisTick: { show: false }
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: palette.splitLine, type: 'dashed' } },
          axisLabel: { color: palette.axisLabel, fontSize: 10 }
        },
        series: [
          {
            name: '收入',
            type: 'bar',
            barMaxWidth: 14,
            itemStyle: { color: '#529471', borderRadius: [4, 4, 0, 0] },
            data: buckets.map((b) => b.income)
          },
          {
            name: '支出',
            type: 'bar',
            barMaxWidth: 14,
            itemStyle: { color: '#D97757', borderRadius: [4, 4, 0, 0] },
            data: buckets.map((b) => b.expense)
          },
          {
            name: '结余',
            type: 'line',
            smooth: 0.3,
            symbolSize: 5,
            itemStyle: { color: '#5B84B1' },
            lineStyle: { width: 2, color: '#5B84B1' },
            data: buckets.map((b) => b.balance)
          }
        ]
      })
    }
    return
  }

  compareChart?.dispose()
  compareChart = null

  const mainColor = statMode.value === 'expense' ? '#D97757' : '#529471'
  const areaTop =
    statMode.value === 'expense' ? 'rgba(217, 119, 87, 0.28)' : 'rgba(82, 148, 113, 0.28)'
  const areaBottom =
    statMode.value === 'expense' ? 'rgba(217, 119, 87, 0.02)' : 'rgba(82, 148, 113, 0.02)'

  if (lineChartEl.value) {
    if (!lineChart) lineChart = initChart(lineChartEl.value)
    lineChart.setOption({
      ...CHART_ANIM,
      grid: { top: 18, right: 12, bottom: 24, left: 42 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
        formatter: (params) => {
          const p = params[0]
          return `${p.axisValue}<br/><b>¥${formatMoney(p.value)}</b>`
        }
      },
      xAxis: {
        type: 'category',
        data: trendSeries.value.labels,
        axisLine: { lineStyle: { color: palette.axisLine } },
        axisLabel: { color: palette.axisLabel, fontSize: 10 },
        axisTick: { show: false }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.splitLine, type: 'dashed' } },
        axisLabel: { color: palette.axisLabel, fontSize: 10 }
      },
      series: [
        {
          type: 'line',
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 5,
          data: trendSeries.value.values,
          itemStyle: { color: mainColor },
          lineStyle: { width: 2.5, color: mainColor },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: areaTop },
              { offset: 1, color: areaBottom }
            ])
          }
        }
      ]
    })
  }

  if (pieChartEl.value) {
    if (!pieChart) pieChart = initChart(pieChartEl.value)
    const pieData = categoryRanking.value.map((r) => ({
      name: r.cat.name,
      value: Math.round(r.amount * 100) / 100,
      itemStyle: { color: r.cat.color }
    }))

    pieChart.setOption({
      ...CHART_ANIM,
      tooltip: {
        trigger: 'item',
        backgroundColor: palette.tooltipBg,
        borderColor: palette.tooltipBorder,
        textStyle: { color: palette.tooltipText, fontSize: 12 },
        formatter: (p) => `${p.name}<br/><b>¥${formatMoney(p.value)}</b> (${p.percent}%)`
      },
      series: [
        {
          type: 'pie',
          radius: ['54%', '80%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 8,
            borderColor: palette.pieBorder,
            borderWidth: 2
          },
          label: { show: false },
          data: pieData.length
            ? pieData
            : [{ name: '暂无数据', value: 1, itemStyle: { color: palette.emptyRing } }]
        }
      ]
    })
  }
}

function handleResize() {
  lineChart?.resize()
  pieChart?.resize()
  compareChart?.resize()
}

// 本页面在 KeepAlive 中缓存：隐藏期间不渲染图表，重新显示时按最新数据重绘
let isActive = true
let activatedOnce = false

onMounted(async () => {
  window.addEventListener('resize', handleResize)
  await nextTick()
  // 先让页面文本与卡片绘制出一帧，再初始化 ECharts，避免首帧整页同时卡住
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (isActive) renderCharts()
    })
  })
})

onActivated(async () => {
  isActive = true
  if (!activatedOnce) {
    activatedOnce = true
    return
  }
  // 从其他 Tab 切回：校正容器尺寸并按最新数据重绘
  await nextTick()
  handleResize()
  renderCharts()
})

onDeactivated(() => {
  isActive = false
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
  disposeCharts()
})

watch(
  [periodMode, statMode, selectedMonth, selectedYear, customStart, customEnd, transactions, isDarkTheme],
  async () => {
    if (!isActive) return
    await nextTick()
    if (!isActive) return
    renderCharts()
  }
)

// ===== 手账总结海报 =====
const posterOpen = ref(false)

function normalizeDateKey(raw) {
  const s = String(raw || '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''
}

function computeActiveStreakDays() {
  const dates = new Set(transactions.value.map((t) => normalizeDateKey(t.date)).filter(Boolean))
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
}

function computePeriodLongestStreak(list) {
  const sorted = Array.from(
    new Set((list || []).map((t) => normalizeDateKey(t.date)).filter(Boolean))
  ).sort()
  if (!sorted.length) return 0
  let best = 1
  let run = 1
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(`${sorted[i - 1]}T00:00:00`)
    const curr = new Date(`${sorted[i]}T00:00:00`)
    const diffDays = Math.round((curr - prev) / 86400000)
    if (diffDays === 1) {
      run++
      if (run > best) best = run
    } else if (diffDays > 1) {
      run = 1
    }
  }
  return best
}

const posterReport = computed(() => {
  const list = periodAllTransactions.value
  const expenseList = list.filter((tx) => tx.type === 'expense')
  const maxTx = expenseList.reduce(
    (m, tx) => (!m || Number(tx.amount) > Number(m.amount) ? tx : m),
    null
  )
  // 海报固定展示支出 Top 3（不受当前 statMode 影响）
  const catAgg = new Map()
  for (const tx of expenseList) {
    const prev = catAgg.get(tx.categoryId) || 0
    catAgg.set(tx.categoryId, prev + Number(tx.amount))
  }
  const topCategories = Array.from(catAgg.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([catId, amount]) => {
      const cat = categoryMap.value.get(catId) || { name: '未分类', color: '#8C7E72' }
      return { name: cat.name, color: cat.color, amount }
    })

  // 当前周期且近两天有记账展示当前连续天数，历史周期或暂未连续时展示周期内最长连记天数
  const isCurrentPeriod =
    (periodMode.value === 'month' && selectedMonth.value === getCurrentMonthStr()) ||
    (periodMode.value === 'year' && Number(selectedYear.value) === new Date().getFullYear())
  const activeStreak = isCurrentPeriod ? computeActiveStreakDays() : 0
  const periodStreak = computePeriodLongestStreak(list)
  const useActive = activeStreak > 0

  return {
    title: periodMode.value === 'year' ? `${selectedYear.value} 年度手账总结` : `${periodLabel.value} 手账总结`,
    periodLabel: periodLabel.value,
    expense: periodExpense.value,
    income: periodIncome.value,
    balance: periodIncome.value - periodExpense.value,
    count: list.length,
    topCategories,
    maxSingle: maxTx ? { amount: maxTx.amount, note: maxTx.note, date: maxTx.date } : null,
    streakLabel: useActive ? '连续记账' : '最长连记',
    streakDays: useActive ? activeStreak : periodStreak
  }
})
</script>

<template>
  <div class="px-4 pt-4 pb-6 space-y-4">
    <!-- 顶部周期控制栏 -->
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <div class="inline-flex p-1 rounded-full journal-segment">
        <button
          v-for="m in [
            { val: 'month', label: '按月' },
            { val: 'year', label: '按年' },
            { val: 'custom', label: '自定义' }
          ]"
          :key="m.val"
          class="px-3 py-1 rounded-full text-xs font-semibold transition"
          :class="periodMode === m.val ? 'bg-[#FFFDF9] text-[#3D352E] shadow-2xs' : 'text-[#8C7E72]'"
          @click="periodMode = m.val"
        >
          {{ m.label }}
        </button>
      </div>

      <div
        v-if="periodMode !== 'custom'"
        class="inline-flex items-center gap-1 bg-[#FFFDF9] border border-[#EDE4D8] rounded-full px-1.5 py-1"
      >
        <button class="w-6 h-6 rounded-full flex items-center justify-center text-[#7A6C60]" @click="prevPeriod">
          <ChevronLeft :size="15" />
        </button>
        <button
          class="inline-flex items-center gap-0.5 text-xs font-semibold text-[#3D352E] px-1 num-font"
          @click="periodMode === 'month' && (monthPickerOpen = true)"
        >
          <span>{{ periodLabel }}</span>
          <ChevronDown v-if="periodMode === 'month'" :size="13" class="text-[#9A8B7E]" />
        </button>
        <button class="w-6 h-6 rounded-full flex items-center justify-center text-[#7A6C60]" @click="nextPeriod">
          <ChevronRight :size="15" />
        </button>
      </div>
    </div>

    <!-- 自定义日期区间选择条 -->
    <div v-if="periodMode === 'custom'" class="journal-card rounded-2xl p-2.5 flex items-center gap-2">
      <button
        type="button"
        class="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs font-medium text-[#3D352E] num-font active:scale-95"
        @click="rangePickerTarget = 'start'"
      >
        <Calendar :size="13" class="text-[#D97757]" />
        <span>{{ customStart }}</span>
      </button>
      <span class="text-xs text-[#9A8B7E]">至</span>
      <button
        type="button"
        class="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs font-medium text-[#3D352E] num-font active:scale-95"
        @click="rangePickerTarget = 'end'"
      >
        <Calendar :size="13" class="text-[#D97757]" />
        <span>{{ customEnd }}</span>
      </button>
    </div>

    <!-- 支出 / 收入 / 结余对比 三段切换 -->
    <div class="grid grid-cols-3 gap-1.5 p-1 rounded-2xl journal-segment">
      <button
        class="py-1.5 rounded-xl text-xs font-semibold transition"
        :class="statMode === 'expense' ? 'bg-[#FFFDF9] text-[#D95D5D] shadow-2xs' : 'text-[#8C7E72]'"
        @click="statMode = 'expense'"
      >
        支出分析
      </button>
      <button
        class="py-1.5 rounded-xl text-xs font-semibold transition"
        :class="statMode === 'income' ? 'bg-[#FFFDF9] text-[#529471] shadow-2xs' : 'text-[#8C7E72]'"
        @click="statMode = 'income'"
      >
        收入分析
      </button>
      <button
        class="py-1.5 rounded-xl text-xs font-semibold transition"
        :class="statMode === 'compare' ? 'bg-[#FFFDF9] text-[#5B84B1] shadow-2xs' : 'text-[#8C7E72]'"
        @click="statMode = 'compare'"
      >
        结余对比
      </button>
    </div>

    <!-- ============ 视图 A：支出 / 收入分析 ============ -->
    <template v-if="statMode !== 'compare'">
      <!-- 核心指标卡（总额 + 环比/同比 + 日均/月均） -->
      <div class="journal-card rounded-[22px] p-4 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs text-[#8C7E72]">
              {{ periodLabel }}{{ statMode === 'expense' ? '总支出' : '总收入' }}
            </div>
            <div
              class="text-2xl font-bold num-font mt-0.5"
              :class="statMode === 'expense' ? 'text-[#D95D5D]' : 'text-[#529471]'"
            >
              ¥{{ formatMoney(totalAmount) }}
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] border border-[#EBC9B8] text-[11px] font-semibold text-[#D97757] active:scale-95 transition whitespace-nowrap"
              @click="posterOpen = true"
            >
              <Sparkles :size="12" />
              海报
            </button>
            <div
              v-if="comparisonMeta"
              class="px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 num-font whitespace-nowrap"
              :class="
                comparisonMeta.neutral
                  ? 'bg-[#F3ECE2] text-[#8C7E72]'
                  : (statMode === 'expense' ? comparisonMeta.isUp : !comparisonMeta.isUp)
                    ? 'bg-[#FDECEC] text-[#D95D5D]'
                    : 'bg-[#E9F5EE] text-[#529471]'
              "
            >
              <TrendingUp v-if="comparisonMeta.isUp" :size="12" />
              <TrendingDown v-else-if="!comparisonMeta.neutral" :size="12" />
              <span>{{ comparisonMeta.label }} {{ comparisonMeta.text }}</span>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-[#F4ECE1] text-xs text-[#8C7E72]">
          <span>共 <b class="text-[#3D352E] num-font">{{ scopedTransactions.length }}</b> 笔</span>
          <span>
            {{ averageMeta.label }}
            <b class="text-[#3D352E] num-font">¥{{ formatMoney(averageMeta.value) }}</b>
          </span>
        </div>
      </div>

      <!-- 趋势折线图 -->
      <div class="journal-card rounded-[22px] p-4">
        <div class="flex items-center justify-between mb-2">
          <h2 class="text-sm font-bold text-[#3D352E]">
            {{ periodMode === 'year' ? '每月趋势' : '每日趋势' }}
          </h2>
          <span class="text-[11px] text-[#9A8B7E]">点击节点可看金额</span>
        </div>
        <div ref="lineChartEl" class="w-full h-44" />
      </div>

      <!-- 分类占比环形图 -->
      <div class="journal-card rounded-[22px] p-4">
        <h2 class="text-sm font-bold text-[#3D352E] mb-2">分类占比</h2>
        <div class="relative">
          <div ref="pieChartEl" class="w-full h-48" />
          <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span class="text-[11px] text-[#9A8B7E]">共 {{ scopedTransactions.length }} 笔</span>
            <span class="text-sm font-bold text-[#3D352E] num-font mt-0.5">
              ¥{{ formatMoney(totalAmount) }}
            </span>
          </div>
        </div>
      </div>

      <!-- 分类排行 -->
      <div class="journal-card rounded-[22px] p-4 space-y-3">
        <h2 class="text-sm font-bold text-[#3D352E]">
          {{ statMode === 'expense' ? '消费排行' : '收入排行' }}
        </h2>

        <div v-if="categoryRanking.length" class="space-y-3">
          <div v-for="item in categoryRanking" :key="item.categoryId" class="space-y-2">
            <button
              class="w-full text-left space-y-1.5"
              @click="expandedCatId = expandedCatId === item.categoryId ? '' : item.categoryId"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <CategoryIcon
                    :icon="item.cat.icon"
                    :color="item.cat.color"
                    :bg="item.cat.bg"
                    size="sm"
                  />
                  <div class="min-w-0">
                    <div class="text-xs font-semibold text-[#3D352E] flex items-center gap-1.5">
                      <span>{{ item.cat.name }}</span>
                      <span class="text-[11px] font-normal text-[#9A8B7E]">{{ item.percent }}%</span>
                    </div>
                    <div class="text-[11px] text-[#9A8B7E]">{{ item.count }} 笔记录</div>
                  </div>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  <span class="text-xs font-bold text-[#3D352E] num-font">
                    ¥{{ formatMoney(item.amount) }}
                  </span>
                  <ChevronUp v-if="expandedCatId === item.categoryId" :size="14" class="text-[#9A8B7E]" />
                  <ChevronDown v-else :size="14" class="text-[#9A8B7E]" />
                </div>
              </div>

              <div class="h-1.5 w-full rounded-full bg-[#F3ECE2] overflow-hidden">
                <div
                  class="h-full rounded-full transition-all duration-300"
                  :style="{ width: `${item.percent}%`, backgroundColor: item.cat.color }"
                />
              </div>
            </button>

            <div v-if="expandedCatId === item.categoryId" class="pl-10 pr-1 space-y-1.5 pt-1">
              <button
                v-for="tx in item.items"
                :key="tx.id"
                class="w-full flex items-center justify-between text-xs py-1.5 px-2.5 rounded-xl bg-[#FAF5EE] active:bg-[#F1E8DC]"
                @click="emit('edit-tx', tx)"
              >
                <span class="text-[#6B5D52] truncate pr-2">
                  {{ tx.date.slice(5) }} · {{ tx.note || item.cat.name }}
                </span>
                <span class="font-semibold text-[#3D352E] num-font shrink-0">
                  ¥{{ formatMoney(tx.amount) }}
                </span>
              </button>
            </div>
          </div>
        </div>

        <p v-else class="text-center text-xs text-[#9A8B7E] py-4">
          该时间段暂无{{ statMode === 'expense' ? '支出' : '收入' }}数据
        </p>
      </div>

      <!-- 标签排行（周期内打标签的账单聚合） -->
      <div v-if="tagRanking.length" class="journal-card rounded-[22px] p-4 space-y-2.5">
        <h2 class="text-sm font-bold text-[#3D352E]">标签排行</h2>
        <div class="space-y-2">
          <div
            v-for="item in tagRanking"
            :key="item.tag"
            class="flex items-center justify-between px-3 py-2 rounded-xl bg-[#FAF5EE]"
          >
            <div class="min-w-0">
              <div class="text-xs font-semibold text-[#3D352E] truncate">#{{ item.tag }}</div>
              <div class="text-[11px] text-[#9A8B7E]">{{ item.count }} 笔记录</div>
            </div>
            <div class="flex items-center gap-2.5 shrink-0 text-xs font-bold num-font">
              <span v-if="item.expense > 0" class="text-[#D95D5D]">
                支 ¥{{ formatMoney(item.expense) }}
              </span>
              <span v-if="item.income > 0" class="text-[#529471]">
                收 ¥{{ formatMoney(item.income) }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- ============ 视图 B：收支结余对比 ============ -->
    <template v-else>
      <div class="journal-card rounded-[22px] p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs text-[#8C7E72]">{{ periodLabel }} 净结余</div>
            <div
              class="text-2xl font-bold num-font mt-0.5"
              :class="periodBalance >= 0 ? 'text-[#529471]' : 'text-[#D95D5D]'"
            >
              {{ periodBalance >= 0 ? '+' : '-' }}¥{{ formatMoney(Math.abs(periodBalance)) }}
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] border border-[#EBC9B8] text-[11px] font-semibold text-[#D97757] active:scale-95 transition whitespace-nowrap"
              @click="posterOpen = true"
            >
              <Sparkles :size="12" />
              海报
            </button>
            <div
              v-if="savingsRate !== null"
              class="px-3 py-1 rounded-full text-xs font-semibold num-font whitespace-nowrap"
              :class="savingsRate >= 0 ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#FDECEC] text-[#D95D5D]'"
            >
              储蓄率 {{ savingsRate }}%
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#F4ECE1]">
          <div class="rounded-2xl bg-[#E9F5EE]/60 px-3 py-2">
            <div class="text-[11px] text-[#529471]">总收入</div>
            <div class="text-sm font-bold text-[#3D352E] num-font mt-0.5">
              ¥{{ formatMoney(periodIncome) }}
            </div>
          </div>
          <div class="rounded-2xl bg-[#FCEEE8]/70 px-3 py-2">
            <div class="text-[11px] text-[#D95D5D]">总支出</div>
            <div class="text-sm font-bold text-[#3D352E] num-font mt-0.5">
              ¥{{ formatMoney(periodExpense) }}
            </div>
          </div>
        </div>
      </div>

      <!-- 收支双柱 + 结余折线图 -->
      <div class="journal-card rounded-[22px] p-4">
        <div class="flex items-center justify-between mb-2">
          <h2 class="text-sm font-bold text-[#3D352E]">
            {{
              periodMode === 'month'
                ? '近 6 个月收支结余对比'
                : periodMode === 'year'
                  ? `${selectedYear} 年各月收支对比`
                  : '自定义区间每日收支对比'
            }}
          </h2>
        </div>
        <div ref="compareChartEl" class="w-full h-56" />
      </div>

      <!-- 结余明细表 -->
      <div class="journal-card rounded-[22px] p-4 space-y-2.5">
        <h2 class="text-sm font-bold text-[#3D352E]">期间收支账单表</h2>
        <div class="divide-y divide-[#F4ECE1]">
          <div
            v-for="row in [...compareBuckets].reverse().filter((r) => r.income > 0 || r.expense > 0)"
            :key="row.key"
            class="py-2.5 flex items-center justify-between text-xs"
          >
            <span class="font-semibold text-[#3D352E] num-font">{{ row.fullLabel }}</span>
            <div class="flex items-center gap-3 num-font">
              <span class="text-[#529471]">收 {{ formatMoney(row.income) }}</span>
              <span class="text-[#D95D5D]">支 {{ formatMoney(row.expense) }}</span>
              <span
                class="font-bold min-w-[68px] text-right"
                :class="row.balance >= 0 ? 'text-[#5B84B1]' : 'text-[#D95D5D]'"
              >
                {{ row.balance >= 0 ? '+' : '-' }}{{ formatMoney(Math.abs(row.balance)) }}
              </span>
            </div>
          </div>
          <p
            v-if="!compareBuckets.some((r) => r.income > 0 || r.expense > 0)"
            class="text-center text-xs text-[#9A8B7E] py-4"
          >
            该时间段暂无收支记录
          </p>
        </div>
      </div>
    </template>

    <DatePickerModal
      :open="monthPickerOpen"
      mode="month"
      :model-value="selectedMonth"
      title="选择统计月份"
      @select="(val) => (selectedMonth = val)"
      @close="monthPickerOpen = false"
    />

    <DatePickerModal
      :open="Boolean(rangePickerTarget)"
      mode="day"
      :model-value="rangePickerTarget === 'start' ? customStart : customEnd"
      :title="rangePickerTarget === 'start' ? '选择开始日期' : '选择结束日期'"
      @select="onSelectRangeDate"
      @close="rangePickerTarget = ''"
    />

    <!-- 手账总结海报弹窗 -->
    <ReportPosterModal
      :open="posterOpen"
      :report="posterReport"
      @close="posterOpen = false"
    />
  </div>
</template>
