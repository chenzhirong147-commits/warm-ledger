// 统一文件导出入口：Web 走 Blob + <a download>，Android 走 Filesystem + 系统分享面板
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { isNativeApp } from './native'
import { runWithoutAutoLock } from '../composables/usePrivacyLock'

export async function exportTextFile({ content, filename, mimeType, title }) {
  if (!isNativeApp()) {
    triggerWebDownload(new Blob([content], { type: mimeType }), filename)
    return
  }

  // 写入缓存目录后调起系统分享（微信 / 网盘 / 另存为均可）
  const result = await Filesystem.writeFile({
    path: filename,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8
  })

  // 分享面板同样会把 App 顶到后台，守卫避免返回后被隐私锁误锁
  try {
    await runWithoutAutoLock(() =>
      Share.share({
        title: title || '导出账单文件',
        url: result.uri,
        dialogTitle: '导出或分享账单文件'
      })
    )
  } catch (err) {
    if (!/cancel/i.test(String(err?.message || ''))) {
      throw err
    }
  }
}

function triggerWebDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
