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
