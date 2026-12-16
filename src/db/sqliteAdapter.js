// 原生 SQLite 持久化适配层（@capacitor-community/sqlite）
// 表结构与 Dexie 5 张表一致，规避 WebView IndexedDB 被系统清理的风险
// 全量恢复 / 批量写入统一走 executeSet({ transaction: true })，保证原子性与性能
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite'
import { db } from './index'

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
  createdAt INTEGER DEFAULT 0,
  externalId TEXT DEFAULT '',
  txTime TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  accountId TEXT DEFAULT '',
  toAccountId TEXT DEFAULT '',
  receiptPath TEXT DEFAULT ''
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
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT DEFAULT 'cash',
  initialBalance REAL DEFAULT 0,
  icon TEXT DEFAULT 'more',
  color TEXT DEFAULT '#D97757',
  sortOrder INTEGER DEFAULT 0
);
`

let readyPromise = null
let connection = null // SQLiteDBConnection 实例

/** 幂等获取连接：WebView 重建（热重载/切后台回收）后可安全重入 */
async function ensureConnection() {
  if (connection) return connection
  const helper = new SQLiteConnection(CapacitorSQLite)
  // 热更新 setServerBasePath 只重载 WebView 页面，原生端 dbDict 仍保留旧连接，
  // 而新页面 JS 侧 _connectionDict 为空，直接 createConnection 会抛 "Connection already exists"。
  // 先做一致性清理：原生无连接时无害，有残留连接时自动关闭（不删库）后重新创建。
  try {
    await helper.checkConnectionsConsistency()
  } catch {
    // 插件一致性检查异常不阻塞主流程，后续还有 createConnection 的兜底重试
  }
  const isConn = await helper.isConnection(DB_NAME, false)
  if (!isConn?.result) {
    try {
      await helper.createConnection(DB_NAME, false, 'no-encryption', 1, false)
    } catch (err) {
      if (/already exists/i.test(String(err?.message || err))) {
        // 兜底：原生残留连接关闭后重试创建
        await helper.checkConnectionsConsistency().catch(() => {})
        await helper.createConnection(DB_NAME, false, 'no-encryption', 1, false)
      } else {
        throw err
      }
    }
  }
  connection = await helper.retrieveConnection(DB_NAME, false)
  const isOpen = await connection.isDBOpen()
  if (!isOpen?.result) {
    await connection.open()
  }
  return connection
}

/** 热更新重载前优雅关闭连接并清空缓存，避免原生残留句柄影响新页面初始化 */
export async function closeSqliteConnection() {
  const conn = connection
  connection = null
  readyPromise = null
  if (!conn) return
  try {
    // closeConnection 会关闭文件句柄并从原生端 dbDict 移除连接记录
    const helper = new SQLiteConnection(CapacitorSQLite)
    await helper.closeConnection(DB_NAME, false)
  } catch {
    try {
      const isOpen = await conn.isDBOpen()
      if (isOpen?.result) await conn.close()
    } catch {
      // 已关闭或连接失效时安全忽略
    }
  }
}

/** 初始化连接与表结构，并执行一次 IndexedDB → SQLite 无损迁移；失败可重试 */
export function initSqlite() {
  if (!readyPromise) {
    readyPromise = (async () => {
      try {
        const conn = await ensureConnection()
        await conn.execute(SCHEMA)
        await ensureColumns(conn)
        await migrateFromDexieIfNeeded(conn)
      } catch (err) {
        // 重置缓存，允许下次调用重试，避免单次异常永久瘫痪
        connection = null
        readyPromise = null
        throw err
      }
    })()
  }
  return readyPromise
}

async function backend() {
  await initSqlite()
  return connection
}

// 老库幂等热升级：PRAGMA 检测缺失列后 ALTER TABLE 补齐，已有数据 100% 保留
const OPTIONAL_TX_COLUMNS = [
  { name: 'externalId', ddl: 'TEXT DEFAULT \'\'' },
  { name: 'txTime', ddl: 'TEXT DEFAULT \'\'' },
  { name: 'tags', ddl: "TEXT DEFAULT '[]'" },
  { name: 'accountId', ddl: 'TEXT DEFAULT \'\'' },
  { name: 'toAccountId', ddl: 'TEXT DEFAULT \'\'' },
  { name: 'receiptPath', ddl: 'TEXT DEFAULT \'\'' }
]

async function ensureColumns(conn) {
  const info = await conn.query('PRAGMA table_info(transactions)')
  const existing = new Set((info?.values || []).map((r) => r.name))
  for (const col of OPTIONAL_TX_COLUMNS) {
    if (!existing.has(col.name)) {
      await conn.execute(`ALTER TABLE transactions ADD COLUMN ${col.name} ${col.ddl}`)
    }
  }
  // 索引必须在补列之后创建：老库升级时 SCHEMA 中的 CREATE TABLE IF NOT EXISTS 不会新增列
  await conn.execute('CREATE INDEX IF NOT EXISTS idx_tx_external_id ON transactions (externalId)')
}

async function query(statement, values = []) {
  const conn = await backend()
  const res = await conn.query(statement, values)
  return res?.values || []
}

async function run(statement, values = []) {
  const conn = await backend()
  const res = await conn.run(statement, values)
  return res?.changes || { changes: 0 }
}

// ===== 行映射：SQLite 行 → 业务对象 =====

function parseTags(raw) {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    } catch {
      // 旧数据损坏时回退空数组
    }
  }
  return []
}

function mapTx(r) {
  return {
    id: r.id,
    type: r.type,
    amount: r.amount,
    categoryId: r.categoryId,
    date: r.date,
    note: r.note || '',
    createdAt: r.createdAt || 0,
    externalId: r.externalId || '',
    txTime: r.txTime || '',
    tags: parseTags(r.tags),
    accountId: r.accountId || '',
    toAccountId: r.toAccountId || '',
    receiptPath: r.receiptPath || ''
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

/** 空值归一化：undefined/null 统一转默认值，布尔转 0/1，tags 数组转 JSON 字符串 */
function normalizeValue(col, v) {
  if (col === 'enabled') return boolInt(v)
  if (col === 'tags') return JSON.stringify(Array.isArray(v) ? v : [])
  if (v === undefined || v === null || v === '') {
    if (col === 'note' || col === 'lastProcessedMonth' || col === 'categoryId' ||
        col === 'externalId' || col === 'txTime' || col === 'accountId' || col === 'toAccountId' || col === 'receiptPath') return ''
    if (col === 'icon' || col === 'color' || col === 'bg') {
      return col === 'icon' ? 'more' : col === 'color' ? '#D97757' : '#FCEEE8'
    }
    if (col === 'createdAt' || col === 'sortOrder' || col === 'dayOfMonth' || col === 'initialBalance') return 0
    return null
  }
  return v
}

// 导出供烟雾测试与调试使用
export function buildSetItem(table, record, columns) {
  const withId = record.id != null
  const cols = withId ? ['id', ...columns] : [...columns]
  const values = cols.map((c) => normalizeValue(c, record[c]))
  const sql = withId
    ? `INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`
    : `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`
  return { statement: sql, values }
}

export const TX_COLS = ['type', 'amount', 'categoryId', 'date', 'note', 'createdAt', 'externalId', 'txTime', 'tags', 'accountId', 'toAccountId', 'receiptPath']
export const CAT_COLS = ['name', 'type', 'icon', 'color', 'bg', 'sortOrder']
export const BUDGET_COLS = ['scope', 'categoryId', 'amount']
export const TPL_COLS = ['name', 'type', 'amount', 'categoryId', 'note', 'sortOrder']
export const RULE_COLS = ['name', 'type', 'amount', 'categoryId', 'note', 'dayOfMonth', 'enabled', 'lastProcessedMonth']
export const ACCOUNT_COLS = ['name', 'type', 'initialBalance', 'icon', 'color', 'sortOrder']

// Native 端小票照片走文件系统，这里只做接口对称的内存兜底
const receiptFallback = new Map()

/** 单事务批量写入（千条级导入数十倍提速，失败自动回滚） */
async function executeSetAtomic(items) {
  const conn = await backend()
  await conn.executeSet(items, true)
}

async function bulkInsertSet(table, records, columns) {
  const items = (records || []).map((r) => buildSetItem(table, r, columns))
  if (!items.length) return
  await executeSetAtomic(items)
}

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
    await bulkInsertSet('transactions', [record], TX_COLS)
  },
  async addTransaction(record) {
    await bulkInsertSet('transactions', [record], TX_COLS)
  },
  async bulkAddTransactions(records) {
    await bulkInsertSet('transactions', records, TX_COLS)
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
    await bulkInsertSet('categories', [record], CAT_COLS)
  },
  async bulkPutCategories(records) {
    await bulkInsertSet('categories', records, CAT_COLS)
  },
  async updateCategory(id, changes) {
    const keys = Object.keys(changes)
    if (!keys.length) return
    await run(
      `UPDATE categories SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map((k) => normalizeValue(k, changes[k])), id]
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
    await bulkInsertSet('budgets', [record], BUDGET_COLS)
  },
  async bulkPutBudgets(records) {
    await bulkInsertSet('budgets', records, BUDGET_COLS)
  },
  async deleteBudget(id) {
    await run('DELETE FROM budgets WHERE id = ?', [id])
  },

  // ----- templates -----
  async getTemplatesByOrder() {
    return query('SELECT * FROM templates ORDER BY sortOrder ASC')
  },
  async putTemplate(record) {
    await bulkInsertSet('templates', [record], TPL_COLS)
  },
  async addTemplate(record) {
    await bulkInsertSet('templates', [record], TPL_COLS)
  },
  async bulkAddTemplates(records) {
    await bulkInsertSet('templates', records, TPL_COLS)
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
    await bulkInsertSet('recurringRules', [record], RULE_COLS)
  },
  async addRecurringRule(record) {
    await bulkInsertSet('recurringRules', [record], RULE_COLS)
  },
  async bulkAddRecurringRules(records) {
    await bulkInsertSet('recurringRules', records, RULE_COLS)
  },
  async updateRecurringRule(id, changes) {
    const keys = Object.keys(changes)
    if (!keys.length) return
    const values = keys.map((k) => normalizeValue(k, changes[k]))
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

  // ----- accounts（多账户资产） -----
  async getAccounts() {
    return query('SELECT * FROM accounts ORDER BY sortOrder ASC')
  },
  async putAccount(record) {
    await bulkInsertSet('accounts', [record], ACCOUNT_COLS)
  },
  async bulkPutAccounts(records) {
    await bulkInsertSet('accounts', records, ACCOUNT_COLS)
  },
  async deleteAccount(id) {
    await run('DELETE FROM accounts WHERE id = ?', [id])
  },

  // ----- receipts（Native 端照片保存在文件系统，这里仅为接口对称保留占位） -----
  async putReceipt(path, blob) {
    receiptFallback.set(path, blob)
  },
  async getReceipt(path) {
    return receiptFallback.get(path)
  },
  async deleteReceipt(path) {
    receiptFallback.delete(path)
  },

  // ----- 备份 / 恢复 -----
  async getAllData() {
    const [transactions, categories, budgets, templates, recurringRules, accounts] = await Promise.all([
      this.getTransactionsByDateDesc(),
      this.getCategoriesByOrder(),
      this.getBudgets(),
      this.getTemplatesByOrder(),
      this.getRecurringRules(),
      this.getAccounts()
    ])
    return { transactions, categories, budgets, templates, recurringRules, accounts }
  },
  /** 全量覆盖：清空 + 重写在单个事务内，失败自动回滚，绝不丢数据 */
  async replaceAllData(data) {
    await executeSetAtomic(buildReplaceAllSet(data))
  }
}

