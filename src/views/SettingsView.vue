<script setup>
import { ref, computed, watch, inject, nextTick, onMounted, onActivated, onDeactivated, onBeforeUnmount } from 'vue'
import {
  Trash2,
  Pencil,
  Download,
  Upload,
  FileSpreadsheet,
  Sparkles,
  Zap,
  Tag,
  Database,
  FileUp,
  Lock,
  KeyRound,
  Fingerprint,
  BellRing,
  Sun,
  Moon,
  MonitorSmartphone,
  Wallet,
  Cloud,
  RefreshCw,
  ArrowLeft,
  ChevronRight
} from 'lucide-vue-next'
import BillImportModal from '../components/BillImportModal.vue'
import PrivacyLockModal from '../components/PrivacyLockModal.vue'
import SettingsCategoriesTab from '../components/settings/SettingsCategoriesTab.vue'
import SettingsAutomationTab from '../components/settings/SettingsAutomationTab.vue'
import SettingsCloudSyncTab from '../components/settings/SettingsCloudSyncTab.vue'
import SettingsUpdaterTab from '../components/settings/SettingsUpdaterTab.vue'
import { useLedger, showToast } from '../composables/useLedger'
import { usePrivacyLock, armAutoLockBypass } from '../composables/usePrivacyLock'
import { useBackClose } from '../composables/useBackClose'
import { exportJsonBackup, importJsonBackup, exportCsvBills, getLastBackupAt, readFileAsText } from '../utils/backup'
import { parseBillFile } from '../utils/billImporter'
import { formatMoney } from '../utils/format'
import { isBiometricAvailable } from '../platform/biometric'
import { isNativeApp } from '../platform/native'
import { useTheme } from '../composables/useTheme'
import { getWebdavConfig } from '../platform/webdav'
import { getGithubSyncConfig } from '../platform/githubSync'
import { useAppUpdater } from '../composables/useAppUpdater'
import {
  ensureNotificationPermission,
  getDailyReminderConfig,
  setDailyReminderConfig
} from '../platform/notifications'

const {
  transactions,
  categories,
  templates,
  recurringRules,
  reloadAll,
  seedDemoData,
  clearAllTransactions,
  accounts,
  accountsEnabled,
  accountBalances,
  totalAssets,
  setAccountsEnabled,
  saveAccount,
  deleteAccount
} = useLedger()

const {
  enabled: lockEnabled,
  biometricEnabled,
  autoLockMinutes,
  setAutoLockMinutes,
  setBiometricEnabled,
  lockNow
} = usePrivacyLock()

// 生物识别开关（仅原生 App 且硬件支持时显示）
const biometricSupported = ref(false)
onMounted(async () => {
  biometricSupported.value = await isBiometricAvailable()
})

function toggleBiometric() {
  const next = !biometricEnabled.value
  setBiometricEnabled(next)
  showToast(next ? '已开启指纹/面容解锁' : '已关闭生物识别，仅用 PIN 解锁')
}

// 每日记账提醒（仅原生 App 显示）
const nativeEnv = isNativeApp()

// ===== 应用自动更新（摘要状态供一级菜单展示） =====
const {
  checking: updateChecking,
  updateInfo,
  versionLabel,
  resetBuiltInBundle
} = useAppUpdater()

// 暖昼 / 暖夜主题
const { themeMode, setThemeMode } = useTheme()

// ===== 多账户与资产管理 =====
function toggleAccountsEnabled() {
  const next = !accountsEnabled.value
  setAccountsEnabled(next)
  showToast(next ? '已启用多账户资产（记账页可选择账户）' : '已关闭多账户，回到极简单账本')
}

const editingAccountId = ref('')
const accountForm = ref({ id: '', name: '', initialBalance: '' })

function openAccountEdit(acc) {
  editingAccountId.value = acc.id
  accountForm.value = { id: acc.id, name: acc.name, initialBalance: String(acc.initialBalance || 0) }
}

async function submitAccountEdit() {
  if (!accountForm.value.name.trim()) {
    showToast('请输入账户名称')
    return
  }
  await saveAccount(accountForm.value)
  editingAccountId.value = ''
  showToast('账户已更新')
}

async function removeAccount(acc) {
  try {
    await deleteAccount(acc.id)
    showToast('账户已删除')
  } catch (err) {
    showToast(err.message || '删除失败')
  }
}

// ===== 云同步菜单摘要状态 =====
const cloudConfigTick = ref(0)
function refreshCloudSummary() {
  cloudConfigTick.value++
}
function onCloudBackupDone() {
  lastBackupLabel.value = formatBackupTime(getLastBackupAt())
}

const ghConfigured = computed(() => {
  void cloudConfigTick.value
  const cfg = getGithubSyncConfig()
  return Boolean(cfg.repo.trim() && cfg.token.trim())
})
const davConfigured = computed(() => {
  void cloudConfigTick.value
  const cfg = getWebdavConfig()
  return Boolean(cfg.url.trim() && cfg.username.trim())
})
const reminderEnabled = ref(false)
const reminderHour = ref(21)
const reminderMinute = ref(0)

