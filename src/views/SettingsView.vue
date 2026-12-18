<script setup>
import { ref, computed, watch, inject, nextTick, onMounted, onActivated, onDeactivated, onBeforeUnmount } from 'vue'
import {
  Plus,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Trash2,
  Pencil,
  Download,
  Upload,
  FileSpreadsheet,
  Sparkles,
  Bell,
  Zap,
  Tag,
  Database,
  ChevronDown,
  CalendarDays,
  X,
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
import CategoryIcon from '../components/CategoryIcon.vue'
import CategoryPickerModal from '../components/CategoryPickerModal.vue'
import BillImportModal from '../components/BillImportModal.vue'
import PrivacyLockModal from '../components/PrivacyLockModal.vue'
import { ICON_OPTIONS, COLOR_PRESETS } from '../constants/icons'
import { useLedger, showToast } from '../composables/useLedger'
import { usePrivacyLock, armAutoLockBypass } from '../composables/usePrivacyLock'
import { useBackClose } from '../composables/useBackClose'
import { exportJsonBackup, importJsonBackup, exportCsvBills, getLastBackupAt, markBackupDone, readFileAsText } from '../utils/backup'
import { parseBillFile } from '../utils/billImporter'
import { formatMoney } from '../utils/format'
import { isBiometricAvailable } from '../platform/biometric'
import { isNativeApp } from '../platform/native'
import { useTheme } from '../composables/useTheme'
import {
  getWebdavConfig,
  saveWebdavConfig,
  testWebdavConnection,
  uploadEncryptedBackup,
  downloadEncryptedBackup
} from '../platform/webdav'
import {
  getGithubSyncConfig,
  saveGithubSyncConfig,
  testGithubConnection,
  uploadEncryptedToGithub,
  downloadEncryptedFromGithub
} from '../platform/githubSync'
import { useAppUpdater } from '../composables/useAppUpdater'
import { getUpdaterConfig, DEFAULT_MANIFEST_URL, MIRROR_PRESETS } from '../platform/updater'
import {
  ensureNotificationPermission,
  getDailyReminderConfig,
  setDailyReminderConfig
} from '../platform/notifications'

const {
  transactions,
  categories,
  expenseCategories,
  incomeCategories,
  categoryMap,
  templates,
  recurringRules,
  reloadAll,
  saveCategory,
  reorderCategories,
  deleteCategory,
  saveTemplate,
  deleteTemplate,
  saveRecurringRule,
  deleteRecurringRule,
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

// ===== 应用自动更新 =====
const {
  checking: updateChecking,
  updateInfo,
  currentVersionInfo,
  versionLabel,
  checkForUpdate,
  resetBuiltInBundle,
  setAutoCheck,
  updateManifestSource
} = useAppUpdater()

const updaterCfg = ref(getUpdaterConfig())
const updaterSrcOpen = ref(false)

const isOtaActive = computed(
  () =>
    currentVersionInfo.activeWebVersion &&
    currentVersionInfo.activeWebVersion !== 'builtin'
)

function handleCheckUpdate() {
  checkForUpdate({ manual: true })
}

function toggleAutoCheck() {
  updaterCfg.value.autoCheck = !updaterCfg.value.autoCheck
  setAutoCheck(updaterCfg.value.autoCheck)
  showToast(updaterCfg.value.autoCheck ? '已开启启动自动检查更新' : '已关闭启动自动检查更新')
}

function applyUpdaterSource() {
  updateManifestSource({
    manifestUrl: updaterCfg.value.manifestUrl,
    mirrorPrefix: updaterCfg.value.mirrorPrefix
  })
  showToast('更新源已保存')
}

function resetUpdaterSource() {
  updaterCfg.value.manifestUrl = DEFAULT_MANIFEST_URL
  updaterCfg.value.mirrorPrefix = ''
  updateManifestSource({ manifestUrl: DEFAULT_MANIFEST_URL, mirrorPrefix: '' })
  showToast('已恢复默认更新源')
}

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

// ===== 加密云同步（GitHub 私有仓库 + WebDAV 备选） =====
const cloudTab = ref('github') // 'github' | 'webdav'
const ghCfg = ref(getGithubSyncConfig())
const ghToken = ref(ghCfg.value.token || '')
const ghRememberToken = ref(ghCfg.value.saveToken)
const ghPassphrase = ref(ghCfg.value.passphrase || '')
const ghRememberPass = ref(ghCfg.value.savePassphrase)
const ghBusy = ref('') // '' | 'test' | 'upload' | 'download'

function persistGhCfg() {
  saveGithubSyncConfig({
    ...ghCfg.value,
    saveToken: ghRememberToken.value,
    token: ghRememberToken.value ? ghToken.value : '',
    savePassphrase: ghRememberPass.value,
    passphrase: ghRememberPass.value ? ghPassphrase.value : ''
  })
}

function getGhRuntimeCfg() {
  return {
    ...ghCfg.value,
    token: ghToken.value
  }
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
    lastBackupLabel.value = formatBackupTime(getLastBackupAt())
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
    const file = new File([text], 'github-backup.json', { type: 'application/json' })
    const res = await importJsonBackup(file, 'merge')
    await reloadAll()
    showToast(`GitHub 拉取成功：新增 ${res.added} 条，跳过重复 ${res.skipped} 条`)
  } catch (err) {
    showToast(err.message || '拉取失败')
  } finally {
    ghBusy.value = ''
  }
}

const ghConfigured = computed(() => Boolean(ghCfg.value.repo.trim() && ghToken.value.trim()))
const davConfigured = computed(() => Boolean(davCfg.value.url.trim() && davCfg.value.username.trim()))

// ===== WebDAV 端到端加密云备份（支持坚果云） =====
const davCfg = ref(getWebdavConfig())
const davPassphrase = ref(davCfg.value.passphrase || '')
const davRememberPass = ref(davCfg.value.savePassphrase)
const davBusy = ref('') // '' | 'test' | 'upload' | 'download'

function persistDavCfg() {
  saveWebdavConfig({
    ...davCfg.value,
    savePassphrase: davRememberPass.value,
    passphrase: davRememberPass.value ? davPassphrase.value : ''
  })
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
    lastBackupLabel.value = formatBackupTime(getLastBackupAt())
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
    // 复用现有 JSON 合并去重逻辑
    const file = new File([text], 'webdav-backup.json', { type: 'application/json' })
    const res = await importJsonBackup(file, 'merge')
    await reloadAll()
    showToast(`云端拉取成功：新增 ${res.added} 条，跳过重复 ${res.skipped} 条`)
  } catch (err) {
    showToast(err.message || '拉取失败')
  } finally {
    davBusy.value = ''
  }
}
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
  catSortMode.value = false
  clearDragState()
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
  catSortMode.value = false
  clearDragState()
})

