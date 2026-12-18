import { storage } from '../db/storage'
import { DEFAULT_CATEGORIES } from '../constants/icons'
import { exportTextFile } from '../platform/fileExport'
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

export async function exportJsonBackup() {
  const data = await storage.getAllData()
  const payload = {
    app: 'warm-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    data
  }

  await exportTextFile({
    content: JSON.stringify(payload, null, 2),
    filename: `暖账备份_${getTodayStr()}.json`,
    mimeType: 'application/json;charset=utf-8',
    title: '导出暖账 JSON 备份'
  })
  markBackupDone()
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/

function pad2(n) {
  return String(n).padStart(2, '0')
}

/** 归一化交易时间为 HH:mm:ss，无效值返回空串 */
function normalizeTxTime(raw) {
  const match = String(raw ?? '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (!match) return ''
  return `${pad2(match[1])}:${pad2(match[2])}:${pad2(Number(match[3] || 0))}`
}

function txFingerprint(tx) {
  const note = String(tx.note || '').trim().toLowerCase().slice(0, 40)
  return `${tx.date}|${tx.type}|${Number(tx.amount).toFixed(2)}|${tx.categoryId}|${note}`
}

/**
 * JSON 合并导入的两级去重（导出供烟雾测试）
 * 一级：交易单号 externalId 精确匹配；二级：指纹频次抵消
 * 本地已有 N 笔同指纹仅抵消 N 笔，备份里多出的同日同额账单正常补入
 */
function mergeDedupeTransactions(existingTxs, incomingTxs) {
  const existingExternalIds = new Set((existingTxs || []).map((t) => t.externalId).filter(Boolean))
  const fpCountMap = new Map()
  for (const t of existingTxs || []) {
    const fp = txFingerprint(t)
    fpCountMap.set(fp, (fpCountMap.get(fp) || 0) + 1)
  }
  const toAdd = []
  let skipped = 0
  for (const tx of incomingTxs || []) {
    if (tx.externalId && existingExternalIds.has(tx.externalId)) {
      skipped++
      continue
    }
    const fp = txFingerprint(tx)
    const count = fpCountMap.get(fp) || 0
    if (count > 0) {
      fpCountMap.set(fp, count - 1)
      skipped++
    } else {
      const { id, ...withoutId } = tx
      toAdd.push(withoutId)
    }
  }
  return { toAdd, skipped }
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
        createdAt: Number.isFinite(Number(tx.createdAt)) ? Number(tx.createdAt) : Date.now(),
        externalId: typeof tx.externalId === 'string' ? tx.externalId.trim().slice(0, 64) : '',
        txTime: normalizeTxTime(tx.txTime)
      }
      if (Number.isInteger(tx.id) && tx.id > 0) clean.id = tx.id
      clean.tags = Array.isArray(tx.tags)
        ? tx.tags.map((t) => String(t).trim().replace(/^#/, '').slice(0, 12)).filter(Boolean).slice(0, 8)
        : []
      clean.accountId = typeof tx.accountId === 'string' ? tx.accountId : ''
      clean.toAccountId = typeof tx.toAccountId === 'string' ? tx.toAccountId : ''
      if (tx.type === 'transfer') clean.type = 'transfer'
      clean.receiptPath = '' // 小票照片为设备本地文件，不随 JSON 备份迁移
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

  // 多账户（可选，旧备份无此字段时为空数组）
  const rawAccounts = Array.isArray(raw.accounts) ? raw.accounts : []
  const accounts = rawAccounts
    .filter((a) => a && typeof a.id === 'string' && a.id.trim() && typeof a.name === 'string' && a.name.trim())
    .map((a, idx) => ({
      id: a.id.trim(),
      name: a.name.trim().slice(0, 12),
      type: typeof a.type === 'string' ? a.type : 'wallet',
      initialBalance: Number.isFinite(Number(a.initialBalance)) ? Number(a.initialBalance) : 0,
      icon: typeof a.icon === 'string' ? a.icon : 'more',
      color: typeof a.color === 'string' ? a.color : '#D97757',
      sortOrder: Number.isFinite(Number(a.sortOrder)) ? Number(a.sortOrder) : idx + 1
    }))

  return {
    categories: finalCategories,
    transactions,
    budgets,
    templates,
    recurringRules,
    accounts
  }
}

/** 兼容部分 Android WebView 对 content:// File.text() 的差异，兜底走 FileReader */
export function readFileAsText(file) {
  if (typeof file?.text === 'function') {
    return file.text().catch(() => readViaFileReader(file))
  }
  return readViaFileReader(file)
}

function readViaFileReader(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('无法读取所选文件，请确认文件位于手机下载或文档目录'))
    reader.readAsText(file, 'utf-8')
  })
}