function loadReminderConfig() {
  const cfg = getDailyReminderConfig()
  reminderEnabled.value = cfg.enabled
  reminderHour.value = cfg.hour
  reminderMinute.value = cfg.minute
}

onMounted(loadReminderConfig)

function pad(n) {
  return String(n).padStart(2, '0')
}

const reminderTimeLabel = computed(
  () => `${pad(reminderHour.value)}:${pad(reminderMinute.value)}`
)

async function applyReminderTime(hour = reminderHour.value, minute = reminderMinute.value) {
  reminderHour.value = hour
  reminderMinute.value = minute
  await setDailyReminderConfig({ enabled: reminderEnabled.value, hour, minute })
  if (reminderEnabled.value) {
    showToast(`提醒时间已设为 ${pad(hour)}:${pad(minute)}`)
  }
}

// 步进连点防抖：UI 时间即时更新，停手 400ms 后统一写入配置、调度通知并只提示一次
let reminderApplyTimer = null

function queueReminderApply(hour, minute) {
  reminderHour.value = hour
  reminderMinute.value = minute
  if (reminderApplyTimer) clearTimeout(reminderApplyTimer)
  reminderApplyTimer = setTimeout(() => {
    reminderApplyTimer = null
    applyReminderTime(reminderHour.value, reminderMinute.value)
  }, 400)
}

function adjustReminderHour(delta) {
  queueReminderApply((reminderHour.value + delta + 24) % 24, reminderMinute.value)
}

function adjustReminderMinute(delta) {
  queueReminderApply(reminderHour.value, (reminderMinute.value + delta + 60) % 60)
}

const reminderPresets = [
  { h: 7, m: 30 },
  { h: 12, m: 30 },
  { h: 20, m: 0 },
  { h: 21, m: 0 },
  { h: 22, m: 0 }
]

async function onToggleReminder() {
  // 清理待执行的防抖写入，避免关开关后 400ms 内被旧定时器再次写盘
  if (reminderApplyTimer) {
    clearTimeout(reminderApplyTimer)
    reminderApplyTimer = null
  }
  const next = !reminderEnabled.value
  // 仅开启时校验/申请系统通知权限；关闭永不卡死
  if (next) {
    const res = await ensureNotificationPermission()
    if (!res.granted) {
      showToast('请先在系统设置中允许暖账发送通知')
      return
    }
  }
  await setDailyReminderConfig({ enabled: next, hour: reminderHour.value, minute: reminderMinute.value })
  reminderEnabled.value = next
  showToast(
    next
      ? `每天 ${pad(reminderHour.value)}:${pad(reminderMinute.value)} 提醒记账`
      : '已关闭每日提醒'
  )
}

const lockModalOpen = ref(false)
const lockModalMode = ref('setup') // 'setup' | 'change' | 'disable'

function openLockSetup() {
  lockModalMode.value = 'setup'
  lockModalOpen.value = true
}

function openLockChange() {
  lockModalMode.value = 'change'
  lockModalOpen.value = true
}

function openLockDisable() {
  lockModalMode.value = 'disable'
  lockModalOpen.value = true
}

const settingsRootEl = ref(null)
const isSettingsActive = ref(true)
// 'menu' | 'categories' | 'automation' | 'accounts' | 'backup' | 'webdav' | 'privacy' | 'reminder' | 'updater' | 'cleanup'
const activePage = ref('menu')

const SUBPAGE_TITLES = {
  categories: '分类管理',
  automation: '模板与周期账单',
  accounts: '多账户与资产',
  backup: '本地备份与导出',
  webdav: '加密云同步',
  privacy: '本地隐私锁',
  reminder: '每日记账提醒',
  updater: '应用更新',
  cleanup: '体验与清理'
}

function openPage(page) {
  activePage.value = page
  nextTick(() => settingsRootEl.value?.closest('main')?.scrollTo({ top: 0 }))
}

function goMenu() {
  activePage.value = 'menu'
  nextTick(() => settingsRootEl.value?.closest('main')?.scrollTo({ top: 0 }))
}

const shellResetTicks = inject('shellResetTicks', null)
if (shellResetTicks?.settingsResetTick) {
  watch(
    shellResetTicks.settingsResetTick,
    () => {
      goMenu()
    },
    { flush: 'sync' }
  )
}

onActivated(() => {
  isSettingsActive.value = true
})

onDeactivated(() => {
  isSettingsActive.value = false
})

// 原生 App：系统返回键在二级页优先返回「我的」菜单，且切走 Tab 后不拦截
useBackClose(
  computed(() => isSettingsActive.value && activePage.value !== 'menu'),
  goMenu
)

onBeforeUnmount(() => {
  if (reminderApplyTimer) clearTimeout(reminderApplyTimer)
})

// 导入 JSON 备份（支持合并去重 / 全量覆盖）
const fileInputEl = ref(null)
const jsonImportMode = ref('merge') // 'merge' | 'overwrite'
const lastBackupLabel = ref(formatBackupTime(getLastBackupAt()))