// 原生 App：系统返回键在二级页优先返回「我的」菜单，且切走 Tab 后不拦截
useBackClose(
  computed(() => isSettingsActive.value && activePage.value !== 'menu'),
  goMenu
)

// 分类管理状态
const catTab = ref('expense')
const catSortMode = ref(false)
watch(catTab, () => {
  catSortMode.value = false
  clearDragState()
})

async function moveCategoryStep(idx, delta) {
  const nextIdx = idx + delta
  const ordered = [...visibleCategories.value]
  if (nextIdx < 0 || nextIdx >= ordered.length) return
  const [moved] = ordered.splice(idx, 1)
  ordered.splice(nextIdx, 0, moved)
  await reorderCategories(ordered.map((c) => c.id))
}
const showCatForm = ref(false)
const catForm = ref({
  id: '',
  name: '',
  type: 'expense',
  icon: 'utensils',
  color: '#D97757',
  bg: '#FCEEE8'
})

const visibleCategories = computed(() =>
  catTab.value === 'expense' ? expenseCategories.value : incomeCategories.value
)

function openNewCat() {
  catForm.value = {
    id: '',
    name: '',
    type: catTab.value,
    icon: 'utensils',
    color: COLOR_PRESETS[0].color,
    bg: COLOR_PRESETS[0].bg
  }
  showCatForm.value = true
}

function openEditCat(cat) {
  catForm.value = { ...cat }
  showCatForm.value = true
}

async function submitCat() {
  if (!catForm.value.name.trim()) {
    showToast('请输入分类名称')
    return
  }
  await saveCategory(catForm.value)
  showCatForm.value = false
  showToast('分类已保存')
}

async function removeCat(id) {
  try {
    await deleteCategory(id)
    showToast('分类已删除')
  } catch (err) {
    showToast(err.message || '删除失败')
  }
}

// ===== 分类列表拖拽排序（Pointer Events，支持跨屏边缘自动滚动）=====
const catListRef = ref(null)
const dragState = ref(null) // { pointerId, startIndex, targetIndex, startY, lastClientY, startScrollTop, offsetY, itemHeight, scrollEl }
let autoScrollRaf = 0

function stopAutoScroll() {
  if (autoScrollRaf) {
    cancelAnimationFrame(autoScrollRaf)
    autoScrollRaf = 0
  }
}

function updateDragPosition(clientY) {
  const st = dragState.value
  if (!st) return
  st.lastClientY = clientY
  const total = visibleCategories.value.length
  const scrollDelta = st.scrollEl ? st.scrollEl.scrollTop - st.startScrollTop : 0
  const minOffset = -st.startIndex * st.itemHeight
  const maxOffset = (total - 1 - st.startIndex) * st.itemHeight
  const offset = Math.min(maxOffset, Math.max(minOffset, clientY - st.startY + scrollDelta))
  st.offsetY = offset
  st.targetIndex = Math.min(
    total - 1,
    Math.max(0, st.startIndex + Math.round(offset / st.itemHeight))
  )
}

