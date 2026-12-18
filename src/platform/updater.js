// 双轨自动更新平台封装：
// - 轨道 A：前端资源 OTA 热更新（原生 AppUpdater 插件）
// - 轨道 B：APK 整包更新（原生下载 + FileProvider 调起系统安装器）
// Web/PWA 端安全降级
import { registerPlugin } from '@capacitor/core'
import { isNativeApp } from './native'
import { runWithoutAutoLock, armAutoLockBypass } from '../composables/usePrivacyLock'
import { closeSqliteConnection } from '../db/sqliteAdapter'

const AppUpdater = registerPlugin('AppUpdater')

export const DEFAULT_MANIFEST_URL =
  'https://github.com/chenzhirong147-commits/warm-ledger/releases/download/latest/update.json'

export const MIRROR_PRESETS = [
  { label: '不使用加速（GitHub 直连）', value: '' },
  { label: 'ghproxy 加速（ghproxy.net）', value: 'https://ghproxy.net/' },
  { label: 'gh-proxy 加速（gh-proxy.com）', value: 'https://gh-proxy.com/' }
]

const CFG_KEY = 'warm_ledger_updater_cfg_v1'
const LAST_CHECK_KEY = 'warm_ledger_updater_last_check_at'
const CHECK_COOLDOWN_MS = 15 * 60 * 1000 // 15 分钟冷却防刷

// 会话级已验证可用的加速前缀：同一会话内后续清单与资源下载直接复用，避免重复等待直连超时
let sessionPreferredMirror = null

export function resetSessionMirror() {
  sessionPreferredMirror = null
}

export function getUpdaterConfig() {
  try {
    const raw = localStorage.getItem(CFG_KEY)
    if (raw) {
      const cfg = JSON.parse(raw)
      return {
        manifestUrl: String(cfg.manifestUrl || DEFAULT_MANIFEST_URL),
        mirrorPrefix: String(cfg.mirrorPrefix || ''),
        autoCheck: cfg.autoCheck !== false,
        ignoredVersion: String(cfg.ignoredVersion || '')
      }
    }
  } catch {
    // ignore corrupted config
  }
  return {
    manifestUrl: DEFAULT_MANIFEST_URL,
    mirrorPrefix: '',
    autoCheck: true,
    ignoredVersion: ''
  }
}

export function saveUpdaterConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg))
}

export function getLastCheckAt() {
  return Number(localStorage.getItem(LAST_CHECK_KEY) || 0) || 0
}

export function markChecked() {
  localStorage.setItem(LAST_CHECK_KEY, String(Date.now()))
}

export function canAutoCheckNow() {
  return Date.now() - getLastCheckAt() >= CHECK_COOLDOWN_MS
}

// ===== 版本比较与地址解析 =====

function parseVersion(v) {
  const raw = String(v ?? '').trim().replace(/^v/i, '')
  const [core, buildStr] = raw.split('+')
  const coreParts = String(core || '')
    .split('.')
    .map((n) => parseInt(n, 10))
  const build = buildStr !== undefined ? parseInt(buildStr, 10) : 0
  return [
    Number.isFinite(coreParts[0]) ? coreParts[0] : 0,
    Number.isFinite(coreParts[1]) ? coreParts[1] : 0,
    Number.isFinite(coreParts[2]) ? coreParts[2] : 0,
    Number.isFinite(build) ? build : 0
  ]
}

/**
 * 比较语义化版本（支持 1.2.0+15 构建号格式）
 * @returns {number} a > b 返回 1，a < b 返回 -1，相等返回 0
 */
export function compareVersions(a, b) {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  for (let i = 0; i < 4; i++) {
    if (pa[i] > pb[i]) return 1
    if (pa[i] < pb[i]) return -1
  }
  return 0
}

/**
 * 为绝对 HTTP(S) 地址叠加国内加速前缀，已包含该前缀时不重复拼接
 */
function applyMirrorPrefix(url, mirrorPrefix = '') {
  const target = String(url || '').trim()
  const rawPrefix = String(mirrorPrefix || '').trim()
  if (!target || !rawPrefix) return target
  if (!/^https?:\/\//i.test(target)) return target
  const normalized = rawPrefix.replace(/\/+$/, '')
  if (!normalized) return target
  if (target === normalized || target.startsWith(normalized + '/')) return target
  return `${normalized}/${target}`
}

/**
 * 追加防缓存时间戳参数 _t，保留原有 query 与 hash
 */
function withCacheBuster(url) {
  const raw = String(url || '').trim()
  if (!raw) return raw
  const hashIdx = raw.indexOf('#')
  const hash = hashIdx >= 0 ? raw.slice(hashIdx) : ''
  const withoutHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw
  const queryIdx = withoutHash.indexOf('?')
  const base = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash
  const query = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : ''
  const params = query
    ? query
        .split('&')
        .filter(Boolean)
        .filter((p) => !/^_t=/.test(p))
    : []
  params.push(`_t=${Date.now()}`)
  return `${base}?${params.join('&')}${hash}`
}

export function isGithubAssetUrl(url) {
  return /^https?:\/\/(?:github\.com|raw\.githubusercontent\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)\//i.test(
    String(url || '').trim()
  )
}

