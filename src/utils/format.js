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
