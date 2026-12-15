// Dexie 数据库定义（Web / PWA 使用；Android App 由 storage.js 切换到原生 SQLite）
import Dexie from 'dexie'

export const db = new Dexie('WarmLedgerDB')

db.version(1).stores({
  transactions: '++id, type, categoryId, date, createdAt',
  categories: 'id, type, sortOrder',
  budgets: 'id, scope, categoryId',
  templates: '++id, sortOrder',
  recurringRules: '++id, enabled, dayOfMonth'
})

// v2：新增 externalId（微信/支付宝交易单号）索引，用于导入精准去重
db.version(2)
  .stores({
    transactions: '++id, type, categoryId, date, createdAt, externalId',
    categories: 'id, type, sortOrder',
    budgets: 'id, scope, categoryId',
    templates: '++id, sortOrder',
    recurringRules: '++id, enabled, dayOfMonth'
  })
  .upgrade(() => {})
