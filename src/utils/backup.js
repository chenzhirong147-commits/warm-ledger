import { db } from '../db'
import { DEFAULT_CATEGORIES } from '../constants/icons'
import { getTodayStr } from './format'

const LAST_BACKUP_KEY = 'warm_ledger_last_backup_at'
const DISMISS_BACKUP_KEY = 'warm_ledger_backup_dismissed_at'
const BACKUP_INTERVAL_DAYS = 14

export function getLastBackupAt() {
  const val = Number(localStorage.getItem(LAST_BACKUP_KEY) || 0)
  return Number.isFinite(val) ? val : 0
}

export function markBackupDone() {
  localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()))
}

export function dismissBackupReminder() {
  localStorage.setItem(DISMISS_BACKUP_KEY, String(Date.now()))
}

export function shouldRemindBackup(txCount) {
  if (txCount < 10) return false
  const dismissedAt = Number(localStorage.getItem(DISMISS_BACKUP_KEY) || 0)
  // 24 小时内点过“稍后再说”不再打扰
  if (dismissedAt && Date.now() - dismissedAt < 86400000) return false

  const lastAt = getLastBackupAt()
  if (!lastAt) return true
  const elapsedDays = (Date.now() - lastAt) / 86400000
  return elapsedDays >= BACKUP_INTERVAL_DAYS
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function exportJsonBackup() {
  const payload = {
    app: 'warm-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      transactions: await db.transactions.toArray(),
      categories: await db.categories.toArray(),
      budgets: await db.budgets.toArray(),
      templates: await db.templates.toArray(),
      recurringRules: await db.recurringRules.toArray()
    }
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8'
  })
  triggerDownload(blob, `暖账备份_${getTodayStr()}.json`)
  markBackupDone()
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/

function txFingerprint(tx) {
  const note = String(tx.note || '').trim().toLowerCase().slice(0, 40)
  return `${tx.date}|${tx.type}|${Number(tx.amount).toFixed(2)}|${tx.categoryId}|${note}`
}

function sanitizeBackupData(raw) {
  const rawCats = Array.isArray(raw.categories) ? raw.categories : []
  const categories = rawCats
    .filter((c) => c && typeof c.id === 'string' && c.id.trim() && typeof c.name === 'string' && c.name.trim())
    .map((c, idx) => ({
      id: c.id.trim(),
      name: c.name.trim().slice(0, 20),
      type: c.type === 'income' ? 'income' : 'expense',
      icon: typeof c.icon === 'string' ? c.icon : 'more',
      color: typeof c.color === 'string' ? c.color : '#D97757',
      bg: typeof c.bg === 'string' ? c.bg : '#FCEEE8',
      sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1
    }))

  const finalCategories = categories.length ? categories : DEFAULT_CATEGORIES

  const rawTxs = Array.isArray(raw.transactions) ? raw.transactions : []
  const transactions = rawTxs
    .filter((tx) => tx && Number.isFinite(Number(tx.amount)) && Number(tx.amount) > 0 && typeof tx.date === 'string' && DATE_RE.test(tx.date))
    .map((tx) => {
      const clean = {
        type: tx.type === 'income' ? 'income' : 'expense',
        amount: Math.round(Number(tx.amount) * 100) / 100,
        categoryId: typeof tx.categoryId === 'string' ? tx.categoryId : 'exp_other',
        date: tx.date,
        note: typeof tx.note === 'string' ? tx.note.trim().slice(0, 100) : '',
        createdAt: Number.isFinite(Number(tx.createdAt)) ? Number(tx.createdAt) : Date.now()
      }
      if (Number.isInteger(tx.id) && tx.id > 0) clean.id = tx.id
      return clean
    })

  const rawBudgets = Array.isArray(raw.budgets) ? raw.budgets : []
  const budgets = rawBudgets
    .filter((b) => b && typeof b.id === 'string' && b.id.trim() && Number.isFinite(Number(b.amount)) && Number(b.amount) >= 0)
    .map((b) => ({
      id: b.id.trim(),
      scope: b.scope === 'category' ? 'category' : 'total',
      categoryId: typeof b.categoryId === 'string' ? b.categoryId : '',
      amount: Math.round(Number(b.amount) * 100) / 100
    }))

  const rawTpls = Array.isArray(raw.templates) ? raw.templates : []
  const templates = rawTpls
    .filter((t) => t && typeof t.name === 'string' && t.name.trim() && Number.isFinite(Number(t.amount)) && Number(t.amount) > 0)
    .map((t, idx) => {
      const clean = {
        name: t.name.trim().slice(0, 20),
        type: t.type === 'income' ? 'income' : 'expense',
        amount: Math.round(Number(t.amount) * 100) / 100,
        categoryId: typeof t.categoryId === 'string' ? t.categoryId : 'exp_other',
        note: typeof t.note === 'string' ? t.note.trim().slice(0, 60) : '',
        sortOrder: Number.isFinite(Number(t.sortOrder)) ? Number(t.sortOrder) : idx + 1
      }
      if (Number.isInteger(t.id) && t.id > 0) clean.id = t.id
      return clean
    })

  const rawRules = Array.isArray(raw.recurringRules) ? raw.recurringRules : []
  const recurringRules = rawRules
    .filter((r) => r && typeof r.name === 'string' && r.name.trim() && Number.isFinite(Number(r.amount)) && Number(r.amount) > 0)
    .map((r) => {
      const clean = {
        name: r.name.trim().slice(0, 20),
        type: r.type === 'income' ? 'income' : 'expense',
        amount: Math.round(Number(r.amount) * 100) / 100,
        categoryId: typeof r.categoryId === 'string' ? r.categoryId : 'exp_other',
        note: typeof r.note === 'string' ? r.note.trim().slice(0, 60) : '',
        dayOfMonth: Math.min(31, Math.max(1, Math.floor(Number(r.dayOfMonth) || 1))),
        enabled: r.enabled !== false,
        lastProcessedMonth: typeof r.lastProcessedMonth === 'string' && MONTH_RE.test(r.lastProcessedMonth) ? r.lastProcessedMonth : ''
      }
      if (Number.isInteger(r.id) && r.id > 0) clean.id = r.id
      return clean
    })

  return {
    categories: finalCategories,
    transactions,
    budgets,
    templates,
    recurringRules
  }
}

