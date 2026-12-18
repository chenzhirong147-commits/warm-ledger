<script setup>
import { ref } from 'vue'
import { Cloud } from 'lucide-vue-next'
import { useLedger, showToast } from '../../composables/useLedger'
import { importJsonBackup, markBackupDone } from '../../utils/backup'
import {
  getWebdavConfig,
  saveWebdavConfig,
  testWebdavConnection,
  uploadEncryptedBackup,
  downloadEncryptedBackup
} from '../../platform/webdav'
import {
  getGithubSyncConfig,
  saveGithubSyncConfig,
  testGithubConnection,
  uploadEncryptedToGithub,
  downloadEncryptedFromGithub
} from '../../platform/githubSync'

const emit = defineEmits(['backup-done', 'config-changed'])
const { reloadAll } = useLedger()

const cloudTab = ref('github') // 'github' | 'webdav'

// ===== GitHub 私有库同步 =====
const ghCfg = ref(getGithubSyncConfig())
const ghToken = ref(ghCfg.value.token || '')
const ghRememberToken = ref(ghCfg.value.saveToken)
const ghPassphrase = ref(ghCfg.value.passphrase || '')
const ghRememberPass = ref(ghCfg.value.savePassphrase)
const ghBusy = ref('')

function persistGhCfg() {
  saveGithubSyncConfig({
    ...ghCfg.value,
    saveToken: ghRememberToken.value,
    token: ghRememberToken.value ? ghToken.value : '',
    savePassphrase: ghRememberPass.value,
    passphrase: ghRememberPass.value ? ghPassphrase.value : ''
  })
  emit('config-changed')
}

function getGhRuntimeCfg() {
  return { ...ghCfg.value, token: ghToken.value }
}

async function handleGhTest() {
  if (ghBusy.value) return
  ghBusy.value = 'test'
  try {
    persistGhCfg()
    const res = await testGithubConnection(getGhRuntimeCfg())
    showToast(`私有库 ${res.slug}（${res.branch}）校验通过`)
  } catch (err) {
    showToast(err.message || '连接失败')
  } finally {
    ghBusy.value = ''
  }
}

async function handleGhUpload() {
  if (ghBusy.value) return
  if (ghPassphrase.value.length < 4) {
    showToast('请先设置至少 4 位加密口令')
    return
  }
  ghBusy.value = 'upload'
  try {
    persistGhCfg()
    await uploadEncryptedToGithub(getGhRuntimeCfg(), ghPassphrase.value)
    markBackupDone()
    emit('backup-done')
    showToast('已在本机加密并推送到 GitHub 私有库')
  } catch (err) {
    showToast(err.message || '推送失败')
  } finally {
    ghBusy.value = ''
  }
}

async function handleGhDownload() {
  if (ghBusy.value) return
  ghBusy.value = 'download'
  try {
    persistGhCfg()
    const text = await downloadEncryptedFromGithub(getGhRuntimeCfg(), ghPassphrase.value)
    const res = await importJsonBackup(text, 'merge')
    await reloadAll()
    showToast(`GitHub 拉取成功：新增 ${res.added} 条，跳过重复 ${res.skipped} 条`)
  } catch (err) {
    showToast(err.message || '拉取失败')
  } finally {
    ghBusy.value = ''
  }
}

// ===== WebDAV 端到端加密云备份（备选） =====
const davCfg = ref(getWebdavConfig())
const davPassphrase = ref(davCfg.value.passphrase || '')
const davRememberPass = ref(davCfg.value.savePassphrase)
const davBusy = ref('')

function persistDavCfg() {
  saveWebdavConfig({
    ...davCfg.value,
    savePassphrase: davRememberPass.value,
    passphrase: davRememberPass.value ? davPassphrase.value : ''
  })
  emit('config-changed')
}

async function handleDavTest() {
  if (davBusy.value) return
  davBusy.value = 'test'
  try {
    persistDavCfg()
    await testWebdavConnection(davCfg.value)
    showToast('WebDAV 连接成功')
  } catch (err) {
    showToast(err.message || '连接失败')
  } finally {
    davBusy.value = ''
  }
}

