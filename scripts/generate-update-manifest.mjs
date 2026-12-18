// 生成 update.json 更新清单（计算热更包与 APK 的 SHA-256 / 大小，供 App 自动更新使用）
// 用法示例：
//   WEB_ZIP=release-assets/warm-ledger-web.zip APK_FILE=release-assets/warm-ledger-app.apk \
//   OUT_DIR=release-assets WEB_VERSION=1.0.0+42 NATIVE_VERSION_CODE=2 node scripts/generate-update-manifest.mjs
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execSync } from 'node:child_process'

function sha256File(filePath) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolvePromise(hash.digest('hex')))
    stream.on('error', reject)
  })
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

async function main() {
  const webZipPath = resolve(process.env.WEB_ZIP || 'number_book_dist.zip')
  const apkPath = resolve(process.env.APK_FILE || 'warm-ledger-debug.apk')
  const outDir = resolve(process.env.OUT_DIR || 'release-assets')
  const webVersion = (process.env.WEB_VERSION || '').trim()
  const nativeVersionCode = Number(process.env.NATIVE_VERSION_CODE || 0)
  const webUrlName = (process.env.WEB_URL_NAME || 'warm-ledger-web.zip').trim()
  const apkUrlName = (process.env.APK_URL_NAME || 'warm-ledger-app.apk').trim()

  if (!webVersion) throw new Error('缺少环境变量 WEB_VERSION（如 1.0.0+42）')
  if (!Number.isFinite(nativeVersionCode) || nativeVersionCode <= 0) {
    throw new Error('缺少有效的环境变量 NATIVE_VERSION_CODE')
  }
  if (!existsSync(webZipPath)) throw new Error(`找不到热更包文件：${webZipPath}`)
  if (!existsSync(apkPath)) throw new Error(`找不到 APK 文件：${apkPath}`)

  let changelog = (process.env.CHANGELOG || '').trim()
  if (!changelog) {
    try {
      changelog = execSync('git log -1 --pretty=%s', { encoding: 'utf8' }).trim()
    } catch {
      changelog = ''
    }
  }

  const [webSha256, apkSha256] = await Promise.all([sha256File(webZipPath), sha256File(apkPath)])
  const webSize = statSync(webZipPath).size
  const apkSize = statSync(apkPath).size

  let pkgVersion = ''
  try {
    pkgVersion = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version || ''
  } catch {
    pkgVersion = ''
  }
  const apkVersionName = (process.env.APP_VERSION || pkgVersion || '').trim()

  const manifest = {
    app: 'warm-ledger',
    schema: 1,
    version: apkVersionName || webVersion,
    webVersion,
    apkVersionName,
    nativeVersionCode,
    webUrl: webUrlName,
    webSize,
    webSha256,
    apkUrl: apkUrlName,
    apkSize,
    apkSha256,
    changelog,
    publishedAt: new Date().toISOString()
  }

  mkdirSync(outDir, { recursive: true })
  const outFile = join(outDir, 'update.json')
  writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8')

  console.log(`update.json 已生成：${outFile}`)
  console.log(`- 前端版本：${webVersion}（${formatSize(webSize)}，sha256=${webSha256.slice(0, 12)}…）`)
  console.log(`- 原生版本码：${nativeVersionCode}（${formatSize(apkSize)}，sha256=${apkSha256.slice(0, 12)}…）`)
}

main().catch((err) => {
  console.error('生成更新清单失败：', err.message || err)
  process.exit(1)
})