function tickAutoScroll() {
  const st = dragState.value
  if (!st || !st.scrollEl) {
    stopAutoScroll()
    return
  }
  const rect = st.scrollEl.getBoundingClientRect()
  const edge = 64
  let speed = 0
  if (st.lastClientY < rect.top + edge) {
    speed = -Math.ceil(((rect.top + edge - st.lastClientY) / edge) * 10)
  } else if (st.lastClientY > rect.bottom - edge) {
    speed = Math.ceil(((st.lastClientY - (rect.bottom - edge)) / edge) * 10)
  }
  if (speed !== 0) {
    const prevTop = st.scrollEl.scrollTop
    st.scrollEl.scrollTop += speed
    if (st.scrollEl.scrollTop !== prevTop) {
      updateDragPosition(st.lastClientY)
    }
  }
  autoScrollRaf = requestAnimationFrame(tickAutoScroll)
}

function onDragHandleDown(e, idx) {
  const rows = catListRef.value?.children
  if (!rows || !rows.length || !visibleCategories.value[idx]) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  const itemHeight = rows[0].getBoundingClientRect().height
  if (!itemHeight) return

  const scrollEl = catListRef.value?.closest('main') || null
  dragState.value = {
    pointerId: e.pointerId,
    startIndex: idx,
    targetIndex: idx,
    startY: e.clientY,
    lastClientY: e.clientY,
    startScrollTop: scrollEl ? scrollEl.scrollTop : 0,
    offsetY: 0,
    itemHeight,
    scrollEl
  }
  e.currentTarget.setPointerCapture?.(e.pointerId)
  e.preventDefault()
  stopAutoScroll()
  if (scrollEl) autoScrollRaf = requestAnimationFrame(tickAutoScroll)
}

function onDragHandleMove(e) {
  const st = dragState.value
  if (!st || e.pointerId !== st.pointerId) return
  updateDragPosition(e.clientY)
}

async function onDragHandleUp(e) {
  const st = dragState.value
  if (!st || e.pointerId !== st.pointerId) return
  stopAutoScroll()
  const { startIndex, targetIndex } = st
  dragState.value = null
  if (targetIndex === startIndex) return

  const ordered = [...visibleCategories.value]
  const [moved] = ordered.splice(startIndex, 1)
  ordered.splice(targetIndex, 0, moved)
  await reorderCategories(ordered.map((c) => c.id))
}

function onDragHandleCancel(e) {
  const st = dragState.value
  if (!st || e.pointerId !== st.pointerId) return
  stopAutoScroll()
  dragState.value = null
}

function clearDragState() {
  stopAutoScroll()
  dragState.value = null
}

onBeforeUnmount(() => {
  clearDragState()
  if (reminderApplyTimer) clearTimeout(reminderApplyTimer)
})

// 拖动项跟随指针，其余项按目标位置让位
function dragItemStyle(idx) {
  const st = dragState.value
  if (!st) return null
  if (idx === st.startIndex) {
    return { transform: `translateY(${st.offsetY}px)`, transition: 'none' }
  }
  let shift = 0
  if (st.targetIndex > st.startIndex && idx > st.startIndex && idx <= st.targetIndex) {
    shift = -st.itemHeight
  } else if (st.targetIndex < st.startIndex && idx >= st.targetIndex && idx < st.startIndex) {
    shift = st.itemHeight
  }
  return shift ? { transform: `translateY(${shift}px)` } : null
}

// 分类选择弹窗（供周期账单与快捷模板共用，替代原生 select）
const catPickerOpen = ref(false)
const catPickerTarget = ref('rule') // 'rule' | 'tpl'
const dayGridOpen = ref(false)

// 原生 App 内：系统返回键优先关闭「每月几日」弹层
useBackClose(dayGridOpen, () => {
  dayGridOpen.value = false
})

const catPickerList = computed(() => {
  const t = catPickerTarget.value === 'rule' ? ruleForm.value.type : tplForm.value.type
  return t === 'expense' ? expenseCategories.value : incomeCategories.value
})

const catPickerValue = computed(() =>
  catPickerTarget.value === 'rule' ? ruleForm.value.categoryId : tplForm.value.categoryId
)

function openCatPicker(target) {
  catPickerTarget.value = target
  catPickerOpen.value = true
}

function onCatPicked(id) {
  if (catPickerTarget.value === 'rule') {
    ruleForm.value.categoryId = id
  } else {
    tplForm.value.categoryId = id
  }
}

function setRuleType(nextType) {
  ruleForm.value.type = nextType
  ruleForm.value.categoryId =
    (nextType === 'expense' ? expenseCategories.value[0]?.id : incomeCategories.value[0]?.id) || ''
}