/**
 * 构建 executeSet 项数组（导出供烟雾测试）。
 * 注意：Android 原生 Database.java 强取 row.getJSONArray("values")，
 * 因此每条语句必须显式携带 values 数组（空语句也要 values: []），否则抛 JSONException。
 */
export function buildReplaceAllSet({ transactions, categories, budgets, templates, recurringRules, accounts }) {
  return [
    { statement: 'DELETE FROM transactions', values: [] },
    { statement: 'DELETE FROM categories', values: [] },
    { statement: 'DELETE FROM budgets', values: [] },
    { statement: 'DELETE FROM templates', values: [] },
    { statement: 'DELETE FROM recurringRules', values: [] },
    { statement: 'DELETE FROM accounts', values: [] },
    ...(categories || []).map((r) => buildSetItem('categories', r, CAT_COLS)),
    ...(transactions || []).map((r) => buildSetItem('transactions', r, TX_COLS)),
    ...(budgets || []).map((r) => buildSetItem('budgets', r, BUDGET_COLS)),
    ...(templates || []).map((r) => buildSetItem('templates', r, TPL_COLS)),
    ...(recurringRules || []).map((r) => buildSetItem('recurringRules', r, RULE_COLS)),
    ...(accounts || []).map((r) => buildSetItem('accounts', r, ACCOUNT_COLS))
  ]
}

// ===== IndexedDB → SQLite 无损自动迁移 =====

async function migrateFromDexieIfNeeded(conn) {
  if (localStorage.getItem(MIGRATED_KEY)) return
  try {
    // 读取 WebView IndexedDB 中的历史数据（顶部静态引入的 Dexie 实例）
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
        // 复用事务化全量写入，迁移过程原子不丢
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
