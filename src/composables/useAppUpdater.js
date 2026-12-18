// 应用自动更新状态管理（单例）
import { ref, reactive, computed } from 'vue'
import { App } from '@capacitor/app'
import { showToast } from './useLedger'
import { isNativeApp } from '../platform/native'
import {
  getUpdaterConfig,
  saveUpdaterConfig,
  markChecked,
  getLastCheckAt,
  canAutoCheckNow,
  getWebBuildInfo,
  getNativeAppInfo,
  cleanupLegacyServiceWorker,
  fetchManifest,
  applyWebBundle,
  confirmBundleReady,
  resetToBuiltInBundle,
  downloadAndInstallApk,
  installDownloadedApk,
  openInstallPermissionSettings,
  addDownloadProgressListener,
  compareVersions,
  resolveAssetUrl,
  getMirrorCandidates,
  formatMirrorLabel,
  resetSessionMirror,
  DEFAULT_MANIFEST_URL
} from '../platform/updater'

const checking = ref(false)
const updateModalOpen = ref(false)
const updateInfo = ref(null) // { kind: 'web' | 'apk', version, currentVersion, size, changelog, url, candidateUrls, sha256 }
const downloading = ref(false)
const progress = reactive({ stage: '', percent: 0, loaded: 0, total: 0 })
const errorMsg = ref('')
const needInstallPermission = ref(false)
const lastCheckAt = ref(getLastCheckAt())
const lastRouteLabel = ref('')
const currentVersionInfo = reactive({
  nativeVersionName: '',
  nativeVersionCode: 0,
  activeWebVersion: 'builtin',
  webVersion: getWebBuildInfo().webVersion,
  buildTime: getWebBuildInfo().buildTime
})

let initialized = false
let progressListener = null
let appStateListener = null

async function refreshVersionInfo() {
  const info = await getNativeAppInfo()
  Object.assign(currentVersionInfo, info, {
    webVersion: getWebBuildInfo().webVersion,
    buildTime: getWebBuildInfo().buildTime
  })
}

/** 当前实际生效的前端版本：有热更包用热更包版本，否则用内置包编译版本 */
function getEffectiveWebVersion() {
  const active = currentVersionInfo.activeWebVersion
  if (active && active !== 'builtin') return active
  return getWebBuildInfo().webVersion
}

function formatSemver(v) {
  const clean = String(v || '').trim().replace(/^v/i, '')
  if (!clean) return '—'
  // 兼容旧版 1.0.0+N 形式转为 1.0.N，常规 1.1.25 原样加 v 前缀
  const [core, build] = clean.split('+')
  if (build) {
    const parts = core.split('.')
    return `v${parts[0] || '1'}.${parts[1] || '0'}.${build}`
  }
  return `v${core}`
}

const versionLabel = computed(() => {
  if (!isNativeApp()) return formatSemver(currentVersionInfo.webVersion)
  const active = currentVersionInfo.activeWebVersion
  if (active && active !== 'builtin') {
    return formatSemver(active)
  }
  return formatSemver(currentVersionInfo.nativeVersionName || currentVersionInfo.webVersion)
})

const webVersionLabel = computed(() => {
  const active = currentVersionInfo.activeWebVersion
  if (active && active !== 'builtin') {
    return `${formatSemver(active)}（热更新）`
  }
  return `${formatSemver(currentVersionInfo.webVersion)}（内置）`
})