function formatBackupTime(ts) {
  if (!ts) return 'JSON 恢复 / 导出'
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `上次备份 ${y}-${m}-${day}`
}

// 导入微信/支付宝/通用 CSV/XLSX 账单
const billFileInputEl = ref(null)
const billImportOpen = ref(false)
const billImportResult = ref(null)

function triggerImport(mode = 'merge') {
  if (mode === 'overwrite') {
    // 手账风确认弹窗替代原生 window.confirm
    openConfirm(
      {
        title: '全量覆盖恢复',
        message: '将清空本机现有账单并完整替换为备份文件中的数据，此操作不可撤销，确定继续吗？'
      },
      () => openJsonFilePicker('overwrite')
    )
    return
  }
  openJsonFilePicker(mode)
}

// 统一文件选择器入口：系统文件选择器会把 App 顶到后台，先挂起隐私锁防误锁
function openJsonFilePicker(mode = 'merge') {
  armAutoLockBypass()
  jsonImportMode.value = mode
  fileInputEl.value?.click()
}

function triggerBillImport() {
  armAutoLockBypass()
  billFileInputEl.value?.click()
}

async function runJsonImport(file, mode) {
  const res = await importJsonBackup(file, mode)
  await reloadAll()
  if (res.mode === 'merge') {
    showToast(`合并完成：新增 ${res.added} 条，跳过重复 ${res.skipped} 条`)
  } else {
    showToast(`全量恢复成功：${res.added} 条账单`)
  }
}

async function onBillFileSelected(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    // 兼容误从「导入外部账单」入口选择暖账 JSON 备份的情况，自动识别并引导合并导入
    if (/\.json$/i.test(file.name || '') || file.type === 'application/json') {
      const text = (await readFileAsText(file)).replace(/^\uFEFF/, '').trim()
      let parsed = null
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = null
      }
      if (parsed && parsed.app === 'warm-ledger' && typeof parsed.data === 'object') {
        openConfirm(
          {
            title: '检测到暖账 JSON 备份',
            message: `「${file.name}」是暖账导出备份，是否按「合并导入」恢复（保留现有账单并自动去重）？`,
            danger: false
          },
          async () => {
            try {
              await runJsonImport(text, 'merge')
            } catch (err) {
              showToast(err.message || '导入失败')
            }
          }
        )
        return
      }
      showToast('外部账单导入仅支持微信/支付宝/通用 CSV 或 XLSX；JSON 备份请确认未损坏')
      return
    }

    const res = await parseBillFile(file, transactions.value, categories.value)
    if (!res.items.length) {
      showToast('未解析到有效的收支记录，请检查文件内容')
      return
    }
    billImportResult.value = res
    billImportOpen.value = true
  } catch (err) {
    showToast(err.message || '账单解析失败')
  }
}

async function onFileSelected(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    await runJsonImport(file, jsonImportMode.value)
  } catch (err) {
    showToast(err.message || '导入失败')
  }
}

async function handleExportJson() {
  await exportJsonBackup()
  lastBackupLabel.value = formatBackupTime(getLastBackupAt())
  showToast('JSON 备份文件已导出')
}

async function handleExportCsv() {
  await exportCsvBills()
  showToast('CSV 账单已导出，可直接用 Excel 打开')
}

async function handleClearAll() {
  openConfirm(
    {
      title: '清空所有账单',
      message: '确定清空所有账单记录吗？建议先导出 JSON 备份，清空后可通过备份恢复。'
    },
    () => clearAllTransactions()
  )
}

// ===== 手账风确认弹窗（支持系统返回键取消） =====
const confirmOpen = ref(false)
const confirmTitle = ref('')
const confirmMessage = ref('')
const confirmDanger = ref(true)
let confirmHandler = null

function openConfirm({ title, message, danger = true }, onOk) {
  confirmTitle.value = title
  confirmMessage.value = message
  confirmDanger.value = danger
  confirmHandler = onOk
  confirmOpen.value = true
}

function closeConfirm() {
  confirmOpen.value = false
  confirmHandler = null
}

function onConfirmOk() {
  const handler = confirmHandler
  closeConfirm()
  handler?.()
}

// 恢复内置版本前二次确认，防止误触直接删包重载
function confirmResetBuiltInBundle() {
  openConfirm(
    {
      title: '恢复内置出厂版本',
      message:
        '将删除已下载的热更新包并重新加载内置版本，前端将回到当前 APK 内置的稳定版本（不影响账单数据）。确定继续吗？'
    },
    () => resetBuiltInBundle()
  )
}

useBackClose(confirmOpen, closeConfirm)
</script>

