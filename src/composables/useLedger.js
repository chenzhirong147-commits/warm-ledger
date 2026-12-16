import { ref, computed } from 'vue'
import { storage, ensureSeedData } from '../db/storage'
import { syncRecurringNotifications } from '../platform/notifications'
import { deleteReceiptFile } from '../platform/receiptPhoto'
import { syncDesktopWidget } from '../platform/widget'
import { getCurrentMonthStr, getTodayStr, getDaysInMonth, toDateStr } from '../utils/format'

const initialized = ref(false)
const transactions = ref([])
const categories = ref([])
const budgets = ref([])
const templates = ref([])
const recurringRules = ref([])
const accounts = ref([])
const accountsEnabled = ref(readAccountsEnabled())
const toastMessage = ref('')
const toastAction = ref(null) // { label: string, handler: () => void }
let toastTimer = null

const ACCOUNTS_FLAG_KEY = 'warm_ledger_accounts_enabled_v1'
const ACCOUNTS_SEED_KEY = 'warm_ledger_accounts_seeded_v1'

// 内置 5 个默认账户（微信 / 支付宝 / 现金 / 储蓄卡 / 信用卡）
const DEFAULT_ACCOUNTS = [
  { id: 'acc_wechat', name: '微信零钱', type: 'wallet', initialBalance: 0, icon: 'more', color: '#5BA871', sortOrder: 1 },
  { id: 'acc_alipay', name: '支付宝余额', type: 'wallet', initialBalance: 0, icon: 'more', color: '#5B84B1', sortOrder: 2 },
  { id: 'acc_cash', name: '现金', type: 'cash', initialBalance: 0, icon: 'more', color: '#C7923E', sortOrder: 3 },
  { id: 'acc_debit', name: '储蓄卡', type: 'debit', initialBalance: 0, icon: 'more', color: '#529471', sortOrder: 4 },
  { id: 'acc_credit', name: '信用卡', type: 'credit', initialBalance: 0, icon: 'more', color: '#D95D5D', sortOrder: 5 }
]

function readAccountsEnabled() {
  try {
    return localStorage.getItem(ACCOUNTS_FLAG_KEY) === '1'
  } catch {
    return false
  }
}

export function showToast(msg, action = null, duration = null) {
  toastMessage.value = msg
  toastAction.value = action
  if (toastTimer) clearTimeout(toastTimer)
  const ms = duration ?? (action ? 5000 : 2400)
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
    toastAction.value = null
  }, ms)
}

export function triggerToastAction() {
  const act = toastAction.value
  toastMessage.value = ''
  toastAction.value = null
  if (toastTimer) clearTimeout(toastTimer)
  if (act?.handler) act.handler()
}

// 同步桌面小组件（本月支出 + 总预算进度）
function syncWidgetNow() {
  const month = getCurrentMonthStr()
  const monthExpense = transactions.value
    .filter((tx) => tx.type === 'expense' && tx.date.startsWith(month))
    .reduce((sum, tx) => sum + Number(tx.amount), 0)
  const found = budgets.value.find((b) => b.id === 'total')
  const totalBudget = found ? Number(found.amount) || 0 : 0
  syncDesktopWidget({ monthExpense, totalBudget }).catch(() => {})
}

async function reloadTransactions() {
  // 仓储层已按 date/createdAt 排序返回
  transactions.value = await storage.getTransactionsByDateDesc()
  syncWidgetNow()
}

async function reloadCategories() {
  categories.value = await storage.getCategoriesByOrder()
}

async function reloadBudgets() {
  budgets.value = await storage.getBudgets()
  syncWidgetNow()
}

async function reloadTemplates() {
  templates.value = await storage.getTemplatesByOrder()
}

async function reloadRecurringRules() {
  recurringRules.value = await storage.getRecurringRules()
}

async function reloadAccounts() {
  accounts.value = await storage.getAccounts()
}