export function useAppUpdater() {
  /** App.vue 挂载后调用：确认热更成功 + 延迟静默检查 */
  async function initUpdater() {
    if (initialized) return
    initialized = true

    if (isNativeApp()) {
      await cleanupLegacyServiceWorker()
      await refreshVersionInfo()
      if (currentVersionInfo.rolledBackVersion) {
        showToast(`上次热更新（${currentVersionInfo.rolledBackVersion}）未通过自检，已自动回滚稳定版本`)
      }
      await confirmBundleReady()
      await refreshVersionInfo()
      if (!progressListener) {
        progressListener = addDownloadProgressListener((data) => {
          progress.stage = data.stage || ''
          progress.percent = Number(data.progress) || 0
          progress.loaded = Number(data.loaded) || 0
          progress.total = Number(data.total) || 0
        })
      }
      if (!appStateListener) {
        appStateListener = App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) checkForUpdateIfDue()
        })
      }
      // 冷启延迟 2 秒静默检查（仅原生端运行，避免浏览器预览触发 GitHub CORS 报错）
      setTimeout(checkForUpdateIfDue, 2000)
    } else {
      await refreshVersionInfo()
    }
  }

  function checkForUpdateIfDue() {
    if (!isNativeApp() || updateModalOpen.value || downloading.value) return
    const cfg = getUpdaterConfig()
    if (cfg.autoCheck && canAutoCheckNow()) {
      checkForUpdate({ manual: false }).catch(() => {})
    }
  }

  /** 检查更新；manual=true 时无更新/失败均给出轻提示 */
  async function checkForUpdate({ manual = false } = {}) {
    if (checking.value) return null
    checking.value = true
    errorMsg.value = ''
    try {
      const cfg = getUpdaterConfig()
      // 清单请求支持国内镜像自动兜底，并返回实际命中的路线
      const { body, usedMirrorPrefix } = await fetchManifest(cfg.manifestUrl, cfg.mirrorPrefix)
      let manifest
      try {
        manifest = JSON.parse(body)
      } catch {
        throw new Error('更新清单格式无效')
      }
      markChecked()
      lastCheckAt.value = getLastCheckAt() || Date.now()
      lastRouteLabel.value = formatMirrorLabel(usedMirrorPrefix)

      const nativeCode = Number(currentVersionInfo.nativeVersionCode) || 0
      const manifestNativeCode = Number(manifest.nativeVersionCode) || 0
      let info = null

      if (manifestNativeCode > nativeCode) {
        // 轨道 B：原生版本更高 → APK 整包更新
        const nextName = manifest.apkVersionName || manifest.version || manifest.webVersion || ''
        info = {
          kind: 'apk',
          version: formatSemver(nextName),
          currentVersion: formatSemver(currentVersionInfo.nativeVersionName || getWebBuildInfo().webVersion),
          size: Number(manifest.apkSize) || 0,
          changelog: manifest.changelog || '',
          assetPath: manifest.apkUrl,
          sha256: manifest.apkSha256 || ''
        }
      } else if (
        manifest.webVersion &&
        compareVersions(manifest.webVersion, getEffectiveWebVersion()) > 0
      ) {
        // 轨道 A：前端版本更高 → OTA 热更新
        info = {
          kind: 'web',
          version: formatSemver(manifest.webVersion),
          currentVersion: formatSemver(getEffectiveWebVersion()),
          rawVersion: manifest.webVersion,
          size: Number(manifest.webSize) || 0,
          changelog: manifest.changelog || '',
          assetPath: manifest.webUrl,
          sha256: manifest.webSha256 || ''
        }
      }

      if (!info) {
        if (manual) showToast('当前已是最新版本')
        return null
      }

      if (!manual && cfg.ignoredVersion && cfg.ignoredVersion === info.version) {
        return null
      }

      const effectiveMirror = usedMirrorPrefix !== undefined ? usedMirrorPrefix : cfg.mirrorPrefix
      const mirrorOrder = Array.from(
        new Set([
          effectiveMirror,
          ...(isNativeApp() ? getMirrorCandidates(cfg.manifestUrl, cfg.mirrorPrefix) : [])
        ])
      )
      const candidateUrls = mirrorOrder
        .map((prefix) => resolveAssetUrl(cfg.manifestUrl, info.assetPath, prefix))
        .filter((u, idx, arr) => u && arr.indexOf(u) === idx)

      info.url = candidateUrls[0] || resolveAssetUrl(cfg.manifestUrl, info.assetPath, effectiveMirror)
      info.candidateUrls = candidateUrls
      updateInfo.value = info
      needInstallPermission.value = false
      errorMsg.value = ''
      updateModalOpen.value = true
      return info
    } catch (err) {
      errorMsg.value = err?.message || '检查更新失败'
      if (manual) showToast(errorMsg.value)
      return null
    } finally {
      checking.value = false
    }
  }

  /** 开始下载并应用更新 */
  async function startUpdate() {
    if (!updateInfo.value || downloading.value) return
    downloading.value = true
    errorMsg.value = ''
    needInstallPermission.value = false
    progress.stage = updateInfo.value.kind
    progress.percent = 0
    progress.loaded = 0
    progress.total = updateInfo.value.size || 0
    try {
      const urls =
        Array.isArray(updateInfo.value.candidateUrls) && updateInfo.value.candidateUrls.length
          ? updateInfo.value.candidateUrls
          : [updateInfo.value.url]

      let lastErr = null
      let succeeded = false
      for (const targetUrl of urls) {
        progress.percent = 0
        progress.loaded = 0
        try {
          if (updateInfo.value.kind === 'web') {
            await applyWebBundle({
              url: targetUrl,
              version: updateInfo.value.rawVersion || updateInfo.value.version.replace(/^v/i, ''),
              sha256: updateInfo.value.sha256
            })
            succeeded = true
            break
          } else {
            const res = await downloadAndInstallApk({
              url: targetUrl,
              sha256: updateInfo.value.sha256
            })
            if (res?.needInstallPermission) {
              needInstallPermission.value = true
              showToast('请先允许暖账安装未知应用')
              succeeded = true
              break
            }
            if (res?.installing) {
              showToast('下载完成，即将调起系统安装器')
              succeeded = true
              break
            }
          }
        } catch (err) {
          lastErr = err
        }
      }
      if (!succeeded && lastErr) {
        throw lastErr
      }
    } catch (err) {
      errorMsg.value = err?.message || '更新失败'
      showToast(errorMsg.value)
    } finally {
      downloading.value = false
    }
  }

  async function openInstallPermission() {
    try {
      await openInstallPermissionSettings()
    } catch (err) {
      showToast(err?.message || '无法打开权限设置')
    }
  }

  /** 授权「安装未知应用」返回后继续安装：复用已下载 APK，不重新下载 */
  async function continueInstallApk() {
    if (!updateInfo.value || updateInfo.value.kind !== 'apk' || downloading.value) return
    downloading.value = true
    errorMsg.value = ''
    try {
      const res = await installDownloadedApk({ sha256: updateInfo.value.sha256 })
      if (res?.needInstallPermission) {
        needInstallPermission.value = true
        showToast('尚未开启安装权限，请先在系统设置中允许')
      } else if (res?.installing) {
        needInstallPermission.value = false
        showToast('已调起系统安装器')
      }
    } catch (err) {
      // 缓存 APK 已被系统清理等情况：退出待授权状态，按钮切回「立即更新」可一键重下
      needInstallPermission.value = false
      errorMsg.value = err?.message || '继续安装失败'
      showToast(errorMsg.value)
    } finally {
      downloading.value = false
    }
  }

  function ignoreCurrentUpdate() {
    if (!updateInfo.value) return
    const cfg = getUpdaterConfig()
    cfg.ignoredVersion = updateInfo.value.version
    saveUpdaterConfig(cfg)
    updateModalOpen.value = false
    showToast('已忽略此版本，可随时在设置中手动检查')
  }

  function closeUpdateModal() {
    if (downloading.value) return
    updateModalOpen.value = false
  }

  async function resetBuiltInBundle() {
    try {
      await resetToBuiltInBundle()
      showToast('已恢复内置出厂版本')
    } catch (err) {
      showToast(err?.message || '恢复失败')
    }
  }

  function setAutoCheck(enabled) {
    const cfg = getUpdaterConfig()
    cfg.autoCheck = Boolean(enabled)
    saveUpdaterConfig(cfg)
  }

  function updateManifestSource({ manifestUrl, mirrorPrefix } = {}) {
    const cfg = getUpdaterConfig()
    if (manifestUrl !== undefined) {
      cfg.manifestUrl = String(manifestUrl).trim() || DEFAULT_MANIFEST_URL
    }
    if (mirrorPrefix !== undefined) {
      cfg.mirrorPrefix = String(mirrorPrefix).trim()
    }
    resetSessionMirror()
    saveUpdaterConfig(cfg)
  }

  return {
    checking,
    updateModalOpen,
    updateInfo,
    downloading,
    progress,
    errorMsg,
    needInstallPermission,
    lastCheckAt,
    lastRouteLabel,
    currentVersionInfo,
    versionLabel,
    webVersionLabel,
    initUpdater,
    checkForUpdate,
    startUpdate,
    continueInstallApk,
    openInstallPermission,
    ignoreCurrentUpdate,
    closeUpdateModal,
    resetBuiltInBundle,
    setAutoCheck,
    updateManifestSource
  }
}