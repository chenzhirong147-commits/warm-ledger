// 小票 / 照片附件：Android 端 Camera + Filesystem 本地文件；Web 端 input[file] + IndexedDB 存储
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { isNativeApp } from './native'
import { storage } from '../db/storage'
import { runWithoutAutoLock, armAutoLockBypass } from '../composables/usePrivacyLock'

const MAX_EDGE = 1280
const JPEG_QUALITY = 0.78
const RECEIPTS_DIR = 'receipts'

function makeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

/** 将图片源（dataURL 或 ObjectURL）压缩为 JPEG dataURL（最长边 1280px） */
function compressImage(dataUrlOrObjectUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      let { width, height } = img
      if (width > MAX_EDGE || height > MAX_EDGE) {
        const ratio = Math.min(MAX_EDGE / width, MAX_EDGE / height)
        width = Math.round(width * ratio)
        height = Math.round(height * ratio)
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY))
    }
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = dataUrlOrObjectUrl
  })
}

function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',')
  const mime = head.match(/data:(.*?);/)?.[1] || 'image/jpeg'
  const bytes = atob(body)
  const arr = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

/** 读取图片文件为 dataURL（Web 端 input 选图用） */
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsDataURL(file)
  })
}

/** Web 端选择图片：弹出系统文件选择器 */
function pickImageWeb() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      fileToDataUrl(file).then(resolve).catch(reject)
    }
    input.click()
  })
}

/**
 * 选择 / 拍摄一张小票照片并本地持久化
 * @param {'camera' | 'gallery'} source
 * @returns {Promise<string | null>} 相对路径或 null（用户取消）
 */
export async function pickAndSaveReceipt(source = 'camera') {
  let rawDataUrl = null

  if (isNativeApp()) {
    try {
      // 拍照/选相册会把 App 顶到后台：守卫挂起自动锁，返回后不被误锁
      const photo = await runWithoutAutoLock(() =>
        Camera.getPhoto({
          quality: 85,
          allowEditing: false,
          correctOrientation: true,
          resultType: CameraResultType.DataUrl,
          source: source === 'gallery' ? CameraSource.Photos : CameraSource.Camera,
          promptLabelHeader: '添加小票照片',
          promptLabelCancel: '取消',
          promptLabelPhoto: '从相册选择',
          promptLabelPicture: '立即拍照'
        })
      )
      rawDataUrl = photo?.dataUrl || null
    } catch {
      // 用户取消或权限拒绝
      return null
    }
  } else {
    // Web 降级：无法 await 的系统文件选择器，先挂起自动锁
    armAutoLockBypass()
    rawDataUrl = await pickImageWeb()
  }
  if (!rawDataUrl) return null

  const compressed = await compressImage(rawDataUrl)
  const path = `${RECEIPTS_DIR}/${makeId()}.jpg`

  if (isNativeApp()) {
    const base64 = compressed.split(',')[1]
    await Filesystem.mkdir({
      path: RECEIPTS_DIR,
      directory: Directory.Data,
      recursive: true
    }).catch(() => {})
    await Filesystem.writeFile({
      path,
      data: base64,
      directory: Directory.Data
    })
  } else {
    await storage.putReceipt(path, dataUrlToBlob(compressed))
  }
  return path
}

/** 获取小票图片可直接渲染的 URL（Android: base64 dataURL；Web: ObjectURL） */
export async function getReceiptUrl(path) {
  if (!path) return ''
  if (isNativeApp()) {
    try {
      const res = await Filesystem.readFile({ path, directory: Directory.Data })
      return `data:image/jpeg;base64,${res.data}`
    } catch {
      return ''
    }
  }
  const row = await storage.getReceipt(path)
  if (!row?.blob) return ''
  return URL.createObjectURL(row.blob)
}

/** 删除本地小票文件（账单删除 / 移除附件时调用） */
export async function deleteReceiptFile(path) {
  if (!path) return
  if (isNativeApp()) {
    try {
      await Filesystem.deleteFile({ path, directory: Directory.Data })
    } catch {
      // 文件不存在忽略
    }
    return
  }
  await storage.deleteReceipt(path).catch(() => {})
}

/** 释放 Web 端 createObjectURL 分配的内存句柄（原生 dataURL 安全忽略） */
export function revokeReceiptUrl(url) {
  if (typeof url === 'string' && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // ignore
    }
  }
}