async function reloadAll() {
  await Promise.all([
    reloadTransactions(),
    reloadCategories(),
    reloadBudgets(),
    reloadTemplates(),
    reloadRecurringRules(),
    reloadAccounts()
  ])
  // 覆盖初始化与备份恢复后的场景：按最新周期规则重排系统提醒（Web 端 no-op）
  syncRecurringNotifications(recurringRules.value).catch(() => {})
}

export function useLedger() {
  let initRetryCount = 0
  async function init() {
    if (initialized.value) return
    try {
      await ensureSeedData()
      // 首次初始化默认账户（仅多账户启用后展示，不影响单账本界面）
      if (!localStorage.getItem(ACCOUNTS_SEED_KEY)) {
        const existing = await storage.getAccounts()
        if (!existing.length) await storage.bulkPutAccounts(DEFAULT_ACCOUNTS)
        localStorage.setItem(ACCOUNTS_SEED_KEY, '1')
      }
      await reloadAll()
      initialized.value = true
      initRetryCount = 0
    } catch (err) {
      // 数据层偶发初始化失败（如热重载瞬间插件调用异常）：自动重试，避免首屏停留在空数据
      initRetryCount += 1
      console.warn('[warm-ledger] 数据初始化失败，准备重试:', err)
      if (initRetryCount <= 3) {
        // 首次重试仅等待 250ms，覆盖热重载瞬间原生桥接尚未就绪的场景；后续放宽间隔
        const delay = initRetryCount === 1 ? 250 : 1500
        setTimeout(() => {
          init().catch(() => {})
        }, delay)
      }
    }
  }

  const categoryMap = computed(() => {
    const map = new Map()
    for (const c of categories.value) {
      map.set(c.id, c)
    }
    return map
  })

  const expenseCategories = computed(() =>
    categories.value.filter((c) => c.type === 'expense')
  )

  const incomeCategories = computed(() =>
    categories.value.filter((c) => c.type === 'income')
  )

  const totalBudget = computed(() => {
    const found = budgets.value.find((b) => b.id === 'total')
    return found ? Number(found.amount) || 0 : 0
  })

  const categoryBudgetMap = computed(() => {
    const map = new Map()
    for (const b of budgets.value) {
      if (b.scope === 'category' && b.categoryId) {
        map.set(b.categoryId, Number(b.amount) || 0)
      }
    }
    return map
  })

  // ===== 多账户与资产 =====

  const accountMap = computed(() => new Map(accounts.value.map((a) => [a.id, a])))

  // 每个账户当前余额 = 初始余额 + 收入 - 支出（转账同时扣减转出、增加转入）
  const accountBalances = computed(() => {
    const map = new Map(accounts.value.map((a) => [a.id, Number(a.initialBalance) || 0]))
    for (const tx of transactions.value) {
      const amt = Number(tx.amount) || 0
      if (tx.type === 'income') {
        if (map.has(tx.accountId)) map.set(tx.accountId, map.get(tx.accountId) + amt)
      } else if (tx.type === 'expense') {
        if (map.has(tx.accountId)) map.set(tx.accountId, map.get(tx.accountId) - amt)
      } else if (tx.type === 'transfer') {
        if (map.has(tx.accountId)) map.set(tx.accountId, map.get(tx.accountId) - amt)
        if (map.has(tx.toAccountId)) map.set(tx.toAccountId, map.get(tx.toAccountId) + amt)
      }
    }
    return map
  })

  const totalAssets = computed(() =>
    Array.from(accountBalances.value.values()).reduce((sum, v) => sum + v, 0)
  )

  function setAccountsEnabled(enabled) {
    accountsEnabled.value = Boolean(enabled)
    try {
      localStorage.setItem(ACCOUNTS_FLAG_KEY, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }

  async function saveAccount(account) {
    const id = account.id || `acc_${Date.now()}`
    const existing = accounts.value.find((a) => a.id === id)
    const sortOrder = existing
      ? existing.sortOrder
      : accounts.value.length
        ? Math.max(...accounts.value.map((a) => a.sortOrder || 0)) + 1
        : 1
    await storage.putAccount({
      id,
      name: (account.name || '').trim().slice(0, 12) || '未命名账户',
      type: account.type || 'wallet',
      initialBalance: Math.round(Number(account.initialBalance || 0) * 100) / 100,
      icon: account.icon || 'more',
      color: account.color || '#D97757',
      sortOrder
    })
    await reloadAccounts()
  }

  async function deleteAccount(id) {
    const used = transactions.value.some((tx) => tx.accountId === id || tx.toAccountId === id)
    if (used) {
      throw new Error('该账户下已有账单记录，无法删除')
    }
    await storage.deleteAccount(id)
    await reloadAccounts()
  }

  // 计算到期未处理的周期账单提醒
  const pendingRecurring = computed(() => {
    const currentMonth = getCurrentMonthStr()
    const todayDay = new Date().getDate()
    const maxDay = getDaysInMonth(currentMonth)

    return recurringRules.value
      .filter((r) => {
        if (!r.enabled) return false
        if (r.lastProcessedMonth && r.lastProcessedMonth >= currentMonth) return false
        const triggerDay = Math.min(Number(r.dayOfMonth) || 1, maxDay)
        return todayDay >= triggerDay
      })
      .map((r) => {
        const triggerDay = Math.min(Number(r.dayOfMonth) || 1, maxDay)
        return {
          ...r,
          dueDate: `${currentMonth}-${String(triggerDay).padStart(2, '0')}`
        }
      })
  })

// 归一化标签数组：去 #、去空白、去重、最多 8 个每个 12 字
function cleanTags(tags) {
  if (!Array.isArray(tags)) return []
  return [
    ...new Set(
      tags
        .map((t) => String(t).trim().replace(/^#/, '').slice(0, 12))
        .filter(Boolean)
    )
  ].slice(0, 8)
}

async function saveTransaction(payload) {
    const record = {
      type: payload.type,
      amount: Math.round(Number(payload.amount) * 100) / 100,
      categoryId: payload.categoryId,
      date: payload.date || getTodayStr(),
      note: (payload.note || '').trim(),
      createdAt: payload.createdAt || Date.now(),
      tags: cleanTags(payload.tags),
      externalId: payload.externalId || '',
      txTime: payload.txTime || '',
      accountId: payload.accountId || '',
      toAccountId: payload.toAccountId || '',
      receiptPath: payload.receiptPath || ''
    }
    if (payload.id) {
      await storage.putTransaction({ ...record, id: payload.id })
    } else {
      await storage.addTransaction(record)
    }
    await reloadTransactions()
  }

  async function bulkAddTransactions(list) {
    if (!list?.length) return 0
    const baseTime = Date.now()
    const records = list.map((item, idx) => ({
      type: item.type === 'income' ? 'income' : 'expense',
      amount: Math.round(Number(item.amount) * 100) / 100,
      categoryId: item.categoryId,
      date: item.date || getTodayStr(),
      note: (item.note || '').trim().slice(0, 100),
      createdAt: item.createdAt || baseTime - idx,
      externalId: typeof item.externalId === 'string' ? item.externalId : '',
      txTime: typeof item.txTime === 'string' ? item.txTime : ''
    }))
    await storage.bulkAddTransactions(records)
    await reloadTransactions()
    return records.length
  }

  async function deleteTransaction(id, withUndo = true) {
    const existing = await storage.getTransaction(id)
    if (!existing) return
    await storage.deleteTransaction(id)
    await reloadTransactions()

    // 小票清理：支持撤销时延迟到撤销窗口结束再删，撤销立即取消删除
    let receiptTimer = null
    if (existing.receiptPath) {
      if (withUndo) {
        receiptTimer = setTimeout(() => {
          deleteReceiptFile(existing.receiptPath).catch(() => {})
        }, 5200)
      } else {
        deleteReceiptFile(existing.receiptPath).catch(() => {})
      }
    }

    if (withUndo) {
      showToast(
        '已删除该笔账单',
        {
          label: '撤销',
          handler: async () => {
            if (receiptTimer) {
              clearTimeout(receiptTimer)
              receiptTimer = null
            }
            await storage.putTransaction(existing)
            await reloadTransactions()
            showToast('已恢复该笔账单')
          }
        },
        5000
      )
    }
  }

  async function duplicateTransaction(tx) {
    // 再记保留原账单日期、标签与账户，方便同一天/同场景快速补记
    const targetDate = tx.date || getTodayStr()
    await storage.addTransaction({
      type: tx.type,
      amount: Number(tx.amount),
      categoryId: tx.categoryId,
      date: targetDate,
      note: tx.note || '',
      tags: Array.isArray(tx.tags) ? [...tx.tags] : [],
      accountId: tx.accountId || '',
      createdAt: Date.now()
    })
    await reloadTransactions()
    showToast(`已再记一笔（${targetDate}）`)
  }

  function getFrequentNotes(categoryId, limit = 6) {
    const freq = new Map()
    for (const tx of transactions.value) {
      const note = (tx.note || '').trim()
      if (!note) continue
      if (categoryId && tx.categoryId !== categoryId) continue
      freq.set(note, (freq.get(note) || 0) + 1)
    }
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([note]) => note)
  }

  async function saveCategory(cat) {
    const id = cat.id || `custom_${Date.now()}`
    const existing = categories.value.find((c) => c.id === id)
    const sameType = categories.value.filter((c) => c.type === cat.type)
    const sortOrder = existing
      ? existing.sortOrder
      : sameType.length
        ? Math.max(...sameType.map((c) => c.sortOrder || 0)) + 1
        : 1

    await storage.putCategory({
      id,
      name: cat.name.trim(),
      type: cat.type,
      icon: cat.icon || 'more',
      color: cat.color || '#D97757',
      bg: cat.bg || '#FCEEE8',
      sortOrder
    })
    await reloadCategories()
  }

  // 按传入的 id 顺序重排分类（拖拽排序使用），统一重算 sortOrder 避免历史重复值
  async function reorderCategories(orderedIds) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) return
    const byId = new Map(categories.value.map((c) => [c.id, c]))
    const updated = orderedIds
      .map((id, i) => {
        const cat = byId.get(id)
        return cat ? { ...cat, sortOrder: i + 1 } : null
      })
      .filter(Boolean)
    if (!updated.length) return

    // 乐观更新内存顺序，避免松手后回弹闪动
    const updatedMap = new Map(updated.map((c) => [c.id, c]))
    categories.value = categories.value
      .map((c) => updatedMap.get(c.id) || c)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))

    await storage.bulkPutCategories(updated)
    await reloadCategories()
  }

  async function deleteCategory(id) {
    const [txCount, tplCount, ruleCount] = await Promise.all([
      storage.countTransactionsByCategory(id),
      storage.countTemplatesByCategory(id),
      storage.countRulesByCategory(id)
    ])
    if (txCount > 0) {
      throw new Error(`该分类下已有 ${txCount} 条账单记录，无法直接删除`)
    }
    if (tplCount > 0 || ruleCount > 0) {
      throw new Error('该分类仍被快捷模板或周期账单使用，请先修改对应模板或规则')
    }
    await storage.deleteCategory(id)
    await reloadCategories()
  }

  async function setTotalBudget(amount) {
    const num = Math.max(0, Math.round(Number(amount) * 100) / 100)
    await storage.putBudget({ id: 'total', scope: 'total', categoryId: '', amount: num })
    await reloadBudgets()
  }

  async function setCategoryBudget(categoryId, amount) {
    const num = Math.max(0, Math.round(Number(amount) * 100) / 100)
    const id = `cat_${categoryId}`
    if (num <= 0) {
      await storage.deleteBudget(id)
    } else {
      await storage.putBudget({ id, scope: 'category', categoryId, amount: num })
    }
    await reloadBudgets()
  }

  async function saveTemplate(tpl) {
    const record = {
      name: tpl.name.trim(),
      type: tpl.type,
      amount: Math.round(Number(tpl.amount) * 100) / 100,
      categoryId: tpl.categoryId,
      note: (tpl.note || '').trim(),
      sortOrder: tpl.sortOrder || templates.value.length + 1
    }
    if (tpl.id) {
      await storage.putTemplate({ ...record, id: tpl.id })
    } else {
      await storage.addTemplate(record)
    }
    await reloadTemplates()
  }

  async function deleteTemplate(id) {
    await storage.deleteTemplate(id)
    await reloadTemplates()
  }

  async function saveRecurringRule(rule) {
    const record = {
      name: rule.name.trim(),
      type: rule.type,
      amount: Math.round(Number(rule.amount) * 100) / 100,
      categoryId: rule.categoryId,
      note: (rule.note || '').trim(),
      dayOfMonth: Math.min(31, Math.max(1, Number(rule.dayOfMonth) || 1)),
      enabled: rule.enabled !== false,
      lastProcessedMonth: rule.lastProcessedMonth || ''
    }
    if (rule.id) {
      await storage.putRecurringRule({ ...record, id: rule.id })
    } else {
      await storage.addRecurringRule(record)
    }
    await reloadRecurringRules()
    // 周期规则变更后同步系统本地提醒（Web 端 no-op）
    syncRecurringNotifications(recurringRules.value).catch(() => {})
  }

  async function deleteRecurringRule(id) {
    await storage.deleteRecurringRule(id)
    await reloadRecurringRules()
    syncRecurringNotifications(recurringRules.value).catch(() => {})
  }

  async function confirmPendingRecurring(rule) {
    const currentMonth = getCurrentMonthStr()
    // 原生 SQLite 无跨表事务，采用先入账后标记的顺序保证不丢账单
    await storage.addTransaction({
      type: rule.type,
      amount: rule.amount,
      categoryId: rule.categoryId,
      date: rule.dueDate || getTodayStr(),
      note: rule.note || `${rule.name}（周期入账）`,
      createdAt: Date.now()
    })
    await storage.updateRecurringRule(rule.id, { lastProcessedMonth: currentMonth })
    await Promise.all([reloadTransactions(), reloadRecurringRules()])
    showToast(`已入账：${rule.name}`)
  }

  async function skipPendingRecurring(rule) {
    const currentMonth = getCurrentMonthStr()
    await storage.updateRecurringRule(rule.id, { lastProcessedMonth: currentMonth })
    await reloadRecurringRules()
    showToast(`本月已跳过：${rule.name}`)
  }

  async function seedDemoData() {
    const now = new Date()
    const y = now.getFullYear()
    const m = now.getMonth()
    const day = now.getDate()

    const mkDate = (offsetDays) => {
      const d = new Date(y, m, Math.max(1, day - offsetDays))
      return toDateStr(d)
    }

    const demoTx = [
      { type: 'income', amount: 12500, categoryId: 'inc_salary', date: mkDate(Math.min(day - 1, 10)), note: '本月工资到账', createdAt: Date.now() - 800000 },
      { type: 'expense', amount: 2200, categoryId: 'exp_home', date: mkDate(Math.min(day - 1, 9)), note: '本月房租与物业', createdAt: Date.now() - 700000 },
      { type: 'expense', amount: 42.5, categoryId: 'exp_food', date: mkDate(4), note: '牛肉面加小菜', createdAt: Date.now() - 600000 },
      { type: 'expense', amount: 19.9, categoryId: 'exp_drink', date: mkDate(3), note: '生椰拿铁', createdAt: Date.now() - 500000 },
      { type: 'expense', amount: 158, categoryId: 'exp_shop', date: mkDate(2), note: '超市采购水果日用品', createdAt: Date.now() - 400000 },
      { type: 'expense', amount: 12, categoryId: 'exp_traffic', date: mkDate(1), note: '地铁通勤往返', createdAt: Date.now() - 300000 },
      { type: 'expense', amount: 68, categoryId: 'exp_food', date: mkDate(1), note: '和朋友晚饭', createdAt: Date.now() - 200000 },
      { type: 'expense', amount: 26, categoryId: 'exp_food', date: mkDate(0), note: '今日午餐轻食', createdAt: Date.now() - 100000 }
    ]

    await storage.bulkAddTransactions(demoTx)
    await storage.bulkPutBudgets([
      { id: 'total', scope: 'total', categoryId: '', amount: 4500 },
      { id: 'cat_exp_food', scope: 'category', categoryId: 'exp_food', amount: 1200 },
      { id: 'cat_exp_drink', scope: 'category', categoryId: 'exp_drink', amount: 300 },
      { id: 'cat_exp_shop', scope: 'category', categoryId: 'exp_shop', amount: 600 }
    ])

    const rulesCount = await storage.countRecurringRules()
    if (rulesCount === 0) {
      await storage.addRecurringRule({
        name: '手机话费套餐',
        type: 'expense',
        amount: 59,
        categoryId: 'exp_home',
        note: '每月固定话费',
        dayOfMonth: Math.min(day, 28),
        enabled: true,
        lastProcessedMonth: ''
      })
    }

    await reloadAll()
    showToast('已载入示例账单与待入账提醒')
  }

  async function clearAllTransactions() {
    await storage.clearTransactions()
    await reloadAll()
    showToast('已清空所有账单记录')
  }

  // ===== 批量多选操作 =====

  /** 批量修改分类 / 追加标签（changes: { categoryId?, tags? }） */
  async function bulkUpdateTransactions(ids, changes) {
    if (!ids?.length) return 0
    let count = 0
    for (const id of ids) {
      const tx = await storage.getTransaction(id)
      if (!tx) continue
      const next = { ...tx }
      if (changes.categoryId) next.categoryId = changes.categoryId
      if (Array.isArray(changes.tags) && changes.tags.length) {
        next.tags = [...new Set([...(next.tags || []), ...changes.tags])]
      }
      await storage.putTransaction(next)
      count++
    }
    await reloadTransactions()
    return count
  }

  /** 批量删除（支持 5 秒撤销） */
  async function bulkDeleteTransactions(ids, withUndo = true) {
    if (!ids?.length) return 0
    const originals = []
    for (const id of ids) {
      const tx = await storage.getTransaction(id)
      if (!tx) continue
      originals.push(tx)
      await storage.deleteTransaction(id)
    }
    await reloadTransactions()

    // 小票清理：支持撤销时延迟清理，撤销立即取消
    const receiptPaths = originals.map((tx) => tx.receiptPath).filter(Boolean)
    let receiptTimer = null
    const cleanupReceipts = () => {
      for (const p of receiptPaths) deleteReceiptFile(p).catch(() => {})
    }
    if (receiptPaths.length) {
      if (withUndo) {
        receiptTimer = setTimeout(cleanupReceipts, 5200)
      } else {
        cleanupReceipts()
      }
    }

    if (withUndo && originals.length) {
      showToast(
        `已删除 ${originals.length} 笔账单`,
        {
          label: '撤销',
          handler: async () => {
            if (receiptTimer) {
              clearTimeout(receiptTimer)
              receiptTimer = null
            }
            for (const tx of originals) await storage.putTransaction(tx)
            await reloadTransactions()
            showToast('已恢复所选账单')
          }
        },
        5000
      )
    }
    return originals.length
  }

  return {
    initialized,
    transactions,
    categories,
    budgets,
    templates,
    recurringRules,
    toastMessage,
    toastAction,
    categoryMap,
    expenseCategories,
    incomeCategories,
    totalBudget,
    categoryBudgetMap,
    pendingRecurring,
    init,
    reloadAll,
    saveTransaction,
    bulkAddTransactions,
    deleteTransaction,
    duplicateTransaction,
    getFrequentNotes,
    saveCategory,
    reorderCategories,
    deleteCategory,
    setTotalBudget,
    setCategoryBudget,
    saveTemplate,
    deleteTemplate,
    saveRecurringRule,
    deleteRecurringRule,
    confirmPendingRecurring,
    skipPendingRecurring,
    seedDemoData,
    clearAllTransactions,
    bulkUpdateTransactions,
    bulkDeleteTransactions,
    accounts,
    accountsEnabled,
    accountMap,
    accountBalances,
    totalAssets,
    setAccountsEnabled,
    saveAccount,
    deleteAccount
  }
}
