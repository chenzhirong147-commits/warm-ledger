// GitHub 私有仓库端到端加密备份（复用 Web Crypto PBKDF2-SHA256 + AES-GCM-256）
// 仅推送密文到用户自己的 Private 仓库，无需额外配置 WebDAV 服务
import { CapacitorHttp } from '@capacitor/core'
import { isNativeApp } from './native'
import { storage } from '../db/storage'
import { encryptBackup, decryptBackup } from './webdav'

const CFG_KEY = 'warm_ledger_github_cfg_v1'
const DEFAULT_PATH = 'warm-ledger-backup.enc'

export function getGithubSyncConfig() {
  try {
    const raw = localStorage.getItem(CFG_KEY)
    if (raw) {
      const cfg = JSON.parse(raw)
      return {
        repo: String(cfg.repo || ''),
        branch: String(cfg.branch || 'main') || 'main',
        path: String(cfg.path || DEFAULT_PATH) || DEFAULT_PATH,
        saveToken: cfg.saveToken !== false,
        token: String(cfg.token || ''),
        savePassphrase: Boolean(cfg.savePassphrase),
        passphrase: String(cfg.passphrase || '')
      }
    }
  } catch {
    // ignore corrupted config
  }
  return {
    repo: '',
    branch: 'main',
    path: DEFAULT_PATH,
    saveToken: true,
    token: '',
    savePassphrase: false,
    passphrase: ''
  }
}

export function saveGithubSyncConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg))
}

function encodeUtf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function decodeBase64ToUtf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '')
  const bin = atob(clean)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