/**
 * 导入 JSON 备份
 * @param {File | string} fileOrText - 本地文件或已解密的 JSON 字符串
 * @param {'merge' | 'overwrite'} mode - merge: 保留现有数据并去重合并; overwrite: 全量覆盖
 */
export async function importJsonBackup(fileOrText, mode = 'merge') {
  const rawText = typeof fileOrText === 'string' ? fileOrText : await readFileAsText(fileOrText)
  const text = rawText.replace(/^\uFEFF/, '').trim()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('JSON 文件格式无效，请确认是暖账导出的备份文件')
  }

  if (!parsed || parsed.app !== 'warm-ledger' || typeof parsed.data !== 'object' || !parsed.data) {
    throw new Error('无法识别该备份文件，请使用本应用导出的 JSON 备份')
  }

  const { categories, transactions, budgets, templates, recurringRules, accounts } = sanitizeBackupData(parsed.data)

  if (mode === 'overwrite') {
    await storage.replaceAllData({ categories, transactions, budgets, templates, recurringRules, accounts })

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

  const existingData = await storage.getAllData()
  const existingCats = existingData.categories
  const existingTxs = existingData.transactions
  const existingBudgets = existingData.budgets
  const existingTpls = existingData.templates
  const existingRules = existingData.recurringRules
  const existingAccounts = existingData.accounts || []

  // 合并缺失账户（不影响现有账户余额）
  const accountIdSet = new Set(existingAccounts.map((a) => a.id))
  const newAccounts = accounts.filter((a) => !accountIdSet.has(a.id))
  if (newAccounts.length) await storage.bulkPutAccounts(newAccounts)

  const catIdSet = new Set(existingCats.map((c) => c.id))
  const newCats = categories.filter((c) => !catIdSet.has(c.id))
  if (newCats.length) await storage.bulkPutCategories(newCats)

  const budgetIdSet = new Set(existingBudgets.map((b) => b.id))
  const newBudgets = budgets.filter((b) => !budgetIdSet.has(b.id))
  if (newBudgets.length) await storage.bulkPutBudgets(newBudgets)

  const tplKeySet = new Set(existingTpls.map((t) => `${t.name}|${t.type}|${t.amount}`))
  const newTpls = templates
    .filter((t) => !tplKeySet.has(`${t.name}|${t.type}|${t.amount}`))
    .map(({ id, ...rest }) => rest)
  if (newTpls.length) await storage.bulkAddTemplates(newTpls)

  const ruleKeySet = new Set(existingRules.map((r) => `${r.name}|${r.type}|${r.amount}|${r.dayOfMonth}`))
  const newRules = recurringRules
    .filter((r) => !ruleKeySet.has(`${r.name}|${r.type}|${r.amount}|${r.dayOfMonth}`))
    .map(({ id, ...rest }) => rest)
  if (newRules.length) await storage.bulkAddRecurringRules(newRules)

  const { toAdd, skipped: dedupeSkipped } = mergeDedupeTransactions(existingTxs, transactions)
  added = toAdd.length
  skipped = dedupeSkipped
  if (toAdd.length) await storage.bulkAddTransactions(toAdd)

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
    storage.getTransactionsByDateDesc(),
    storage.getCategoriesByOrder()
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

  await exportTextFile({
    content: csvContent,
    filename: `暖账账单明细_${getTodayStr()}.csv`,
    mimeType: 'text/csv;charset=utf-8',
    title: '导出暖账 CSV 账单明细'
  })
}