function setTplType(nextType) {
  tplForm.value.type = nextType
  tplForm.value.categoryId =
    (nextType === 'expense' ? expenseCategories.value[0]?.id : incomeCategories.value[0]?.id) || ''
}

// 快捷模板表单
const showTplForm = ref(false)
const tplForm = ref({
  name: '',
  type: 'expense',
  amount: '',
  categoryId: 'exp_food',
  note: ''
})

function openNewTpl() {
  tplForm.value = {
    name: '',
    type: 'expense',
    amount: '',
    categoryId: expenseCategories.value[0]?.id || '',
    note: ''
  }
  showTplForm.value = true
}

async function submitTpl() {
  if (!tplForm.value.name.trim() || Number(tplForm.value.amount) <= 0) {
    showToast('请填写模板名称与大于 0 的金额')
    return
  }
  await saveTemplate(tplForm.value)
  showTplForm.value = false
  showToast('快捷模板已添加')
}

// 周期账单表单
const showRuleForm = ref(false)
const ruleForm = ref({
  name: '',
  type: 'expense',
  amount: '',
  categoryId: 'exp_home',
  dayOfMonth: 1,
  note: ''
})

function openNewRule() {
  ruleForm.value = {
    name: '',
    type: 'expense',
    amount: '',
    categoryId: expenseCategories.value[0]?.id || '',
    dayOfMonth: 1,
    note: ''
  }
  showRuleForm.value = true
}

async function submitRule() {
  if (!ruleForm.value.name.trim() || Number(ruleForm.value.amount) <= 0) {
    showToast('请填写周期账单名称与金额')
    return
  }
  await saveRecurringRule(ruleForm.value)
  showRuleForm.value = false
  showToast('周期提醒规则已添加')
}