async function handleDavUpload() {
  if (davBusy.value) return
  if (davPassphrase.value.length < 4) {
    showToast('请先设置至少 4 位加密口令')
    return
  }
  davBusy.value = 'upload'
  try {
    persistDavCfg()
    await uploadEncryptedBackup(davCfg.value, davPassphrase.value)
    markBackupDone()
    emit('backup-done')
    showToast('已加密上传到 WebDAV 云端')
  } catch (err) {
    showToast(err.message || '上传失败')
  } finally {
    davBusy.value = ''
  }
}

async function handleDavDownload() {
  if (davBusy.value) return
  davBusy.value = 'download'
  try {
    persistDavCfg()
    const text = await downloadEncryptedBackup(davCfg.value, davPassphrase.value)
    const res = await importJsonBackup(text, 'merge')
    await reloadAll()
    showToast(`云端拉取成功：新增 ${res.added} 条，跳过重复 ${res.skipped} 条`)
  } catch (err) {
    showToast(err.message || '拉取失败')
  } finally {
    davBusy.value = ''
  }
}
</script>

<template>
  <div class="space-y-3">
    <div class="grid grid-cols-2 gap-1.5 p-1 rounded-2xl journal-segment">
      <button
        type="button"
        class="py-1.5 rounded-xl text-xs font-semibold transition"
        :class="cloudTab === 'github' ? 'bg-[#FFFDF9] text-[#D97757] shadow-2xs' : 'text-[#8C7E72]'"
        @click="cloudTab = 'github'"
      >
        GitHub 私有库（免网盘）
      </button>
      <button
        type="button"
        class="py-1.5 rounded-xl text-xs font-semibold transition"
        :class="cloudTab === 'webdav' ? 'bg-[#FFFDF9] text-[#5B84B1] shadow-2xs' : 'text-[#8C7E72]'"
        @click="cloudTab = 'webdav'"
      >
        WebDAV（坚果云等）
      </button>
    </div>

    <!-- GitHub 私有仓库端到端加密同步 -->
    <div v-if="cloudTab === 'github'" class="journal-card rounded-[22px] p-4 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <Cloud :size="15" class="text-[#D97757]" />
          <h2 class="text-sm font-bold text-[#3D352E]">GitHub 私有库加密同步</h2>
        </div>
        <span class="px-2 py-0.5 rounded-full bg-[#FCEEE8] text-[#D97757] text-[10px] font-semibold shrink-0">
          AES-256 本地加密
        </span>
      </div>
      <p class="text-xs text-[#8C7E72] leading-relaxed">
        请先在 GitHub 新建一个 <b>Private 私有仓库</b>（勿用公开仓库），并创建仅限该仓库 <code class="px-1 rounded bg-[#F3ECE2]">Contents 读写</code> 权限的 Token。数据在本机加密后再推送，自带历史版本记录。
      </p>

      <div class="space-y-2">
        <input
          v-model="ghCfg.repo"
          type="text"
          placeholder="私有仓库（如：用户名/warm-ledger-backup）"
          class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
        />
        <div class="grid grid-cols-2 gap-2">
          <input
            v-model="ghCfg.branch"
            type="text"
            placeholder="分支（默认 main）"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
          />
          <input
            v-model="ghCfg.path"
            type="text"
            placeholder="文件名（warm-ledger-backup.enc）"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
          />
        </div>
        <input
          v-model="ghToken"
          type="password"
          placeholder="GitHub Personal Access Token（ghp_ / github_pat_）"
          class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
        />
        <input
          v-model="ghPassphrase"
          type="password"
          placeholder="端到端加密口令（至少 4 位，务必牢记）"
          class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
        />
        <div class="space-y-1.5 pt-0.5">
          <label class="flex items-center gap-2 text-[11px] text-[#8C7E72]">
            <input v-model="ghRememberToken" type="checkbox" class="accent-[#D97757]" />
            在本机记住 GitHub Token（直连 GitHub，不经过第三方代理）
          </label>
          <label class="flex items-center gap-2 text-[11px] text-[#8C7E72]">
            <input v-model="ghRememberPass" type="checkbox" class="accent-[#D97757]" />
            在本机记住加密口令（不勾选则每次需手动输入）
          </label>
        </div>
      </div>

      <div class="grid grid-cols-3 gap-2 pt-0.5">
        <button
          type="button"
          class="py-2 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-[11px] font-semibold text-[#5B4F45] active:scale-95 disabled:opacity-50 whitespace-nowrap"
          :disabled="Boolean(ghBusy)"
          @click="handleGhTest"
        >
          {{ ghBusy === 'test' ? '校验中…' : '校验私有库' }}
        </button>
        <button
          type="button"
          class="py-2 rounded-xl bg-[#D97757] text-[11px] font-semibold text-white active:scale-95 disabled:opacity-50 whitespace-nowrap"
          :disabled="Boolean(ghBusy)"
          @click="handleGhUpload"
        >
          {{ ghBusy === 'upload' ? '推送中…' : '加密推送' }}
        </button>
        <button
          type="button"
          class="py-2 rounded-xl bg-[#FCEEE8] text-[11px] font-semibold text-[#D97757] active:scale-95 disabled:opacity-50 whitespace-nowrap"
          :disabled="Boolean(ghBusy)"
          @click="handleGhDownload"
        >
          {{ ghBusy === 'download' ? '拉取中…' : '拉取合并' }}
        </button>
      </div>
    </div>

    <!-- WebDAV 端到端加密云备份（支持坚果云） -->
    <div v-else class="journal-card rounded-[22px] p-4 space-y-2.5">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5">
          <Cloud :size="15" class="text-[#5B84B1]" />
          <h2 class="text-sm font-bold text-[#3D352E]">WebDAV 加密云备份</h2>
        </div>
        <span class="px-2 py-0.5 rounded-full bg-[#EEF5FA] text-[#5B84B1] text-[10px] font-semibold">
          AES-256 本地加密
        </span>
      </div>
      <p class="text-xs text-[#8C7E72] leading-relaxed">
        上传前在设备本地加密（PBKDF2 + AES-GCM-256），云端只存密文，支持坚果云等 WebDAV 服务。
      </p>

      <div class="space-y-2">
        <input
          v-model="davCfg.url"
          type="url"
          placeholder="WebDAV 地址（如 https://dav.jianguoyun.com/dav/）"
          class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
        />
        <div class="grid grid-cols-2 gap-2">
          <input
            v-model="davCfg.username"
            type="text"
            placeholder="账号 / 邮箱"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
          />
          <input
            v-model="davCfg.password"
            type="password"
            placeholder="应用密码"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
          />
        </div>
        <input
          v-model="davPassphrase"
          type="password"
          placeholder="加密口令（至少 4 位，务必牢记）"
          class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
        />
        <label class="flex items-center gap-2 text-[11px] text-[#8C7E72]">
          <input v-model="davRememberPass" type="checkbox" class="accent-[#D97757]" />
          在本机记住加密口令（不勾选则每次需手动输入）
        </label>
      </div>

      <div class="grid grid-cols-3 gap-2 pt-0.5">
        <button
          class="py-2 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-[11px] font-semibold text-[#5B4F45] active:scale-95 disabled:opacity-50"
          :disabled="Boolean(davBusy)"
          @click="handleDavTest"
        >
          {{ davBusy === 'test' ? '测试中…' : '测试连接' }}
        </button>
        <button
          class="py-2 rounded-xl bg-[#D97757] text-[11px] font-semibold text-white active:scale-95 disabled:opacity-50"
          :disabled="Boolean(davBusy)"
          @click="handleDavUpload"
        >
          {{ davBusy === 'upload' ? '上传中…' : '加密上传' }}
        </button>
        <button
          class="py-2 rounded-xl bg-[#FCEEE8] text-[11px] font-semibold text-[#D97757] active:scale-95 disabled:opacity-50"
          :disabled="Boolean(davBusy)"
          @click="handleDavDownload"
        >
          {{ davBusy === 'download' ? '拉取中…' : '云端拉取合并' }}
        </button>
      </div>
    </div>
  </div>
</template>
