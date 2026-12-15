import Dexie from 'dexie'
import { DEFAULT_CATEGORIES, DEFAULT_TEMPLATES } from '../constants/icons'

export const db = new Dexie('WarmLedgerDB')

db.version(1).stores({
  transactions: '++id, type, categoryId, date, createdAt',
  categories: 'id, type, sortOrder',
  budgets: 'id, scope, categoryId',
  templates: '++id, sortOrder',
  recurringRules: '++id, enabled, dayOfMonth'
})

const CAT_SEED_VERSION_KEY = 'warm_ledger_cat_seed_v2'

export async function ensureSeedData() {
  const existingCats = await db.categories.toArray()
  if (existingCats.length === 0) {
    await db.categories.bulkPut(DEFAULT_CATEGORIES)
    localStorage.setItem(CAT_SEED_VERSION_KEY, '1')
  } else if (!localStorage.getItem(CAT_SEED_VERSION_KEY)) {
    // 兼容老版本：补齐新增的内置默认分类，不覆盖用户已有修改
    const existingIds = new Set(existingCats.map((c) => c.id))
    const missing = DEFAULT_CATEGORIES.filter((c) => !existingIds.has(c.id))
    if (missing.length) {
      await db.categories.bulkPut(missing)
    }
    // 将“其他支出”保持在靠后排序
    const otherCat = existingCats.find((c) => c.id === 'exp_other')
    if (otherCat && otherCat.sortOrder < 20) {
      await db.categories.update('exp_other', { sortOrder: 20 })
    }
    localStorage.setItem(CAT_SEED_VERSION_KEY, '1')
  }

  const tplCount = await db.templates.count()
  const txCount = await db.transactions.count()
  if (tplCount === 0 && txCount === 0) {
    await db.templates.bulkAdd(DEFAULT_TEMPLATES)
  }
}
