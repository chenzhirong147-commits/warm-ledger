// WebDAV 端到端加密备份（支持坚果云 https://dav.jianguoyun.com/dav/）
// 加密：Web Crypto PBKDF2(100,000) + AES-GCM-256，口令仅本机保存或每次手动输入
import { CapacitorHttp } from '@capacitor/core'
import { isNativeApp } from './native'
import { storage } from '../db/storage'

const CFG_KEY = 'warm_ledger_webdav_cfg_v1'
const BACKUP_FILE = 'warm-ledger-backup.enc'

export function getWebdavConfig() {
  try {
    const raw = localStorage.getItem(CFG_KEY)
    if (raw) {
      const cfg = JSON.parse(raw)
      return {
        url: String(cfg.url || ''),
        username: String(cfg.username || ''),
        password: String(cfg.password || ''),
        savePassphrase: Boolean(cfg.savePassphrase),
        passphrase: String(cfg.passphrase || '')
      }
    }
  } catch {
    // ignore corrupted config
  }
  return { url: 'https://dav.jianguoyun.com/dav/', username: '', password: '', savePassphrase: false, passphrase: '' }
}

export function saveWebdavConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg))
}

function toBase64(bytes) {
  let bin = ''
  const arr = new Uint8Array(bytes)
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function fromBase64(b64) {
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return arr
}

async function deriveKey(passphrase, salt, iterations) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('当前环境不支持本地加密（需 HTTPS 或 App 原生环境）')
  }
  const enc = new TextEncoder()
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/** 加密任意 JSON 字符串为可存储的载荷对象 */
export async function encryptBackup(jsonText, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const iterations = 100000
  const key = await deriveKey(passphrase, salt, iterations)
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(jsonText)
  )
  return {
    app: 'warm-ledger-webdav',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-GCM-256',
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(cipher)
  }
}

/** 解密载荷对象为原始 JSON 字符串 */
export async function decryptBackup(payload, passphrase) {
  if (!payload || payload.app !== 'warm-ledger-webdav' || !payload.data) {
    throw new Error('云端文件不是暖账加密备份')
  }
  const salt = fromBase64(payload.salt)
  const iv = fromBase64(payload.iv)
  const key = await deriveKey(passphrase, salt, payload.iterations || 100000)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, fromBase64(payload.data))
  return new TextDecoder().decode(plain)
}

function basicAuthHeader(username, password) {
  const raw = `${username}:${password}`
  const bytes = new TextEncoder().encode(raw)
  return `Basic ${toBase64(bytes)}`
}

export function joinUrl(base, file) {
  return `${String(base || '').trim().replace(/\/+$/, '')}/${file}`
}

/** 统一 HTTP 请求：Android 走 CapacitorHttp 规避 CORS，Web 端走 fetch */
async function davRequest({ method, url, headers = {}, data, responseType }) {
  // 直接使用完整 URL（文件路径，绝不能额外追加尾部斜杠，否则坚果云等 WebDAV 会失败）
  const fullUrl = String(url || '').trim()
  if (isNativeApp()) {
    const res = await CapacitorHttp.request({
      method,
      url: fullUrl,
      headers,
      data,
      responseType: responseType || 'text'
    })
    return { status: res.status, body: res.data }
  }
  const res = await fetch(fullUrl, { method, headers, body: data })
  const body = await res.text()
  return { status: res.status, body }
}

function davHeaders(cfg, extra = {}) {
  return {
    Authorization: basicAuthHeader(cfg.username, cfg.password),
    ...extra
  }
}

/** 测试 WebDAV 连接（PROPFIND 根目录或目标文件，返回状态） */
export async function testWebdavConnection(cfg) {
  if (!cfg.url || !cfg.username || !cfg.password) {
    throw new Error('请填写 WebDAV 地址、账号与应用密码')
  }
  const headers = davHeaders(cfg, { Depth: '0' })
  // 坚果云对 PROPFIND 返回 207；部分服务返回 200/404 也说明连通
  const res = await davRequest({ method: 'PROPFIND', url: joinUrl(cfg.url, ''), headers })
  if (res.status >= 200 && res.status < 400) return { ok: true, status: res.status }
  if (res.status === 401 || res.status === 403) throw new Error('认证失败，请检查账号与应用密码')
  throw new Error(`连接失败（HTTP ${res.status}）`)
}

/** 导出全部数据并加密上传到 WebDAV */
export async function uploadEncryptedBackup(cfg, passphrase) {
  if (!passphrase || passphrase.length < 4) throw new Error('请设置至少 4 位加密口令')
  const data = await storage.getAllData()
  const payload = {
    app: 'warm-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    data
  }
  const encrypted = await encryptBackup(JSON.stringify(payload), passphrase)
  const res = await davRequest({
    method: 'PUT',
    url: joinUrl(cfg.url, BACKUP_FILE),
    headers: davHeaders(cfg, { 'Content-Type': 'application/json;charset=utf-8' }),
    data: JSON.stringify(encrypted)
  })
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`上传失败（HTTP ${res.status}）`)
  }
  return { ok: true, size: JSON.stringify(encrypted).length }
}

/** 拉取云端加密备份并解密，返回原始 JSON 文本 */
export async function downloadEncryptedBackup(cfg, passphrase) {
  if (!passphrase) throw new Error('请输入加密口令')
  const res = await davRequest({
    method: 'GET',
    url: joinUrl(cfg.url, BACKUP_FILE),
    headers: davHeaders(cfg)
  })
  if (res.status === 404) throw new Error('云端尚未找到备份文件，请先上传')
  if (res.status < 200 || res.status >= 300) throw new Error(`拉取失败（HTTP ${res.status}）`)
  let payload
  try {
    payload = typeof res.body === 'string' ? JSON.parse(res.body) : res.body
  } catch {
    throw new Error('云端文件格式无效')
  }
  try {
    return await decryptBackup(payload, passphrase)
  } catch {
    throw new Error('解密失败，请检查加密口令是否正确')
  }
}