// 统一数据仓储：Web / PWA 走 Dexie（IndexedDB），Android App 走原生 SQLite
// 上层（useLedger / backup）只调用本模块，视图组件零改动
import { isNativeApp } from '../platform/native'
import { db } from './index'
import { sqliteBackend, initSqlite } from './sqliteAdapter'
import { DEFAULT_CATEGORIES, DEFAULT_TEMPLATES } from '../constants/icons'

// ===== Web 端 Dexie 后端 =====

const dexieBackend = {
  // transactions
  getTransactionsByDateDesc: () => db.transactions.orderBy('date').reverse().toArray(),
  getTransaction: (id) => db.transactions.get(id),
  putTransaction: (record) => db.transactions.put(record),
  addTransaction: (record) => db.transactions.add(record),
  bulkAddTransactions: (records) => db.transactions.bulkAdd(records),
  deleteTransaction: (id) => db.transactions.delete(id),
  clearTransactions: () => db.transactions.clear(),
  countTransactions: () => db.transactions.count(),
  countTransactionsByCategory: (cid) => db.transactions.where('categoryId').equals(cid).count(),

  // categories
  getCategoriesByOrder: () => db.categories.orderBy('sortOrder').toArray(),
  putCategory: (record) => db.categories.put(record),
  bulkPutCategories: (records) => db.categories.bulkPut(records),
  updateCategory: (id, changes) => db.categories.update(id, changes),
  deleteCategory: (id) => db.categories.delete(id),

  // budgets
  getBudgets: () => db.budgets.toArray(),
  putBudget: (record) => db.budgets.put(record),
  bulkPutBudgets: (records) => db.budgets.bulkPut(records),
  deleteBudget: (id) => db.budgets.delete(id),

  // templates
  getTemplatesByOrder: () => db.templates.orderBy('sortOrder').toArray(),
  putTemplate: (record) => db.templates.put(record),
  addTemplate: (record) => db.templates.add(record),
  bulkAddTemplates: (records) => db.templates.bulkAdd(records),
  deleteTemplate: (id) => db.templates.delete(id),
  countTemplates: () => db.templates.count(),
  countTemplatesByCategory: (cid) => db.templates.filter((t) => t.categoryId === cid).count(),

  // recurringRules
  getRecurringRules: () => db.recurringRules.toArray(),
  putRecurringRule: (record) => db.recurringRules.put(record),
  addRecurringRule: (record) => db.recurringRules.add(record),
  bulkAddRecurringRules: (records) => db.recurringRules.bulkAdd(records),
  updateRecurringRule: (id, changes) => db.recurringRules.update(id, changes),
  deleteRecurringRule: (id) => db.recurringRules.delete(id),
  countRecurringRules: () => db.recurringRules.count(),
  countRulesByCategory: (cid) => db.recurringRules.filter((r) => r.categoryId === cid).count(),

  // 备份 / 恢复（Dexie 事务保证原子性）
  getAllData: async () => {
    const [transactions, categories, budgets, templates, recurringRules, accounts] = await Promise.all([
      db.transactions.toArray(),
      db.categories.toArray(),
      db.budgets.toArray(),
      db.templates.toArray(),
      db.recurringRules.toArray(),
      db.accounts.toArray()
    ])
    return { transactions, categories, budgets, templates, recurringRules, accounts }
  },
  replaceAllData: async ({ transactions, categories, budgets, templates, recurringRules, accounts }) => {
    await db.transaction(
      'rw',
      db.transactions,
      db.categories,
      db.budgets,
      db.templates,
      db.recurringRules,
      db.accounts,
      async () => {
        await db.transactions.clear()
        await db.categories.clear()
        await db.budgets.clear()
        await db.templates.clear()
        await db.recurringRules.clear()
        await db.accounts.clear()
        if (categories?.length) await db.categories.bulkPut(categories)
        if (transactions?.length) await db.transactions.bulkPut(transactions)
        if (budgets?.length) await db.budgets.bulkPut(budgets)
        if (templates?.length) await db.templates.bulkPut(templates)
        if (recurringRules?.length) await db.recurringRules.bulkPut(recurringRules)
        if (accounts?.length) await db.accounts.bulkPut(accounts)
      }
    )
  },

  // ----- accounts（多账户资产） -----
  getAccounts: () => db.accounts.orderBy('sortOrder').toArray(),
  putAccount: (record) => db.accounts.put(record),
  bulkPutAccounts: (records) => db.accounts.bulkPut(records),
  deleteAccount: (id) => db.accounts.delete(id),

  // ----- receipts（Web 端小票照片，Native 端走文件系统） -----
  putReceipt: (path, blob) => db.receipts.put({ path, blob }),
  getReceipt: (path) => db.receipts.get(path),
  deleteReceipt: (path) => db.receipts.delete(path)
}