async function toggleRule(rule) {
  await saveRecurringRule({ ...rule, enabled: !rule.enabled })
  showToast(rule.enabled ? '已暂停提醒' : '已开启提醒')
}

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
        // 提前转为内存 File，避免等待确认期间 Android content:// 授权句柄失效
        const cachedFile = new File([text], file.name || 'warm-ledger-backup.json', {
          type: 'application/json'
        })
        openConfirm(
          {
            title: '检测到暖账 JSON 备份',
            message: `「${file.name}」是暖账导出备份，是否按「合并导入」恢复（保留现有账单并自动去重）？`,
            danger: false
          },
          async () => {
            try {
              await runJsonImport(cachedFile, 'merge')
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
      <div v-if="activePage === 'categories'" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="inline-flex p-1 rounded-full journal-segment">
          <button
            class="px-3.5 py-1 rounded-full text-xs font-semibold"
            :class="catTab === 'expense' ? 'bg-[#FFFDF9] text-[#D95D5D]' : 'text-[#8C7E72]'"
            @click="catTab = 'expense'"
          >
            支出分类
          </button>
          <button
            class="px-3.5 py-1 rounded-full text-xs font-semibold"
            :class="catTab === 'income' ? 'bg-[#FFFDF9] text-[#529471]' : 'text-[#8C7E72]'"
            @click="catTab = 'income'"
          >
            收入分类
          </button>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <button
            v-if="visibleCategories.length > 1"
            type="button"
            class="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95 transition whitespace-nowrap"
            :class="
              catSortMode
                ? 'bg-[#3D352E] text-[#FFFDF9]'
                : 'bg-[#FFFDF9] border border-[#E6DACB] text-[#6B5D52]'
            "
            @click="catSortMode = !catSortMode; clearDragState()"
          >
            <ArrowUpDown :size="13" />
            {{ catSortMode ? '完成' : '排序' }}
          </button>
          <button
            v-if="!catSortMode"
            type="button"
            class="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#D97757] text-white text-xs font-semibold active:scale-95 whitespace-nowrap"
            @click="openNewCat"
          >
            <Plus :size="14" />
            新增分类
          </button>
        </div>
      </div>

      <!-- 新增/编辑分类表单 -->
      <div v-if="showCatForm" class="journal-card rounded-[22px] p-4 space-y-3 border-[#E6C5B4]">
        <div class="text-xs font-bold text-[#3D352E]">
          {{ catForm.id ? '编辑分类' : '新建分类' }}
        </div>
        <input
          v-model="catForm.name"
          type="text"
          maxlength="8"
          placeholder="输入分类名称（如：宠物、咖啡）"
          class="w-full px-3 py-2 rounded-xl bg-[#FAF5EE] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
        />

        <div>
          <div class="text-[11px] text-[#8C7E72] mb-1.5">选择徽章配色</div>
          <div class="flex items-center gap-2 flex-wrap">
            <button
              v-for="preset in COLOR_PRESETS"
              :key="preset.color"
              class="w-7 h-7 rounded-full border-2 transition"
              :style="{ backgroundColor: preset.bg, borderColor: catForm.color === preset.color ? preset.color : 'transparent' }"
              @click="catForm.color = preset.color; catForm.bg = preset.bg"
            >
              <span
                class="block w-3 h-3 rounded-full mx-auto"
                :style="{ backgroundColor: preset.color }"
              />
            </button>
          </div>
        </div>

        <div>
          <div class="text-[11px] text-[#8C7E72] mb-1.5">选择图标</div>
          <div class="grid grid-cols-6 gap-1.5">
            <button
              v-for="ic in ICON_OPTIONS"
              :key="ic"
              class="p-0.5 rounded-xl flex items-center justify-center transition"
              :class="catForm.icon === ic ? 'ring-2 ring-[#D97757] bg-[#FAF5EE]' : ''"
              @click="catForm.icon = ic"
            >
              <CategoryIcon :icon="ic" :color="catForm.color" :bg="catForm.bg" size="md" />
            </button>
          </div>
        </div>

        <div class="flex justify-end gap-2 pt-1">
          <button
            class="px-3 py-1.5 rounded-xl bg-[#F3ECE2] text-[#7A6C60] text-xs"
            @click="showCatForm = false"
          >
            取消
          </button>
          <button
            class="px-4 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold"
            @click="submitCat"
          >
            保存分类
          </button>
        </div>
      </div>

      <!-- 分类列表（默认专注浏览与编辑，防右手误触拖拽；进入「排序」模式后支持 ↑↓ 点按与左侧拖动） -->
      <div class="text-[11px] text-[#9A8B7E] px-1">
        {{
          catSortMode
            ? '点击右侧 ↑ ↓ 按钮或按住左侧手柄拖动排序，完成后点右上角「完成」。'
            : '上下滑动浏览全部分类；需要调整显示顺序时请点右上角「排序」。'
        }}
      </div>
      <div
        ref="catListRef"
        class="journal-card rounded-[22px] divide-y divide-[#F4ECE1] overflow-hidden"
      >
        <div
          v-for="(cat, idx) in visibleCategories"
          :key="cat.id"
          class="flex items-center justify-between px-3.5 h-14 select-none transition-transform duration-150"
          :class="
            dragState && dragState.startIndex === idx
              ? 'relative z-20 bg-[#FFFDF9] rounded-2xl shadow-[0_12px_26px_-14px_rgba(90,60,40,0.45)]'
              : ''
          "
          :style="dragItemStyle(idx)"
        >
          <div class="flex items-center gap-3 min-w-0">
            <button
              v-if="catSortMode"
              type="button"
              class="w-7 h-9 -ml-1 flex items-center justify-center text-[#B9AB9D] touch-none cursor-grab active:cursor-grabbing shrink-0"
              title="按住拖动调整顺序"
              aria-label="按住拖动调整顺序"
              @pointerdown="onDragHandleDown($event, idx)"
              @pointermove="onDragHandleMove"
              @pointerup="onDragHandleUp"
              @pointercancel="onDragHandleCancel"
            >
              <GripVertical :size="17" />
            </button>
            <CategoryIcon :icon="cat.icon" :color="cat.color" :bg="cat.bg" size="lg" />
            <span class="text-[13px] font-semibold text-[#3D352E] truncate">{{ cat.name }}</span>
          </div>

          <div v-if="catSortMode" class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              :disabled="idx === 0"
              class="w-7 h-7 rounded-lg bg-[#FAF5EE] text-[#6B5D52] flex items-center justify-center active:scale-95 disabled:opacity-30"
              title="上移"
              aria-label="上移"
              @click="moveCategoryStep(idx, -1)"
            >
              <ArrowUp :size="14" />
            </button>
            <button
              type="button"
              :disabled="idx === visibleCategories.length - 1"
              class="w-7 h-7 rounded-lg bg-[#FAF5EE] text-[#6B5D52] flex items-center justify-center active:scale-95 disabled:opacity-30"
              title="下移"
              aria-label="下移"
              @click="moveCategoryStep(idx, 1)"
            >
              <ArrowDown :size="14" />
            </button>
          </div>

          <div v-else class="flex items-center gap-1 shrink-0">
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-[#FAF5EE] text-[#7A6C60] flex items-center justify-center"
              @click="openEditCat(cat)"
              title="编辑"
            >
              <Pencil :size="13" />
            </button>
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
              @click="removeCat(cat.id)"
              title="删除"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. 快捷模板与周期账单 -->
    <div v-else-if="activePage === 'automation'" class="space-y-4">
      <!-- 周期账单提醒 -->
      <div class="journal-card rounded-[22px] p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <Bell :size="15" class="text-[#C7923E]" />
            <h2 class="text-sm font-bold text-[#3D352E]">周期账单提醒</h2>
          </div>
          <button
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] text-[#D97757] text-xs font-semibold"
            @click="openNewRule"
          >
            <Plus :size="13" />
            添加规则
          </button>
        </div>
        <p class="text-[11px] text-[#9A8B7E]">
          到期后会在首页弹出“待入账提醒”卡片，由你手动点击确认后再正式入账。
        </p>

        <div v-if="showRuleForm" class="p-3.5 rounded-2xl bg-[#FAF5EE] border border-[#EFE5D8] space-y-2.5">
          <!-- 收支分段切换 -->
          <div class="flex items-center justify-between gap-2">
            <div class="inline-flex p-0.5 rounded-full bg-[#EFE7DC]">
              <button
                type="button"
                class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
                :class="
                  ruleForm.type === 'expense'
                    ? 'bg-[#FFFDF9] text-[#D95D5D] shadow-2xs'
                    : 'text-[#8C7E72]'
                "
                @click="setRuleType('expense')"
              >
                支出
              </button>
              <button
                type="button"
                class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
                :class="
                  ruleForm.type === 'income'
                    ? 'bg-[#FFFDF9] text-[#529471] shadow-2xs'
                    : 'text-[#8C7E72]'
                "
                @click="setRuleType('income')"
              >
                收入
              </button>
            </div>

            <!-- 每月几日手账选择按钮 -->
            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs font-medium text-[#5B4F45] active:scale-95 transition"
              @click="dayGridOpen = true"
            >
              <CalendarDays :size="13" class="text-[#D97757]" />
              <span class="num-font">每月 {{ ruleForm.dayOfMonth }} 日</span>
              <ChevronDown :size="12" class="text-[#9A8B7E]" />
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <input
              v-model="ruleForm.name"
              placeholder="名称（如：房租）"
              class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757]"
            />
            <input
              v-model="ruleForm.amount"
              type="number"
              inputmode="decimal"
              placeholder="金额（元）"
              class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757] num-font"
            />
          </div>

          <!-- 自定义分类选择按钮 -->
          <button
            type="button"
            class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] active:bg-[#F5EFE6] transition"
            @click="openCatPicker('rule')"
          >
            <div class="flex items-center gap-2">
              <CategoryIcon
                :icon="categoryMap.get(ruleForm.categoryId)?.icon"
                :color="categoryMap.get(ruleForm.categoryId)?.color"
                :bg="categoryMap.get(ruleForm.categoryId)?.bg"
                size="sm"
              />
              <span class="text-xs font-medium text-[#3D352E]">
                {{ categoryMap.get(ruleForm.categoryId)?.name || '选择分类' }}
              </span>
            </div>
            <ChevronDown :size="14" class="text-[#9A8B7E]" />
          </button>

          <div class="flex justify-end gap-2 pt-0.5">
            <button class="px-3 py-1.5 rounded-xl bg-[#EAE0D3] text-xs text-[#6B5D52]" @click="showRuleForm = false">
              取消
            </button>
            <button class="px-3.5 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold active:scale-95" @click="submitRule">
              保存规则
            </button>
          </div>
        </div>

        <div v-if="recurringRules.length" class="space-y-2">
          <div
            v-for="rule in recurringRules"
            :key="rule.id"
            class="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-[#FAF5EE]"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <CategoryIcon
                :icon="categoryMap.get(rule.categoryId)?.icon"
                :color="categoryMap.get(rule.categoryId)?.color"
                :bg="categoryMap.get(rule.categoryId)?.bg"
                size="sm"
              />
              <div class="min-w-0">
                <div class="text-xs font-semibold text-[#3D352E] truncate">{{ rule.name }}</div>
                <div class="text-[11px] text-[#8C7E72] num-font">
                  每月 {{ rule.dayOfMonth }} 日 · ¥{{ formatMoney(rule.amount) }}
                </div>
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              <button
                class="px-2 py-1 rounded-full text-[11px] font-medium"
                :class="rule.enabled ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#EAE0D3] text-[#8C7E72]'"
                @click="toggleRule(rule)"
              >
                {{ rule.enabled ? '开启中' : '已暂停' }}
              </button>
              <button
                class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
                @click="deleteRecurringRule(rule.id)"
              >
                <Trash2 :size="13" />
              </button>
            </div>
          </div>
        </div>
        <p v-else class="text-center text-xs text-[#9A8B7E] py-2">
          暂未添加周期账单（如房租、话费、会员订阅）
        </p>
      </div>

      <!-- 一键快捷模板 -->
      <div class="journal-card rounded-[22px] p-4 space-y-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <Sparkles :size="15" class="text-[#D97757]" />
            <h2 class="text-sm font-bold text-[#3D352E]">一键快捷模板</h2>
          </div>
          <button
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] text-[#D97757] text-xs font-semibold"
            @click="openNewTpl"
          >
            <Plus :size="13" />
            添加模板
          </button>
        </div>

        <div v-if="showTplForm" class="p-3.5 rounded-2xl bg-[#FAF5EE] border border-[#EFE5D8] space-y-2.5">
          <!-- 收支分段切换 -->
          <div class="inline-flex p-0.5 rounded-full bg-[#EFE7DC]">
            <button
              type="button"
              class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
              :class="
                tplForm.type === 'expense'
                  ? 'bg-[#FFFDF9] text-[#D95D5D] shadow-2xs'
                  : 'text-[#8C7E72]'
              "
              @click="setTplType('expense')"
            >
              支出
            </button>
            <button
              type="button"
              class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
              :class="
                tplForm.type === 'income'
                  ? 'bg-[#FFFDF9] text-[#529471] shadow-2xs'
                  : 'text-[#8C7E72]'
              "
              @click="setTplType('income')"
            >
              收入
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <input
              v-model="tplForm.name"
              placeholder="模板名（如：早安拿铁）"
              class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757]"
            />
            <input
              v-model="tplForm.amount"
              type="number"
              inputmode="decimal"
              placeholder="金额（元）"
              class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757] num-font"
            />
          </div>

          <!-- 自定义分类选择按钮 -->
          <button
            type="button"
            class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] active:bg-[#F5EFE6] transition"
            @click="openCatPicker('tpl')"
          >
            <div class="flex items-center gap-2">
              <CategoryIcon
                :icon="categoryMap.get(tplForm.categoryId)?.icon"
                :color="categoryMap.get(tplForm.categoryId)?.color"
                :bg="categoryMap.get(tplForm.categoryId)?.bg"
                size="sm"
              />
              <span class="text-xs font-medium text-[#3D352E]">
                {{ categoryMap.get(tplForm.categoryId)?.name || '选择分类' }}
              </span>
            </div>
            <ChevronDown :size="14" class="text-[#9A8B7E]" />
          </button>

          <div class="flex justify-end gap-2 pt-0.5">
            <button class="px-3 py-1.5 rounded-xl bg-[#EAE0D3] text-xs text-[#6B5D52]" @click="showTplForm = false">
              取消
            </button>
            <button class="px-3.5 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold active:scale-95" @click="submitTpl">
              保存模板
            </button>
          </div>
        </div>

        <div v-if="templates.length" class="space-y-2">
          <div
            v-for="tpl in templates"
            :key="tpl.id"
            class="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-[#FAF5EE]"
          >
            <div class="flex items-center gap-2.5">
              <CategoryIcon
                :icon="categoryMap.get(tpl.categoryId)?.icon"
                :color="categoryMap.get(tpl.categoryId)?.color"
                :bg="categoryMap.get(tpl.categoryId)?.bg"
                size="sm"
              />
              <div>
                <div class="text-xs font-semibold text-[#3D352E]">{{ tpl.name }}</div>
                <div class="text-[11px] text-[#8C7E72] num-font">¥{{ formatMoney(tpl.amount) }}</div>
              </div>
            </div>
            <button
              class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
              @click="deleteTemplate(tpl.id)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </div>
    </div>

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
      <div v-else-if="activePage === 'webdav'" class="space-y-3">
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
      <div v-else-if="activePage === 'updater'" class="journal-card rounded-[22px] p-4 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <RefreshCw :size="15" class="text-[#D97757]" :class="updateChecking ? 'animate-spin' : ''" />
            <h2 class="text-sm font-bold text-[#3D352E]">应用更新</h2>
          </div>
          <span
            class="px-2 py-0.5 rounded-full text-[10px] font-semibold"
            :class="isOtaActive ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#F3ECE2] text-[#8C7E72]'"
          >
            {{ isOtaActive ? '热更新运行中' : '内置版本' }}
          </span>
        </div>
        <p class="text-xs text-[#8C7E72] leading-relaxed">
          前端小改动推送后可通过轻量热更新秒级生效，原生能力或小组件变更会自动提示下载完整安装包。
        </p>

        <div class="rounded-xl bg-[#FAF5EE] px-3 py-2 space-y-1 text-[11px] num-font">
          <div class="flex items-center justify-between">
            <span class="text-[#8C7E72]">App 原生版本</span>
            <span class="text-[#3D352E] font-semibold">
              {{ currentVersionInfo.nativeVersionName ? `v${currentVersionInfo.nativeVersionName}` : '—' }}（构建 #{{ currentVersionInfo.nativeVersionCode || 0 }}）
            </span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-[#8C7E72]">前端资源版本</span>
            <span class="text-[#3D352E] font-semibold">
              {{ isOtaActive ? `${currentVersionInfo.activeWebVersion}（热更新）` : `v${currentVersionInfo.webVersion}（内置）` }}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="flex-1 py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold active:scale-95 transition disabled:opacity-50"
            :disabled="updateChecking"
            @click="handleCheckUpdate"
          >
            {{ updateChecking ? '正在检查更新…' : '检查更新' }}
          </button>
          <button
            v-if="isOtaActive"
            type="button"
            class="px-3 py-2.5 rounded-2xl bg-[#F3ECE2] text-xs font-semibold text-[#6B5D52] active:scale-95 transition"
            @click="confirmResetBuiltInBundle"
          >
            恢复内置版本
          </button>
        </div>

        <div class="flex items-center justify-between">
          <span class="text-[11px] text-[#8C7E72]">启动时自动检查更新</span>
          <button
            type="button"
            class="px-3 py-1 rounded-full text-[11px] font-semibold active:scale-95 transition"
            :class="updaterCfg.autoCheck ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#F3ECE2] text-[#8C7E72]'"
            @click="toggleAutoCheck"
          >
            {{ updaterCfg.autoCheck ? '已开启' : '已关闭' }}
          </button>
        </div>

        <button
          type="button"
          class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FAF5EE] text-[11px] font-medium text-[#6B5D52] active:bg-[#F1E8DC] transition"
          @click="updaterSrcOpen = !updaterSrcOpen"
        >
          <span>更新源设置（默认 GitHub Release，可配国内加速 / EdgeOne）</span>
          <ChevronDown :size="14" class="transition-transform" :class="updaterSrcOpen ? 'rotate-180' : ''" />
        </button>

        <div v-if="updaterSrcOpen" class="space-y-2 pt-0.5">
          <input
            v-model="updaterCfg.manifestUrl"
            type="url"
            placeholder="update.json 地址（如 https://你的域名/update.json）"
            class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
          />
          <div>
            <div class="text-[10px] text-[#9A8B7E] mb-1">国内加速代理（仅作用于 GitHub 绝对地址）</div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <button
                v-for="p in MIRROR_PRESETS"
                :key="p.value"
                type="button"
                class="px-2.5 py-1 rounded-full text-[11px] transition active:scale-95"
                :class="
                  updaterCfg.mirrorPrefix === p.value
                    ? 'bg-[#D97757] text-white font-semibold'
                    : 'bg-[#F5EFE6] text-[#6B5D52]'
                "
                @click="updaterCfg.mirrorPrefix = p.value"
              >
                {{ p.label }}
              </button>
            </div>
          </div>
          <input
            v-model="updaterCfg.mirrorPrefix"
            placeholder="自定义加速前缀（如 https://ghproxy.net/，留空关闭）"
            class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
          />
          <div class="flex gap-2">
            <button
              type="button"
              class="flex-1 py-2 rounded-xl bg-[#F3ECE2] text-[11px] font-semibold text-[#6B5D52] active:scale-95"
              @click="resetUpdaterSource"
            >
              恢复默认
            </button>
            <button
              type="button"
              class="flex-1 py-2 rounded-xl bg-[#D97757] text-[11px] font-semibold text-white active:scale-95"
              @click="applyUpdaterSource"
            >
              保存更新源
            </button>
          </div>
        </div>
      </div>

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

    <!-- 自定义手账分类选择弹窗 -->
    <CategoryPickerModal
      :open="catPickerOpen"
      :categories="catPickerList"
      :model-value="catPickerValue"
      title="选择账单分类"
      @select="onCatPicked"
      @close="catPickerOpen = false"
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

    <!-- 每月几日手账选择弹窗 -->
    <Teleport to="body">
      <div
        v-if="dayGridOpen"
        class="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="dayGridOpen = false"
      >
        <div class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden safe-bottom">
          <div class="flex items-center justify-between px-4 py-3.5 border-b border-[#EFE6DA]">
            <h3 class="text-sm font-bold text-[#3D352E]">选择每月提醒日期</h3>
            <button
              class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center"
              @click="dayGridOpen = false"
            >
              <X :size="16" />
            </button>
          </div>
          <div class="p-4 grid grid-cols-7 gap-1.5">
            <button
              v-for="d in 31"
              :key="d"
              class="h-9 rounded-xl text-xs font-semibold num-font transition active:scale-95"
              :class="
                ruleForm.dayOfMonth === d
                  ? 'bg-[#D97757] text-white shadow-xs'
                  : 'bg-[#FFFDF9] border border-[#EFE6DA] text-[#3D352E]'
              "
              @click="
                ruleForm.dayOfMonth = d;
                dayGridOpen = false
              "
            >
              {{ d }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 手账风确认弹窗（替代原生 window.confirm，支持返回键取消） -->
    <Teleport to="body">
      <div
        v-if="confirmOpen"
        class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="closeConfirm"
      >
        <div class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden safe-bottom">
          <div class="px-5 pt-5 pb-3 space-y-2">
            <h3 class="text-sm font-bold text-[#3D352E]">{{ confirmTitle }}</h3>
            <p class="text-xs text-[#8C7E72] leading-relaxed">{{ confirmMessage }}</p>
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
