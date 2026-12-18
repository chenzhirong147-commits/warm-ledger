export function formatMoney(val) {
  const num = Number(val) || 0
  return num.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

export function getTodayStr() {
  const d = new Date()
  return toDateStr(d)
}

export function getCurrentMonthStr() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export function toDateStr(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function shiftMonth(monthStr, delta) {
  const [y, m] = monthStr.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function formatMonthLabel(monthStr) {
  const [y, m] = monthStr.split('-')
  return `${y}年${Number(m)}月`
}

export function formatDayHeading(dateStr) {
  const today = getTodayStr()
  const yesterdayDate = new Date()
  yesterdayDate.setDate(yesterdayDate.getDate() - 1)
  const yesterday = toDateStr(yesterdayDate)

  const [y, m, d] = dateStr.split('-').map(Number)
  const dateObj = new Date(y, m - 1, d)
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const week = weekdays[dateObj.getDay()]

  if (dateStr === today) return `今天 · ${m}月${d}日 ${week}`
  if (dateStr === yesterday) return `昨天 · ${m}月${d}日 ${week}`
  return `${m}月${d}日 ${week}`
}

export function getDaysInMonth(monthStr) {
  const [y, m] = monthStr.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

function normalizeDateKey(raw) {
  const s = String(raw || '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''
}

/** 计算当前连续记账天数（从今天或昨天起连续有记录的日历天数） */
export function computeActiveStreakDays(transactions) {
  const dates = new Set((transactions || []).map((t) => normalizeDateKey(t.date)).filter(Boolean))
  if (!dates.size) return 0
  const cursor = new Date()
  if (!dates.has(toDateStr(cursor))) {
    cursor.setDate(cursor.getDate() - 1)
    if (!dates.has(toDateStr(cursor))) return 0
  }
  let streak = 0
  while (dates.has(toDateStr(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

/** 计算指定账单集合内的最长连续记账天数（基于 UTC 日历差，免疫夏令时误差） */
export function computePeriodLongestStreak(transactions) {
  const sorted = Array.from(
    new Set((transactions || []).map((t) => normalizeDateKey(t.date)).filter(Boolean))
  ).sort()
  if (!sorted.length) return 0
  const toUtcDay = (dStr) => {
    const [y, m, d] = dStr.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  let best = 1
  let run = 1
  for (let i = 1; i < sorted.length; i++) {
    const diffDays = Math.round((toUtcDay(sorted[i]) - toUtcDay(sorted[i - 1])) / 86400000)
    if (diffDays === 1) {
      run++
      if (run > best) best = run
    } else if (diffDays > 1) {
      run = 1
    }
  }
  return best
}
