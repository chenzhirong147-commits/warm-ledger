// 端到端加密与 UTF-8 Base64 工具（WebDAV 与 GitHub 私有库同步共用）
// 加密方案：Web Crypto PBKDF2-SHA256（100,000 次迭代）+ AES-GCM-256

export function bytesToBase64(bytes) {
  let bin = ''
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '')
  const bin = atob(clean)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return arr
}

export function utf8ToBase64(text) {
  return bytesToBase64(new TextEncoder().encode(String(text || '')))
}

export function base64ToUtf8(b64) {
  return new TextDecoder().decode(base64ToBytes(b64))
}

async function deriveKey(passphrase, salt, iterations) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('当前环境不支持本地加密（需 HTTPS 或 App 原生环境）')
  }
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/** 加密任意 JSON 字符串为可安全存储的密文载荷 */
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
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(cipher)
  }
}

/** 解密密文载荷为原始 JSON 字符串 */
export async function decryptBackup(payload, passphrase) {
  if (!payload || payload.app !== 'warm-ledger-webdav' || !payload.data) {
    throw new Error('云端文件不是暖账加密备份')
  }
  const salt = base64ToBytes(payload.salt)
  const iv = base64ToBytes(payload.iv)
  const key = await deriveKey(passphrase, salt, payload.iterations || 100000)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    base64ToBytes(payload.data)
  )
  return new TextDecoder().decode(plain)
}