<template>
  <div ref="settingsRootEl" class="px-4 pt-4 pb-6 space-y-4">
    <!-- ============ 菜单首页：一屏清爽分组导航 + 行内主题切换 ============ -->
    <template v-if="activePage === 'menu'">
      <!-- 顶部概览名片 + 外观主题行内直切 -->
      <div class="journal-card rounded-[24px] p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <h1 class="text-lg font-bold text-[#3D352E]">我的手账</h1>
            <p class="text-xs text-[#9A8B7E] mt-0.5 num-font">
              本地已记录 {{ transactions.length }} 笔账单 · {{ categories.length }} 个分类
            </p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              v-if="lockEnabled"
              type="button"
              class="w-7 h-7 rounded-full bg-[#FCEEE8] text-[#D97757] flex items-center justify-center active:scale-95 transition"
              title="立即锁屏"
              aria-label="立即锁屏"
              @click="lockNow"
            >
              <Lock :size="13" />
            </button>
            <div class="px-2.5 py-1 rounded-full bg-[#E9F5EE] text-[#529471] text-[11px] font-medium">
              {{ nativeEnv ? 'SQLite 离线' : 'IndexedDB 离线' }}
            </div>
          </div>
        </div>

        <!-- 外观主题行内 3 态直切 -->
        <div class="grid grid-cols-3 gap-1 p-1 rounded-2xl journal-segment">
          <button
            v-for="opt in [
              { val: 'system', label: '跟随系统' },
              { val: 'light', label: '暖昼' },
              { val: 'dark', label: '暖夜' }
            ]"
            :key="opt.val"
            type="button"
            class="py-1.5 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1"
            :class="themeMode === opt.val ? 'bg-[#FFFDF9] text-[#3D352E] shadow-2xs' : 'text-[#8C7E72]'"
            @click="setThemeMode(opt.val)"
          >
            <Sun v-if="opt.val === 'light'" :size="13" />
            <Moon v-else-if="opt.val === 'dark'" :size="13" />
            <MonitorSmartphone v-else :size="13" />
            {{ opt.label }}
          </button>
        </div>
      </div>

      <!-- 分组 1：记账习惯 -->
      <div class="space-y-1.5">
        <div class="text-[11px] font-semibold text-[#9A8B7E] px-1">记账习惯</div>
        <div class="journal-card rounded-[22px] divide-y divide-[#F4ECE1] overflow-hidden">
          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('categories')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shrink-0">
                <Tag :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">分类管理</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] text-[#9A8B7E] num-font">{{ categories.length }} 个分类</span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>

          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('automation')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FFF6EA] text-[#C7923E] flex items-center justify-center shrink-0">
                <Zap :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">模板与周期账单</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] text-[#9A8B7E] num-font">
                {{ templates.length }} 模板 · {{ recurringRules.length }} 周期
              </span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>

          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('accounts')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#EEF5FA] text-[#5B84B1] flex items-center justify-center shrink-0">
                <Wallet :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">多账户与资产</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span
                class="text-[11px] num-font"
                :class="accountsEnabled ? 'text-[#529471] font-medium' : 'text-[#9A8B7E]'"
              >
                {{ accountsEnabled ? `${accounts.length} 个账户` : '未开启' }}
              </span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>
        </div>
      </div>

      <!-- 分组 2：数据与同步 -->
      <div class="space-y-1.5">
        <div class="text-[11px] font-semibold text-[#9A8B7E] px-1">数据与同步</div>
        <div class="journal-card rounded-[22px] divide-y divide-[#F4ECE1] overflow-hidden">
          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="triggerBillImport"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shrink-0">
                <FileUp :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">导入外部账单</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] text-[#9A8B7E]">微信 / 支付宝 / CSV</span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>

          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('backup')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#E9F5EE] text-[#529471] flex items-center justify-center shrink-0">
                <Download :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">本地备份与导出</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] text-[#9A8B7E] num-font">{{ lastBackupLabel }}</span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>

          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('webdav')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#EEF5FA] text-[#5B84B1] flex items-center justify-center shrink-0">
                <Cloud :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">加密云同步（GitHub / WebDAV）</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span
                class="text-[11px]"
                :class="ghConfigured || davConfigured ? 'text-[#529471] font-medium' : 'text-[#9A8B7E]'"
              >
                {{ ghConfigured ? 'GitHub 已配置' : davConfigured ? 'WebDAV 已配置' : '未配置' }}
              </span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>
        </div>
      </div>

      <!-- 分组 3：安全与提醒 -->
      <div class="space-y-1.5">
        <div class="text-[11px] font-semibold text-[#9A8B7E] px-1">安全与提醒</div>
        <div class="journal-card rounded-[22px] divide-y divide-[#F4ECE1] overflow-hidden">
          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('privacy')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shrink-0">
                <Lock :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">本地隐私锁</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span
                class="text-[11px]"
                :class="lockEnabled ? 'text-[#529471] font-medium' : 'text-[#9A8B7E]'"
              >
                {{ lockEnabled ? '已开启' : '未开启' }}
              </span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>

          <button
            v-if="nativeEnv"
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('reminder')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FFF6EA] text-[#C7923E] flex items-center justify-center shrink-0">
                <BellRing :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">每日记账提醒</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span
                class="text-[11px] num-font"
                :class="reminderEnabled ? 'text-[#529471] font-medium' : 'text-[#9A8B7E]'"
              >
                {{ reminderEnabled ? `每天 ${reminderTimeLabel}` : '已关闭' }}
              </span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>
        </div>
      </div>

      <!-- 分组 4：应用与关于 -->
      <div class="space-y-1.5">
        <div class="text-[11px] font-semibold text-[#9A8B7E] px-1">应用与关于</div>
        <div class="journal-card rounded-[22px] divide-y divide-[#F4ECE1] overflow-hidden">
          <button
            v-if="nativeEnv"
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('updater')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shrink-0">
                <RefreshCw :size="15" :class="updateChecking ? 'animate-spin' : ''" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">检查应用更新</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span v-if="updateInfo" class="w-2 h-2 rounded-full bg-[#D97757]" />
              <span
                class="text-[11px] num-font"
                :class="updateInfo ? 'text-[#D97757] font-semibold' : 'text-[#9A8B7E]'"
              >
                {{ updateInfo ? `发现新版本 ${updateInfo.version}` : versionLabel }}
              </span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>

          <div
            v-else
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shrink-0">
                <Sparkles :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">当前版本</span>
            </div>
            <span class="text-[11px] text-[#9A8B7E] num-font shrink-0">{{ versionLabel }}</span>
          </div>

          <button
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left active:opacity-75 transition"
            @click="openPage('cleanup')"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#F3ECE2] text-[#7A6C60] flex items-center justify-center shrink-0">
                <Database :size="15" />
              </span>
              <span class="text-[13px] font-semibold text-[#3D352E]">体验与清理</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[11px] text-[#9A8B7E]">示例数据 / 清空</span>
              <ChevronRight :size="15" class="text-[#B1A396]" />
            </div>
          </button>
        </div>
      </div>
    </template>

    <!-- ============ 二级子页（统一顶栏返回 + 单页聚焦） ============ -->
    <template v-else>
      <div class="flex items-center justify-between gap-2 pb-1">
        <button
          type="button"
          class="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EDE4D8] text-[#6B5D52] flex items-center justify-center active:scale-95 transition shrink-0"
          aria-label="返回设置菜单"
          @click="goMenu"
        >
          <ArrowLeft :size="17" />
        </button>
        <h1 class="text-base font-bold text-[#3D352E] truncate">{{ SUBPAGE_TITLES[activePage] }}</h1>
        <div class="w-8 shrink-0" />
      </div>

      <!-- 1. 自定义分类管理 -->
      <SettingsCategoriesTab v-if="activePage === 'categories'" />

      <!-- 2. 快捷模板与周期账单 -->
      <SettingsAutomationTab v-else-if="activePage === 'automation'" />

    <!-- 3. 本地隐私锁 -->
    <div v-else-if="activePage === 'privacy'" class="journal-card rounded-[22px] p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <Lock :size="15" class="text-[#D97757]" />
            <h2 class="text-sm font-bold text-[#3D352E]">本地隐私锁</h2>
          </div>
          <span
            class="px-2 py-0.5 rounded-full text-[10px] font-semibold"
            :class="lockEnabled ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#F3ECE2] text-[#8C7E72]'"
          >
            {{ lockEnabled ? '保护中' : '未开启' }}
          </span>
        </div>

        <p class="text-xs text-[#8C7E72] leading-relaxed">
          设置 4 位本地 PIN 密码，每次打开应用或切后台超时后自动锁定，密码仅在本机加密哈希存储。
        </p>

        <div v-if="!lockEnabled">
          <button
            class="w-full py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold active:scale-95 transition"
            @click="openLockSetup"
          >
            开启 4 位数字隐私锁
          </button>
        </div>

        <div v-else class="space-y-2.5">
          <!-- 自动锁定时间 -->
          <div class="space-y-1.5">
            <div class="text-[11px] text-[#8C7E72]">切后台自动锁定</div>
            <div class="grid grid-cols-4 gap-1.5">
              <button
                v-for="opt in [
                  { val: 0, label: '立即' },
                  { val: 1, label: '1分钟' },
                  { val: 5, label: '5分钟' },
                  { val: -1, label: '仅重启' }
                ]"
                :key="opt.val"
                class="py-1.5 rounded-xl text-[11px] font-semibold transition"
                :class="
                  autoLockMinutes === opt.val
                    ? 'bg-[#D97757] text-white'
                    : 'bg-[#FAF5EE] border border-[#EDE3D6] text-[#6B5D52]'
                "
                @click="
                  setAutoLockMinutes(opt.val);
                  showToast(`已设为：${opt.label}锁定`)
                "
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <!-- 指纹/面容解锁（仅原生 + 硬件支持时显示） -->
          <div
            v-if="biometricSupported"
            class="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-[#FAF5EE] border border-[#EDE3D6]"
          >
            <div class="flex items-center gap-2">
              <Fingerprint :size="16" :class="biometricEnabled ? 'text-[#529471]' : 'text-[#8C7E72]'" />
              <div>
                <div class="text-xs font-semibold text-[#3D352E]">指纹 / 面容解锁</div>
                <div class="text-[10px] text-[#9A8B7E]">生物识别失败时自动回退 PIN 密码</div>
              </div>
            </div>
            <button
              class="px-3 py-1 rounded-full text-[11px] font-semibold active:scale-95 transition"
              :class="biometricEnabled ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#D97757] text-white'"
              @click="toggleBiometric"
            >
              {{ biometricEnabled ? '已开启' : '开启' }}
            </button>
          </div>

          <div class="grid grid-cols-3 gap-2 pt-0.5">
            <button
              class="py-2 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs font-semibold text-[#5B4F45] inline-flex items-center justify-center gap-1 active:scale-95"
              @click="openLockChange"
            >
              <KeyRound :size="13" />
              改密码
            </button>
            <button
              class="py-2 rounded-xl bg-[#FCEEE8] text-xs font-semibold text-[#D97757] inline-flex items-center justify-center gap-1 active:scale-95"
              @click="lockNow"
            >
              <Lock :size="13" />
              立即锁定
            </button>
            <button
              class="py-2 rounded-xl bg-[#FDECEC] text-xs font-semibold text-[#D95D5D] active:scale-95"
              @click="openLockDisable"
            >
              关闭锁
            </button>
          </div>
        </div>
      </div>

      <!-- 每日记账提醒（仅原生 App 显示） -->
      <div v-else-if="activePage === 'reminder'" class="journal-card rounded-[22px] p-4 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <BellRing :size="15" class="text-[#C7923E]" />
            <h2 class="text-sm font-bold text-[#3D352E]">每日记账提醒</h2>
          </div>
          <button
            class="px-3 py-1 rounded-full text-[11px] font-semibold active:scale-95 transition"
            :class="reminderEnabled ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#D97757] text-white'"
            @click="onToggleReminder"
          >
            {{ reminderEnabled ? '已开启' : '开启' }}
          </button>
        </div>
        <p class="text-xs text-[#8C7E72] leading-relaxed">
          通过系统本地通知，每天固定时间提醒你花 3 秒记一笔，点击通知直达记账页。
        </p>
        <div v-if="reminderEnabled" class="space-y-2">
          <div class="text-[11px] text-[#8C7E72]">提醒时间</div>
          <!-- 手账风步进选择器（替代原生 select） -->
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="w-9 h-9 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-base font-semibold text-[#5B4F45] flex items-center justify-center active:scale-95 transition"
              aria-label="提前一小时"
              @click="adjustReminderHour(-1)"
            >
              −
            </button>
            <div class="px-4 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-lg font-bold text-[#3D352E] num-font">
              {{ reminderTimeLabel }}
            </div>
            <button
              type="button"
              class="w-9 h-9 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-base font-semibold text-[#5B4F45] flex items-center justify-center active:scale-95 transition"
              aria-label="延后一小时"
              @click="adjustReminderHour(1)"
            >
              ＋
            </button>
            <div class="flex items-center gap-1 ml-1">
              <button
                type="button"
                class="w-9 h-9 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs font-semibold text-[#6B5D52] active:scale-95 transition"
                aria-label="提前五分钟"
                @click="adjustReminderMinute(-5)"
              >
                −5
              </button>
              <button
                type="button"
                class="w-9 h-9 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs font-semibold text-[#6B5D52] active:scale-95 transition"
                aria-label="延后五分钟"
                @click="adjustReminderMinute(5)"
              >
                +5
              </button>
            </div>
          </div>
          <!-- 常用时间快捷胶囊 -->
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] text-[#A09183] shrink-0">快捷</span>
            <button
              v-for="p in reminderPresets"
              :key="`${p.h}:${p.m}`"
              type="button"
              class="px-2.5 py-1 rounded-full text-[11px] font-medium num-font transition active:scale-95"
              :class="
                reminderHour === p.h && reminderMinute === p.m
                  ? 'bg-[#D97757] text-white'
                  : 'bg-[#F5EFE6] text-[#6B5D52] hover:bg-[#ECE2D5]'
              "
              @click="applyReminderTime(p.h, p.m)"
            >
              {{ pad(p.h) }}:{{ pad(p.m) }}
            </button>
          </div>
        </div>
      </div>

      <!-- 防丢失备份与导出（含外部账单快速入口） -->
      <div v-else-if="activePage === 'backup'" class="space-y-3">
        <div class="journal-card rounded-[22px] p-4 space-y-2.5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-[#3D352E]">外部账单本地导入</h2>
            <span class="px-2 py-0.5 rounded-full bg-[#FCEEE8] text-[#D97757] text-[10px] font-semibold">
              零上传 · 自动去重
            </span>
          </div>
          <p class="text-xs text-[#8C7E72] leading-relaxed">
            支持直接导入 <b>微信支付（CSV/XLSX）</b>、<b>支付宝（CSV，自动兼容 GBK 编码）</b> 及 <b>通用/暖账 CSV</b> 账单，导入前可预览、微调分类并自动跳过重复账单。
          </p>

          <button
            class="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#FCEEE8]/75 border border-[#EBC9B8] active:bg-[#F7DFD3] transition"
            @click="triggerBillImport"
          >
            <div class="flex items-center gap-2.5">
              <FileUp :size="18" class="text-[#D97757]" />
              <div class="text-left">
                <div class="text-xs font-bold text-[#3D352E]">导入微信 / 支付宝 / CSV 账单</div>
                <div class="text-[11px] text-[#8C7E72]">支持 .csv / .xlsx / .xls 文件，100% 手机本地解析</div>
              </div>
            </div>
          </button>
        </div>

        <div class="journal-card rounded-[22px] p-4 space-y-2.5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-[#3D352E]">防丢失备份与导出</h2>
            <span class="text-[11px] text-[#9A8B7E] num-font">{{ lastBackupLabel }}</span>
          </div>
          <p class="text-xs text-[#8C7E72] leading-relaxed">
            所有记账数据均保存在{{ nativeEnv ? '本地 SQLite 数据库' : '当前设备的浏览器 IndexedDB' }}中，不上传任何服务器。支持跨设备合并导入或全量恢复。
          </p>

          <div class="space-y-2 pt-1">
            <button
              class="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#FAF5EE] active:bg-[#F1E8DC] transition"
              @click="handleExportJson"
            >
              <div class="flex items-center gap-2.5">
                <Download :size="17" class="text-[#D97757]" />
                <div class="text-left">
                  <div class="text-xs font-semibold text-[#3D352E]">导出完整 JSON 备份</div>
                  <div class="text-[11px] text-[#9A8B7E]">包含账单、自定义分类、预算、模板与周期规则</div>
                </div>
              </div>
            </button>

            <button
              class="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#FAF5EE] active:bg-[#F1E8DC] transition"
              @click="triggerImport('merge')"
            >
              <div class="flex items-center gap-2.5">
                <Upload :size="17" class="text-[#5B84B1]" />
                <div class="text-left">
                  <div class="text-xs font-semibold text-[#3D352E]">合并导入 JSON 备份（推荐）</div>
                  <div class="text-[11px] text-[#9A8B7E]">保留现有账单，自动去重补入新数据，适合多设备合并</div>
                </div>
              </div>
            </button>

            <button
              class="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#FAF5EE] active:bg-[#F1E8DC] transition"
              @click="triggerImport('overwrite')"
            >
              <div class="flex items-center gap-2.5">
                <Upload :size="17" class="text-[#C7923E]" />
                <div class="text-left">
                  <div class="text-xs font-semibold text-[#3D352E]">全量覆盖恢复 JSON 备份</div>
                  <div class="text-[11px] text-[#9A8B7E]">清空本机当前数据并完整还原为备份快照</div>
                </div>
              </div>
            </button>

            <button
              class="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#FAF5EE] active:bg-[#F1E8DC] transition"
              @click="handleExportCsv"
            >
              <div class="flex items-center gap-2.5">
                <FileSpreadsheet :size="17" class="text-[#529471]" />
                <div class="text-left">
                  <div class="text-xs font-semibold text-[#3D352E]">导出 CSV 账单明细</div>
                  <div class="text-[11px] text-[#9A8B7E]">UTF-8 编码，Excel / WPS 直接打开不乱码</div>
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>

      <!-- 加密云同步（GitHub 私有库 / WebDAV 备选） -->
      <SettingsCloudSyncTab
        v-else-if="activePage === 'webdav'"
        @backup-done="onCloudBackupDone"
        @config-changed="refreshCloudSummary"
      />

      <!-- 多账户与资产（可选开关，默认关闭保持极简单账本） -->
      <div v-else-if="activePage === 'accounts'" class="journal-card rounded-[22px] p-4 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <Wallet :size="15" class="text-[#D97757]" />
            <h2 class="text-sm font-bold text-[#3D352E]">多账户与资产</h2>
          </div>
          <button
            class="px-3 py-1 rounded-full text-[11px] font-semibold active:scale-95 transition"
            :class="accountsEnabled ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#D97757] text-white'"
            @click="toggleAccountsEnabled"
          >
            {{ accountsEnabled ? '已开启' : '开启' }}
          </button>
        </div>
        <p class="text-xs text-[#8C7E72] leading-relaxed">
          启用后记账页可选择付款账户，首页展示各账户余额与总资产；关闭时完全保持单账本极简界面。
        </p>

        <template v-if="accountsEnabled">
          <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-[#FAF5EE] text-xs">
            <span class="text-[#8C7E72]">当前总资产</span>
            <span class="font-bold num-font" :class="totalAssets >= 0 ? 'text-[#3D352E]' : 'text-[#D95D5D]'">
              ¥{{ formatMoney(Math.abs(totalAssets)) }}
            </span>
          </div>

          <div class="space-y-1.5">
            <div v-for="acc in accounts" :key="acc.id" class="px-3 py-2 rounded-xl bg-[#FAF5EE]">
              <div v-if="editingAccountId !== acc.id" class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-[#3D352E] truncate">{{ acc.name }}</div>
                  <div class="text-[11px] num-font text-[#8C7E72]">
                    ¥{{ formatMoney(accountBalances.get(acc.id) || 0) }}
                  </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button
                    class="w-7 h-7 rounded-lg bg-[#FFFDF9] text-[#7A6C60] flex items-center justify-center"
                    title="编辑账户"
                    @click="openAccountEdit(acc)"
                  >
                    <Pencil :size="13" />
                  </button>
                  <button
                    class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
                    title="删除账户"
                    @click="removeAccount(acc)"
                  >
                    <Trash2 :size="13" />
                  </button>
                </div>
              </div>

              <!-- 编辑表单：名称 + 初始余额 -->
              <div v-else class="space-y-2">
                <div class="grid grid-cols-2 gap-2">
                  <input
                    v-model="accountForm.name"
                    maxlength="12"
                    placeholder="账户名称"
                    class="px-2.5 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
                  />
                  <input
                    v-model="accountForm.initialBalance"
                    type="number"
                    inputmode="decimal"
                    placeholder="初始余额"
                    class="px-2.5 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757] num-font"
                  />
                </div>
                <div class="flex justify-end gap-1.5">
                  <button
                    class="px-3 py-1 rounded-lg bg-[#EAE0D3] text-[11px] text-[#6B5D52]"
                    @click="editingAccountId = ''"
                  >
                    取消
                  </button>
                  <button
                    class="px-3 py-1 rounded-lg bg-[#D97757] text-white text-[11px] font-semibold"
                    @click="submitAccountEdit"
                  >
                    保存
                  </button>
                </div>
              </div>
            </div>
          </div>
        </template>
      </div>

      <!-- 应用自动更新 -->
      <SettingsUpdaterTab
        v-else-if="activePage === 'updater'"
        @request-reset-builtin="confirmResetBuiltInBundle"
      />

      <div v-else-if="activePage === 'cleanup'" class="journal-card rounded-[22px] p-4 space-y-2.5">
        <h2 class="text-sm font-bold text-[#3D352E]">体验与清理</h2>
        <div class="grid grid-cols-2 gap-2">
          <button
            class="py-2.5 rounded-2xl bg-[#FCEEE8] text-[#D97757] text-xs font-semibold active:scale-95 transition"
            @click="seedDemoData"
          >
            载入示例数据
          </button>
          <button
            class="py-2.5 rounded-2xl bg-[#FDECEC] text-[#D95D5D] text-xs font-semibold active:scale-95 transition"
            @click="handleClearAll"
          >
            清空所有账单
          </button>
        </div>
      </div>
    </template>

    <!-- 隐藏文件选择器始终挂载：均不限制 accept，防止 Android DocumentsUI 按 MIME 过滤导致 .json / .csv 置灰不可选 -->
    <input
      ref="billFileInputEl"
      type="file"
      class="hidden"
      @change="onBillFileSelected"
    />
    <!-- 不限制 accept：Android 文件选择器按 MIME 过滤时，系统分享/下载保存的 .json 常被标成 text/plain 或 octet-stream 导致置灰不可选；导入时会校验 app 标识 -->
    <input
      ref="fileInputEl"
      type="file"
      class="hidden"
      @change="onFileSelected"
    />

    <!-- 微信 / 支付宝 / 通用账单导入预览弹窗 -->
    <BillImportModal
      :open="billImportOpen"
      :result="billImportResult"
      @close="billImportOpen = false"
    />

    <!-- 隐私锁设置 / 修改 / 关闭弹窗 -->
    <PrivacyLockModal
      :open="lockModalOpen"
      :mode="lockModalMode"
      @close="lockModalOpen = false"
    />

    <!-- 手账风确认弹窗（替代原生 window.confirm，支持返回键取消） -->
    <Teleport to="body">
      <div
        v-if="confirmOpen"
        class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="closeConfirm"
      >
        <div class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden safe-bottom">
          <div class="px-5 pt-5 pb-3 space-y-2">
            <h3 class="text-sm font-bold text-[#3D352E] break-words">{{ confirmTitle }}</h3>
            <p class="text-xs text-[#8C7E72] leading-relaxed break-words [overflow-wrap:anywhere] max-h-[50dvh] overflow-y-auto">{{ confirmMessage }}</p>
          </div>
          <div class="flex gap-2 px-5 pb-5">
            <button
              class="flex-1 py-2.5 rounded-2xl bg-[#F3ECE2] text-xs font-semibold text-[#6B5D52] active:scale-95 transition"
              @click="closeConfirm"
            >
              取消
            </button>
            <button
              class="flex-1 py-2.5 rounded-2xl text-xs font-semibold text-white active:scale-95 transition"
              :class="confirmDanger ? 'bg-[#D95D5D]' : 'bg-[#D97757]'"
              @click="onConfirmOk"
            >
              确定
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