function parseRepoSlug(rawRepo) {
  const trimmed = String(rawRepo || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  const parts = trimmed.split('/').filter(Boolean)
  if (parts.length !== 2) {
    throw new Error('仓库格式应为「用户名/私有仓库名」，例如 zhangsan/warm-ledger-data')
  }
  return {
    owner: encodeURIComponent(parts[0]),
    repo: encodeURIComponent(parts[1]),
    slug: `${parts[0]}/${parts[1]}`
  }
}

function normalizeFilePath(rawPath) {
  const cleaned = String(rawPath || DEFAULT_PATH)
    .trim()
    .replace(/^\/+|\/+$/g, '')
  if (!cleaned || cleaned.includes('..')) {
    return DEFAULT_PATH
  }
  return cleaned
}

function encodeContentsPath(path) {
  return path.split('/').map((seg) => encodeURIComponent(seg)).join('/')
}

async function githubRequest({ method, url, token, data }) {
  // 去掉所有空白与零宽不可见字符（手机输入法/聊天软件复制常带入，会导致 GitHub 返回 401）
  const cleanToken = String(token || '').replace(/[\s\u00A0\u200B-\u200D\uFEFF]/g, '')
  if (!cleanToken) throw new Error('请填写 GitHub Personal Access Token')

  const headers = {
    Authorization: `Bearer ${cleanToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  }
  if (data !== undefined) {
    headers['Content-Type'] = 'application/json;charset=utf-8'
  }

  let status = 0
  let body = ''
  if (isNativeApp()) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers,
      data: data !== undefined ? JSON.stringify(data) : undefined,
      responseType: 'text'
    })
    status = res.status
    body = res.data
  } else {
    const res = await fetch(url, {
      method,
      headers,
      body: data !== undefined ? JSON.stringify(data) : undefined,
      cache: 'no-store'
    })
    status = res.status
    body = await res.text()
  }

  let json = null
  try {
    json = typeof body === 'string' && body ? JSON.parse(body) : typeof body === 'object' ? body : null
  } catch {
    json = null
  }
  return { status, json, message: json?.message || '' }
}

function throwGithubHttpError(status, message, fallback) {
  if (status === 401) throw new Error('GitHub Token 无效或已过期，请确认 Token 完整（以 github_pat_ / ghp_ 开头）后重新粘贴再校验')
  if (status === 403 || status === 404) {
    throw new Error('无法访问仓库或权限不足，请确认仓库存在且 Token 拥有 Contents 读写权限')
  }
  if (status === 409 || status === 422) {
    throw new Error('云端版本冲突或分支不存在，请重试或检查分支名')
  }
  throw new Error(`${fallback}（HTTP ${status}${message ? `：${message}` : ''}）`)
}

async function ensurePrivateRepoAndBranch(cfg) {
  const { owner, repo, slug } = parseRepoSlug(cfg.repo)
  const branch = String(cfg.branch || 'main').trim() || 'main'
  const repoUrl = `https://api.github.com/repos/${owner}/${repo}`
  const res = await githubRequest({ method: 'GET', url: repoUrl, token: cfg.token })
  if (res.status < 200 || res.status >= 300) {
    throwGithubHttpError(res.status, res.message, '连接 GitHub 仓库失败')
  }
  if (res.json?.private !== true) {
    throw new Error('出于隐私安全考虑，禁止向公开仓库推送账本！请先在 GitHub 将该仓库设为 Private（私有）')
  }

  const branchUrl = `https://api.github.com/repos/${owner}/${repo}/branches/${encodeURIComponent(branch)}`
  const brRes = await githubRequest({ method: 'GET', url: branchUrl, token: cfg.token })
  if (brRes.status === 404) {
    throw new Error(`私有仓库 ${slug} 中不存在分支「${branch}」，请确认分支名或先在仓库初始化 README`)
  }
  if (brRes.status < 200 || brRes.status >= 300) {
    throwGithubHttpError(brRes.status, brRes.message, '校验分支失败')
  }

  return { owner, repo, slug, branch, path: normalizeFilePath(cfg.path) }
}

/** 校验私有仓库权限与分支连通性 */
export async function testGithubConnection(cfg) {
  const info = await ensurePrivateRepoAndBranch(cfg)
  return { ok: true, slug: info.slug, branch: info.branch }
}

/** 导出全部账本数据，本地 AES-256 加密后推送到 GitHub 私有仓库 */
export async function uploadEncryptedToGithub(cfg, passphrase) {
  if (!passphrase || passphrase.length < 4) throw new Error('请设置至少 4 位加密口令')
  const { owner, repo, branch, path } = await ensurePrivateRepoAndBranch(cfg)

  const data = await storage.getAllData()
  const payload = {
    app: 'warm-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    data
  }
  const encrypted = await encryptBackup(JSON.stringify(payload), passphrase)
  const cipherText = JSON.stringify(encrypted)

  const contentsUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encodeContentsPath(path)}`
  // 查询当前文件 sha（若已存在则必须传入 sha 才能覆盖提交）
  let existingSha = ''
  const headRes = await githubRequest({
    method: 'GET',
    url: `${contentsUrl}?ref=${encodeURIComponent(branch)}`,
    token: cfg.token
  })
  if (headRes.status >= 200 && headRes.status < 300 && headRes.json?.sha) {
    existingSha = headRes.json.sha
  } else if (headRes.status !== 404) {
    throwGithubHttpError(headRes.status, headRes.message, '读取云端版本失败')
  }

  const nowStr = new Date().toLocaleString('zh-CN', { hour12: false })
  const putRes = await githubRequest({
    method: 'PUT',
    url: contentsUrl,
    token: cfg.token,
    data: {
      message: `backup: 更新暖账加密备份 (${nowStr})`,
      content: encodeUtf8ToBase64(cipherText),
      branch,
      ...(existingSha ? { sha: existingSha } : {})
    }
  })

  if (putRes.status < 200 || putRes.status >= 300) {
    throwGithubHttpError(putRes.status, putRes.message, '推送加密备份失败')
  }

  return { ok: true, size: cipherText.length }
}

/** 从 GitHub 私有仓库拉取加密备份并在本机解密为 JSON */
export async function downloadEncryptedFromGithub(cfg, passphrase) {
  if (!passphrase) throw new Error('请输入加密口令')
  const { owner, repo, branch, path } = await ensurePrivateRepoAndBranch(cfg)

  const contentsUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encodeContentsPath(path)}?ref=${encodeURIComponent(branch)}`
  const res = await githubRequest({ method: 'GET', url: contentsUrl, token: cfg.token })
  if (res.status === 404) {
    throw new Error('私有仓库中尚未找到备份文件，请先点击「加密推送」')
  }
  if (res.status < 200 || res.status >= 300) {
    throwGithubHttpError(res.status, res.message, '拉取云端备份失败')
  }

  let base64Content = res.json?.content || ''
  // 超过 1MB 时 GitHub Contents API 不直接内联 content，改用 Git Blob API 拉取
  if (!base64Content && res.json?.sha) {
    const blobUrl = `https://api.github.com/repos/${owner}/${repo}/git/blobs/${encodeURIComponent(res.json.sha)}`
    const blobRes = await githubRequest({ method: 'GET', url: blobUrl, token: cfg.token })
    if (blobRes.status < 200 || blobRes.status >= 300) {
      throwGithubHttpError(blobRes.status, blobRes.message, '读取备份文件内容失败')
    }
    base64Content = blobRes.json?.content || ''
  }

  if (!base64Content) throw new Error('云端备份文件内容为空')

  let payload
  try {
    const plainWrapper = decodeBase64ToUtf8(base64Content)
    payload = JSON.parse(plainWrapper)
  } catch {
    throw new Error('云端文件格式无效，不是暖账加密备份')
  }

  try {
    return await decryptBackup(payload, passphrase)
  } catch {
    throw new Error('解密失败，请检查加密口令是否正确')
  }
}
