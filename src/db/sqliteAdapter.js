// 原生 SQLite 持久化适配层（@capacitor-community/sqlite）
// 表结构与 Dexie 5 张表一致，规避 WebView IndexedDB 被系统清理的风险
import { CapacitorSQLite } from '@capacitor-community/sqlite'

const DB_NAME = 'warm_ledger'
const MIGRATED_KEY = 'warm_ledger_sqlite_migrated_v1'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  categoryId TEXT NOT NULL,
  date TEXT NOT NULL,
  note TEXT DEFAULT '',
  createdAt INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions (date);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions (categoryId);
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  icon TEXT DEFAULT 'more',
  color TEXT DEFAULT '#D97757',
  bg TEXT DEFAULT '#FCEEE8',
  sortOrder INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  categoryId TEXT DEFAULT '',
  amount REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  categoryId TEXT NOT NULL,
  note TEXT DEFAULT '',
  sortOrder INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recurringRules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  categoryId TEXT NOT NULL,
  note TEXT DEFAULT '',
  dayOfMonth INTEGER DEFAULT 1,
  enabled INTEGER DEFAULT 1,
  lastProcessedMonth TEXT DEFAULT ''
);
`

let readyPromise = null

/** 初始化连接与表结构，并执行一次 IndexedDB → SQLite 无损迁移 */
export function initSqlite() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await CapacitorSQLite.createConnection({
        database: DB_NAME,
        encrypted: false,
        mode: 'no-encryption',
        version: 1,
        readonly: false
      })
      await CapacitorSQLite.open({ database: DB_NAME })
      await CapacitorSQLite.execute({ database: DB_NAME, statements: SCHEMA })
      await migrateFromDexieIfNeeded()
    })()
  }
  return readyPromise
}

async function query(statement, values = []) {
  const res = await CapacitorSQLite.query({ database: DB_NAME, statement, values })
  return res?.values || []
}

async function run(statement, values = []) {
  const res = await CapacitorSQLite.run({ database: DB_NAME, statement, values })
  return res?.changes || { changes: 0 }
}

// ===== 行映射：SQLite 行 → 业务对象 =====

function mapTx(r) {
  return {
    id: r.id,
    type: r.type,
    amount: r.amount,
    categoryId: r.categoryId,
    date: r.date,
    note: r.note || '',
    createdAt: r.createdAt || 0
  }
}

function mapRule(r) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    amount: r.amount,
    categoryId: r.categoryId,
    note: r.note || '',
    dayOfMonth: r.dayOfMonth || 1,
    enabled: Boolean(r.enabled),
    lastProcessedMonth: r.lastProcessedMonth || ''
  }
}

function boolInt(v) {
  return v ? 1 : 0
}

// ===== 通用插入：有 id 走显式主键，无 id 走自增 =====

async function insertRow(table, record, columns) {
  if (record.id != null) {
    const cols = ['id', ...columns]
    const sql = `INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`
    const values = cols.map((c) => {
      const v = record[c]
      return c === 'enabled' ? boolInt(v) : v
    })
    await run(sql, values)
  } else {
    const sql = `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`
    const values = columns.map((c) => {
      const v = record[c]
      return c === 'enabled' ? boolInt(v) : v
    })
    await run(sql, values)
  }
}

const TX_COLS = ['type', 'amount', 'categoryId', 'date', 'note', 'createdAt']
const CAT_COLS = ['name', 'type', 'icon', 'color', 'bg', 'sortOrder']
const BUDGET_COLS = ['scope', 'categoryId', 'amount']
const TPL_COLS = ['name', 'type', 'amount', 'categoryId', 'note', 'sortOrder']
const RULE_COLS = ['name', 'type', 'amount', 'categoryId', 'note', 'dayOfMonth', 'enabled', 'lastProcessedMonth']

async function countRows(table, where = '', values = []) {
  const rows = await query(`SELECT COUNT(*) AS c FROM ${table} ${where}`, values)
  return Number(rows[0]?.c) || 0
}

// ===== 对外仓储实现（与 dexieBackend 方法签名一致） =====

export const sqliteBackend = {
  // ----- transactions -----
  async getTransactionsByDateDesc() {
    const rows = await query('SELECT * FROM transactions ORDER BY date DESC, createdAt DESC')
    return rows.map(mapTx)
  },
  async getTransaction(id) {
    const rows = await query('SELECT * FROM transactions WHERE id = ?', [id])
    return rows.length ? mapTx(rows[0]) : undefined
  },
  async putTransaction(record) {
    await insertRow('transactions', record, TX_COLS)
  },
  async addTransaction(record) {
    await insertRow('transactions', record, TX_COLS)
  },
  async bulkAddTransactions(records) {
    for (const r of records) await insertRow('transactions', r, TX_COLS)
  },
  async deleteTransaction(id) {
    await run('DELETE FROM transactions WHERE id = ?', [id])
  },
  async clearTransactions() {
    await run('DELETE FROM transactions')
  },
  async countTransactions() {
    return countRows('transactions')
  },
  async countTransactionsByCategory(categoryId) {
    return countRows('transactions', 'WHERE categoryId = ?', [categoryId])
  },

  // ----- categories -----
  async getCategoriesByOrder() {
    return query('SELECT * FROM categories ORDER BY sortOrder ASC')
  },
  async putCategory(record) {
    await insertRow('categories', record, CAT_COLS)
  },
  async bulkPutCategories(records) {
    for (const r of records) await insertRow('categories', r, CAT_COLS)
  },
  async updateCategory(id, changes) {
    const keys = Object.keys(changes)
    if (!keys.length) return
    await run(
      `UPDATE categories SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map((k) => changes[k]), id]
    )
  },
  async deleteCategory(id) {
    await run('DELETE FROM categories WHERE id = ?', [id])
  },

  // ----- budgets -----
  async getBudgets() {
    return query('SELECT * FROM budgets')
  },
  async putBudget(record) {
    await insertRow('budgets', record, BUDGET_COLS)
  },
  async bulkPutBudgets(records) {
    for (const r of records) await insertRow('budgets', r, BUDGET_COLS)
  },
  async deleteBudget(id) {
    await run('DELETE FROM budgets WHERE id = ?', [id])
  },

  // ----- templates -----
  async getTemplatesByOrder() {
    return query('SELECT * FROM templates ORDER BY sortOrder ASC')
  },
  async putTemplate(record) {
    await insertRow('templates', record, TPL_COLS)
  },
  async addTemplate(record) {
    await insertRow('templates', record, TPL_COLS)
  },
  async bulkAddTemplates(records) {
    for (const r of records) await insertRow('templates', r, TPL_COLS)
  },
  async deleteTemplate(id) {
    await run('DELETE FROM templates WHERE id = ?', [id])
  },
  async countTemplates() {
    return countRows('templates')
  },
  async countTemplatesByCategory(categoryId) {
    return countRows('templates', 'WHERE categoryId = ?', [categoryId])
  },

  // ----- recurringRules -----
  async getRecurringRules() {
    const rows = await query('SELECT * FROM recurringRules ORDER BY id ASC')
    return rows.map(mapRule)
  },
  async putRecurringRule(record) {
    await insertRow('recurringRules', record, RULE_COLS)
  },
  async addRecurringRule(record) {
    await insertRow('recurringRules', record, RULE_COLS)
  },
  async bulkAddRecurringRules(records) {
    for (const r of records) await insertRow('recurringRules', r, RULE_COLS)
  },
  async updateRecurringRule(id, changes) {
    const keys = Object.keys(changes)
    if (!keys.length) return
    const values = keys.map((k) => (k === 'enabled' ? boolInt(changes[k]) : changes[k]))
    await run(
      `UPDATE recurringRules SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      [...values, id]
    )
  },
  async deleteRecurringRule(id) {
    await run('DELETE FROM recurringRules WHERE id = ?', [id])
  },
  async countRecurringRules() {
    return countRows('recurringRules')
  },
  async countRulesByCategory(categoryId) {
    return countRows('recurringRules', 'WHERE categoryId = ?', [categoryId])
  },

  // ----- 备份 / 恢复 -----
  async getAllData() {
    const [transactions, categories, budgets, templates, recurringRules] = await Promise.all([
      this.getTransactionsByDateDesc(),
      this.getCategoriesByOrder(),
      this.getBudgets(),
      this.getTemplatesByOrder(),
      this.getRecurringRules()
    ])
    return { transactions, categories, budgets, templates, recurringRules }
  },
  async replaceAllData({ transactions, categories, budgets, templates, recurringRules }) {
    await run('DELETE FROM transactions')
    await run('DELETE FROM categories')
    await run('DELETE FROM budgets')
    await run('DELETE FROM templates')
    await run('DELETE FROM recurringRules')
    for (const r of categories || []) await insertRow('categories', r, CAT_COLS)
    for (const r of transactions || []) await insertRow('transactions', r, TX_COLS)
    for (const r of budgets || []) await insertRow('budgets', r, BUDGET_COLS)
    for (const r of templates || []) await insertRow('templates', r, TPL_COLS)
    for (const r of recurringRules || []) await insertRow('recurringRules', r, RULE_COLS)
  }
}

// ===== IndexedDB → SQLite 无损自动迁移 =====

async function migrateFromDexieIfNeeded() {
  if (localStorage.getItem(MIGRATED_KEY)) return
  try {
    // 动态引入 Dexie，读取 WebView IndexedDB 中的历史数据
    const { db } = await import('./index')
    const [dexieTxs, dexieCats, dexieBudgets, dexieTpls, dexieRules] = await Promise.all([
      db.transactions.toArray(),
      db.categories.toArray(),
      db.budgets.toArray(),
      db.templates.toArray(),
      db.recurringRules.toArray()
    ])

    const dexieTotal =
      dexieTxs.length + dexieCats.length + dexieBudgets.length + dexieTpls.length + dexieRules.length
    if (dexieTotal > 0) {
      const sqlTotal = await countRows('transactions')
      const sqlCats = await countRows('categories')
      const sqlTpls = await countRows('templates')
      const sqlRules = await countRows('recurringRules')
      if (sqlTotal + sqlCats + sqlTpls + sqlRules === 0) {
        await sqliteBackend.replaceAllData({
          transactions: dexieTxs,
          categories: dexieCats,
          budgets: dexieBudgets,
          templates: dexieTpls,
          recurringRules: dexieRules
        })
      }
    }
    localStorage.setItem(MIGRATED_KEY, '1')
  } catch (err) {
    // 迁移失败不阻塞启动，下次启动重试
    console.warn('[warm-ledger] SQLite 迁移失败，将在下次启动重试:', err)
  }
}