/**
 * 导入 JSON 备份
 * @param {File} file
 * @param {'merge' | 'overwrite'} mode - merge: 保留现有数据并去重合并; overwrite: 全量覆盖
 */
export async function importJsonBackup(file, mode = 'merge') {
  const text = await file.text()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('JSON 文件格式无效，请确认是暖账导出的备份文件')
  }

  if (!parsed || parsed.app !== 'warm-ledger' || typeof parsed.data !== 'object' || !parsed.data) {
    throw new Error('无法识别该备份文件，请使用本应用导出的 JSON 备份')
  }

  const { categories, transactions, budgets, templates, recurringRules } = sanitizeBackupData(parsed.data)

  if (mode === 'overwrite') {
    await db.transaction(
      'rw',
      db.transactions,
      db.categories,
      db.budgets,
      db.templates,
      db.recurringRules,
      async () => {
        await db.transactions.clear()
        await db.categories.clear()
        await db.budgets.clear()
        await db.templates.clear()
        await db.recurringRules.clear()

        if (categories.length) await db.categories.bulkPut(categories)
        if (transactions.length) await db.transactions.bulkPut(transactions)
        if (budgets.length) await db.budgets.bulkPut(budgets)
        if (templates.length) await db.templates.bulkPut(templates)
        if (recurringRules.length) await db.recurringRules.bulkPut(recurringRules)
      }
    )

    return {
      mode: 'overwrite',
      added: transactions.length,
      skipped: 0,
      categories: categories.length
    }
  }

  // 合并去重模式：不清空现有数据，只写入缺失的分类、预算与不重复的新增账单
  let added = 0
  let skipped = 0

  await db.transaction(
    'rw',
    db.transactions,
    db.categories,
    db.budgets,
    db.templates,
    db.recurringRules,
    async () => {
      const [existingCats, existingTxs, existingBudgets, existingTpls, existingRules] = await Promise.all([
        db.categories.toArray(),
        db.transactions.toArray(),
        db.budgets.toArray(),
        db.templates.toArray(),
        db.recurringRules.toArray()
      ])

      const catIdSet = new Set(existingCats.map((c) => c.id))
      const newCats = categories.filter((c) => !catIdSet.has(c.id))
      if (newCats.length) await db.categories.bulkPut(newCats)

      const budgetIdSet = new Set(existingBudgets.map((b) => b.id))
      const newBudgets = budgets.filter((b) => !budgetIdSet.has(b.id))
      if (newBudgets.length) await db.budgets.bulkPut(newBudgets)

      const tplKeySet = new Set(existingTpls.map((t) => `${t.name}|${t.type}|${t.amount}`))
      const newTpls = templates
        .filter((t) => !tplKeySet.has(`${t.name}|${t.type}|${t.amount}`))
        .map(({ id, ...rest }) => rest)
      if (newTpls.length) await db.templates.bulkAdd(newTpls)

      const ruleKeySet = new Set(existingRules.map((r) => `${r.name}|${r.type}|${r.amount}|${r.dayOfMonth}`))
      const newRules = recurringRules
        .filter((r) => !ruleKeySet.has(`${r.name}|${r.type}|${r.amount}|${r.dayOfMonth}`))
        .map(({ id, ...rest }) => rest)
      if (newRules.length) await db.recurringRules.bulkAdd(newRules)

      const fpSet = new Set(existingTxs.map(txFingerprint))
      const toAdd = []
      for (const tx of transactions) {
        const fp = txFingerprint(tx)
        if (fpSet.has(fp)) {
          skipped++
        } else {
          fpSet.add(fp)
          const { id, ...withoutId } = tx
          toAdd.push(withoutId)
          added++
        }
      }
      if (toAdd.length) await db.transactions.bulkAdd(toAdd)
    }
  )

  return {
    mode: 'merge',
    added,
    skipped,
    categories: categories.length
  }
}

function escapeCsvCell(value, isNumeric = false) {
  let str = String(value ?? '')
  if (!isNumeric && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export async function exportCsvBills() {
  const [transactions, categories] = await Promise.all([
    db.transactions.orderBy('date').reverse().toArray(),
    db.categories.toArray()
  ])
  const catMap = new Map(categories.map((c) => [c.id, c.name]))

  const header = ['日期', '收支类型', '分类', '金额(元)', '备注']
  const rows = transactions.map((tx) => [
    { v: tx.date, num: false },
    { v: tx.type === 'expense' ? '支出' : '收入', num: false },
    { v: catMap.get(tx.categoryId) || '未分类', num: false },
    { v: Number(tx.amount).toFixed(2), num: true },
    { v: tx.note || '', num: false }
  ])

  const headerLine = header.map((h) => escapeCsvCell(h)).join(',')
  const bodyLines = rows.map((row) => row.map((c) => escapeCsvCell(c.v, c.num)).join(','))
  const csvContent = '\uFEFF' + [headerLine, ...bodyLines].join('\r\n')

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
  triggerDownload(blob, `暖账账单明细_${getTodayStr()}.csv`)
}