/**
 * 生成可尝试的镜像前缀顺序：
 * - 用户显式配置了加速前缀时，严格按用户配置执行
 * - 留空（默认）且目标为 GitHub 地址时：优先复用本会话已成功前缀，其次尝试直连与内置国内镜像兜底
 */
export function getMirrorCandidates(targetUrl, preferredMirror = '') {
  const explicit = String(preferredMirror || '').trim()
  if (explicit) return [explicit]
  const resolved = resolveAssetUrl(targetUrl, targetUrl, '')
  if (!isGithubAssetUrl(resolved) && !isGithubAssetUrl(targetUrl)) return ['']
  const list = []
  if (sessionPreferredMirror !== null) list.push(sessionPreferredMirror)
  list.push('')
  for (const p of MIRROR_PRESETS) {
    if (p.value) list.push(p.value)
  }
  return Array.from(new Set(list))
}

export function formatMirrorLabel(prefix = '') {
  const clean = String(prefix || '').trim()
  if (!clean) return 'GitHub 直连'
  const hit = MIRROR_PRESETS.find((p) => p.value === clean)
  if (hit) return hit.label.replace(/\s*（.*?）/, '')
  try {
    return new URL(clean).host
  } catch {
    return clean
  }
}
/**
 * 基于 update.json 所在目录解析资源地址，支持：
 * - 相对路径（与 update.json 同目录）
 * - 绝对地址（原样返回）
 * - 可选国内加速前缀（mirrorPrefix，如 https://ghproxy.net/）
 */
export function resolveAssetUrl(manifestUrl, assetPath, mirrorPrefix = '') {
  const asset = String(assetPath || '').trim()
  if (!asset) return ''
  let resolved
  if (/^https?:\/\//i.test(asset)) {
    resolved = asset
  } else {
    const base = String(manifestUrl || '').split('?')[0].split('#')[0]
    const idx = base.lastIndexOf('/')
    const baseDir = idx >= 0 ? base.slice(0, idx + 1) : base
    resolved = baseDir + asset.replace(/^\/+/, '')
  }
  // 加速前缀仅作用于外链绝对地址
  return applyMirrorPrefix(resolved, mirrorPrefix)
}

// ===== 构建 / 版本信息 =====

export function getWebBuildInfo() {
  return {
    webVersion: typeof __APP_WEB_VERSION__ !== 'undefined' ? __APP_WEB_VERSION__ : '1.0.0',
    buildTime: typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : ''
  }
}

export async function getNativeAppInfo() {
  if (!isNativeApp()) {
    const { webVersion } = getWebBuildInfo()
    return {
      nativeVersionName: webVersion,
      nativeVersionCode: 0,
      activeWebVersion: 'builtin',
      rolledBackVersion: '',
      serverBasePath: ''
    }
  }
  try {
    const res = await AppUpdater.getAppInfo()
    return {
      nativeVersionName: res?.nativeVersionName || '',
      nativeVersionCode: Number(res?.nativeVersionCode) || 0,
      activeWebVersion: res?.activeWebVersion || 'builtin',
      rolledBackVersion: res?.rolledBackVersion || '',
      serverBasePath: res?.serverBasePath || ''
    }
  } catch {
    return {
      nativeVersionName: '',
      nativeVersionCode: 0,
      activeWebVersion: 'builtin',
      rolledBackVersion: '',
      serverBasePath: ''
    }
  }
}

/** 原生端注销遗留的 PWA Service Worker 与缓存，避免拦截 Capacitor 热更新资源 */
export async function cleanupLegacyServiceWorker() {
  if (!isNativeApp()) return
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations()
      for (const reg of regs) await reg.unregister()
    }
  } catch {
    // ignore
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      for (const key of keys) await caches.delete(key)
    }
  } catch {
    // ignore
  }
}

// ===== 清单拉取 =====