const STORAGE_METHODS = [
  'getTransactionsByDateDesc',
  'getTransaction',
  'putTransaction',
  'addTransaction',
  'bulkAddTransactions',
  'deleteTransaction',
  'clearTransactions',
  'countTransactions',
  'countTransactionsByCategory',
  'getCategoriesByOrder',
  'putCategory',
  'bulkPutCategories',
  'updateCategory',
  'deleteCategory',
  'getBudgets',
  'putBudget',
  'bulkPutBudgets',
  'deleteBudget',
  'getTemplatesByOrder',
  'putTemplate',
  'addTemplate',
  'bulkAddTemplates',
  'deleteTemplate',
  'countTemplates',
  'countTemplatesByCategory',
  'getRecurringRules',
  'putRecurringRule',
  'addRecurringRule',
  'bulkAddRecurringRules',
  'updateRecurringRule',
  'deleteRecurringRule',
  'countRecurringRules',
  'countRulesByCategory',
  'getAccounts',
  'putAccount',
  'bulkPutAccounts',
  'deleteAccount',
  'putReceipt',
  'getReceipt',
  'deleteReceipt',
  'getAllData',
  'replaceAllData'
]

let nativeReady = null

async function backend() {
  if (!isNativeApp()) return dexieBackend
  if (!nativeReady) nativeReady = initSqlite()
  await nativeReady
  return sqliteBackend
}

export const storage = Object.fromEntries(
  STORAGE_METHODS.map((name) => [
    name,
    (...args) => backend().then((b) => b[name](...args))
  ])
)

// ===== 内置分类 / 模板种子数据（原 db/index.js 逻辑，改走统一仓储） =====

const CAT_SEED_VERSION_KEY = 'warm_ledger_cat_seed_v2'

export async function ensureSeedData() {
  const existingCats = await storage.getCategoriesByOrder()
  if (existingCats.length === 0) {
    await storage.bulkPutCategories(DEFAULT_CATEGORIES)
    localStorage.setItem(CAT_SEED_VERSION_KEY, '1')
  } else if (!localStorage.getItem(CAT_SEED_VERSION_KEY)) {
    // 兼容老版本：补齐新增的内置默认分类，不覆盖用户已有修改
    const existingIds = new Set(existingCats.map((c) => c.id))
    const missing = DEFAULT_CATEGORIES.filter((c) => !existingIds.has(c.id))
    if (missing.length) {
      await storage.bulkPutCategories(missing)
    }
    // 将“其他支出”保持在靠后排序
    const otherCat = existingCats.find((c) => c.id === 'exp_other')
    if (otherCat && otherCat.sortOrder < 20) {
      await storage.updateCategory('exp_other', { sortOrder: 20 })
    }
    localStorage.setItem(CAT_SEED_VERSION_KEY, '1')
  }

  const [tplCount, txTotal] = await Promise.all([storage.countTemplates(), storage.countTransactions()])
  if (tplCount === 0 && txTotal === 0) {
    await storage.bulkAddTemplates(DEFAULT_TEMPLATES)
  }
}
