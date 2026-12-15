import { ref, computed } from 'vue'
import { db, ensureSeedData } from '../db'
import { getCurrentMonthStr, getTodayStr, getDaysInMonth, toDateStr } from '../utils/format'

const initialized = ref(false)
const transactions = ref([])
const categories = ref([])
const budgets = ref([])
const templates = ref([])
const recurringRules = ref([])
const toastMessage = ref('')
const toastAction = ref(null) // { label: string, handler: () => void }
let toastTimer = null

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

async function reloadTransactions() {
  // 利用 IndexedDB date 索引倒序读取，减少排序开销
  const txs = await db.transactions.orderBy('date').reverse().toArray()
  transactions.value = txs.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date)
    return (b.createdAt || 0) - (a.createdAt || 0)
  })
}

async function reloadCategories() {
  const cats = await db.categories.orderBy('sortOrder').toArray()
  categories.value = cats
}

async function reloadBudgets() {
  budgets.value = await db.budgets.toArray()
}

async function reloadTemplates() {
  templates.value = await db.templates.orderBy('sortOrder').toArray()
}

async function reloadRecurringRules() {
  recurringRules.value = await db.recurringRules.toArray()
}

async function reloadAll() {
  await Promise.all([
    reloadTransactions(),
    reloadCategories(),
    reloadBudgets(),
    reloadTemplates(),
    reloadRecurringRules()
  ])
}

export function useLedger() {
  async function init() {
    if (initialized.value) return
    await ensureSeedData()
    await reloadAll()
    initialized.value = true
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

  async function saveTransaction(payload) {
    const record = {
      type: payload.type,
      amount: Math.round(Number(payload.amount) * 100) / 100,
      categoryId: payload.categoryId,
      date: payload.date || getTodayStr(),
      note: (payload.note || '').trim(),
      createdAt: payload.createdAt || Date.now()
    }
    if (payload.id) {
      await db.transactions.put({ ...record, id: payload.id })
    } else {
      await db.transactions.add(record)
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
      createdAt: baseTime - idx
    }))
    await db.transactions.bulkAdd(records)
    await reloadTransactions()
    return records.length
  }

  async function deleteTransaction(id, withUndo = true) {
    const existing = await db.transactions.get(id)
    if (!existing) return
    await db.transactions.delete(id)
    await reloadTransactions()

    if (withUndo) {
      showToast(
        '已删除该笔账单',
        {
          label: '撤销',
          handler: async () => {
            await db.transactions.put(existing)
            await reloadTransactions()
            showToast('已恢复该笔账单')
          }
        },
        5000
      )
    }
  }

  async function duplicateTransaction(tx) {
    await db.transactions.add({
      type: tx.type,
      amount: Number(tx.amount),
      categoryId: tx.categoryId,
      date: getTodayStr(),
      note: tx.note || '',
      createdAt: Date.now()
    })
    await reloadTransactions()
    showToast('已再记一笔到今天')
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

    await db.categories.put({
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

    await db.categories.bulkPut(updated)
    await reloadCategories()
  }

  async function deleteCategory(id) {
    const [txCount, tplCount, ruleCount] = await Promise.all([
      db.transactions.where('categoryId').equals(id).count(),
      db.templates.filter((t) => t.categoryId === id).count(),
      db.recurringRules.filter((r) => r.categoryId === id).count()
    ])
    if (txCount > 0) {
      throw new Error(`该分类下已有 ${txCount} 条账单记录，无法直接删除`)
    }
    if (tplCount > 0 || ruleCount > 0) {
      throw new Error('该分类仍被快捷模板或周期账单使用，请先修改对应模板或规则')
    }
    await db.categories.delete(id)
    await reloadCategories()
  }

  async function setTotalBudget(amount) {
    const num = Math.max(0, Math.round(Number(amount) * 100) / 100)
    await db.budgets.put({ id: 'total', scope: 'total', categoryId: '', amount: num })
    await reloadBudgets()
  }

  async function setCategoryBudget(categoryId, amount) {
    const num = Math.max(0, Math.round(Number(amount) * 100) / 100)
    const id = `cat_${categoryId}`
    if (num <= 0) {
      await db.budgets.delete(id)
    } else {
      await db.budgets.put({ id, scope: 'category', categoryId, amount: num })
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
      await db.templates.put({ ...record, id: tpl.id })
    } else {
      await db.templates.add(record)
    }
    await reloadTemplates()
  }

  async function deleteTemplate(id) {
    await db.templates.delete(id)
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
      await db.recurringRules.put({ ...record, id: rule.id })
    } else {
      await db.recurringRules.add(record)
    }
    await reloadRecurringRules()
  }

  async function deleteRecurringRule(id) {
    await db.recurringRules.delete(id)
    await reloadRecurringRules()
  }

  async function confirmPendingRecurring(rule) {
    const currentMonth = getCurrentMonthStr()
    await db.transaction('rw', db.transactions, db.recurringRules, async () => {
      await db.transactions.add({
        type: rule.type,
        amount: rule.amount,
        categoryId: rule.categoryId,
        date: rule.dueDate || getTodayStr(),
        note: rule.note || `${rule.name}（周期入账）`,
        createdAt: Date.now()
      })
      await db.recurringRules.update(rule.id, { lastProcessedMonth: currentMonth })
    })
    await Promise.all([reloadTransactions(), reloadRecurringRules()])
    showToast(`已入账：${rule.name}`)
  }

  async function skipPendingRecurring(rule) {
    const currentMonth = getCurrentMonthStr()
    await db.recurringRules.update(rule.id, { lastProcessedMonth: currentMonth })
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

    await db.transactions.bulkAdd(demoTx)
    await db.budgets.bulkPut([
      { id: 'total', scope: 'total', categoryId: '', amount: 4500 },
      { id: 'cat_exp_food', scope: 'category', categoryId: 'exp_food', amount: 1200 },
      { id: 'cat_exp_drink', scope: 'category', categoryId: 'exp_drink', amount: 300 },
      { id: 'cat_exp_shop', scope: 'category', categoryId: 'exp_shop', amount: 600 }
    ])

    const rulesCount = await db.recurringRules.count()
    if (rulesCount === 0) {
      await db.recurringRules.add({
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
    await db.transactions.clear()
    await reloadAll()
    showToast('已清空所有账单记录')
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
    clearAllTransactions
  }
}