async function fetchSingleManifest(url, mirrorPrefix = '') {
  // 清单请求同样走加速代理，并带防缓存时间戳穿透 CDN/代理缓存
  const cleanUrl = applyMirrorPrefix(url, mirrorPrefix)
  const requestUrl = withCacheBuster(cleanUrl)
  if (isNativeApp()) {
    const res = await AppUpdater.fetchManifest({ url: requestUrl })
    const body = res?.body || ''
    // 部分公共反代异常时会返回 HTML 错误页，严格校验为 JSON 对象才放行
    const trimmed = String(body).trim()
    if (!trimmed.startsWith('{')) {
      throw new Error('更新清单返回格式异常')
    }
    const baseIdx = cleanUrl.lastIndexOf('/')
    const fallbackBase = baseIdx >= 0 ? cleanUrl.slice(0, baseIdx + 1) : cleanUrl
    return { body, baseUrl: res?.baseUrl || fallbackBase, usedMirrorPrefix: mirrorPrefix }
  }
  // Web 端降级：直接 fetch（需服务端允许 CORS）
  const res = await fetch(requestUrl, { cache: 'no-store' })
  if (!res.ok) throw new Error(`更新清单请求失败（HTTP ${res.status}）`)
  const body = await res.text()
  const baseIdx = cleanUrl.lastIndexOf('/')
  const baseUrl = baseIdx >= 0 ? cleanUrl.slice(0, baseIdx + 1) : cleanUrl
  return { body, baseUrl, usedMirrorPrefix: mirrorPrefix }
}

/**
 * 拉取 update.json 清单：
 * 原生端当用户未指定镜像时，直连 GitHub 超时/失败会自动轮询内置国内镜像兜底
 */
export async function fetchManifest(url, mirrorPrefix = '') {
  const candidates = isNativeApp()
    ? getMirrorCandidates(url, mirrorPrefix)
    : [String(mirrorPrefix || '').trim()]

  let lastErr = null
  for (const prefix of candidates) {
    try {
      const res = await fetchSingleManifest(url, prefix)
      if (!String(mirrorPrefix || '').trim()) {
        sessionPreferredMirror = prefix
      }
      return res
    } catch (err) {
      lastErr = err
    }
  }
  if (candidates.length > 1) {
    throw new Error('GitHub 直连与国内镜像均暂时不可用，请检查网络或配置自定义更新源')
  }
  throw lastErr || new Error('获取更新信息失败')
}

// ===== 轨道 A：OTA 热更新 =====

export async function applyWebBundle({ url, version, sha256 }) {
  if (!isNativeApp()) throw new Error('浏览器端不支持应用内热更新，请使用 Android 安装包')
  // 重载 WebView 前先释放数据库连接，确保数据安全落盘且新页面可干净重连
  await closeSqliteConnection().catch(() => {})
  return AppUpdater.downloadAndApplyWebBundle({
    url,
    version,
    sha256: sha256 || ''
  })
}

export async function confirmBundleReady() {
  if (!isNativeApp()) return { activeWebVersion: 'builtin' }
  try {
    return await AppUpdater.confirmBundleReady()
  } catch {
    return { activeWebVersion: 'builtin' }
  }
}

export async function resetToBuiltInBundle() {
  if (!isNativeApp()) return
  await closeSqliteConnection().catch(() => {})
  await AppUpdater.resetToBuiltIn()
}

// ===== 轨道 B：APK 整包更新 =====

export async function downloadAndInstallApk({ url, sha256 }) {
  if (!isNativeApp()) throw new Error('浏览器环境不支持应用内安装，请到 GitHub 下载安装包')
  // 系统安装器与授权页会把 App 顶到后台：守卫防止返回后被隐私锁误锁
  armAutoLockBypass()
  return runWithoutAutoLock(() =>
    AppUpdater.downloadAndInstallApk({
      url,
      sha256: sha256 || ''
    })
  )
}

export async function openInstallPermissionSettings() {
  if (!isNativeApp()) return
  armAutoLockBypass()
  await AppUpdater.openInstallPermissionSettings()
}

/** 权限授权返回后复用已下载的 APK 直接调起安装器，避免重复下载 */
export async function installDownloadedApk({ sha256 } = {}) {
  if (!isNativeApp()) throw new Error('浏览器环境不支持应用内安装，请到 GitHub 下载安装包')
  armAutoLockBypass()
  return runWithoutAutoLock(() =>
    AppUpdater.installDownloadedApk({
      sha256: sha256 || ''
    })
  )
}

export function addDownloadProgressListener(callback) {
  if (!isNativeApp()) {
    return { remove: () => {} }
  }
  const handle = AppUpdater.addListener('downloadProgress', (data) => {
    if (data && data.progress >= 100) armAutoLockBypass()
    callback(data)
  })
  return handle
}