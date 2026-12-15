<script setup>
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { Lock, Delete, X, ShieldCheck } from 'lucide-vue-next'
import { usePrivacyLock } from '../composables/usePrivacyLock'
import { showToast } from '../composables/useLedger'

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'unlock' } // 'unlock' | 'setup' | 'change' | 'disable'
})

const emit = defineEmits(['close', 'done'])

const { setPin, verifyPin, unlockWithPin, disableLock, lockUntil } = usePrivacyLock()

const pin = ref('')
const step = ref(1) // setup: 1=输新密码 2=确认; change: 1=验原密码 2=输新密码 3=确认
const firstNewPin = ref('')
const errorMsg = ref('')
const shaking = ref(false)
const cooldownSec = ref(0)
let cooldownTimer = null

function startCooldownTicker() {
  if (cooldownTimer) clearInterval(cooldownTimer)
  const update = () => {
    const left = Math.ceil((lockUntil.value - Date.now()) / 1000)
    cooldownSec.value = left > 0 ? left : 0
    if (cooldownSec.value <= 0 && cooldownTimer) {
      clearInterval(cooldownTimer)
      cooldownTimer = null
      errorMsg.value = ''
    }
  }
  update()
  if (cooldownSec.value > 0) {
    cooldownTimer = setInterval(update, 500)
  }
}

watch(
  () => [props.open, props.mode],
  ([isOpen]) => {
    if (!isOpen) return
    pin.value = ''
    step.value = 1
    firstNewPin.value = ''
    errorMsg.value = ''
    shaking.value = false
    startCooldownTicker()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (cooldownTimer) clearInterval(cooldownTimer)
})

const titleText = computed(() => {
  if (props.mode === 'unlock') return '暖账已锁定'
  if (props.mode === 'disable') return '验证原密码以关闭'
  if (props.mode === 'setup') {
    return step.value === 1 ? '设置 4 位隐私密码' : '请再次输入确认密码'
  }
  if (props.mode === 'change') {
    if (step.value === 1) return '输入当前密码'
    if (step.value === 2) return '输入新的 4 位密码'
    return '请再次输入新密码'
  }
  return '隐私密码'
})

const subtitleText = computed(() => {
  if (cooldownSec.value > 0) return `输错次数过多，请 ${cooldownSec.value} 秒后再试`
  if (errorMsg.value) return errorMsg.value
  if (props.mode === 'unlock') return '请输入 4 位 PIN 密码进入手账'
  return '密码仅在本机加密保存，不上传任何服务器'
})

function triggerShake(msg) {
  errorMsg.value = msg
  shaking.value = true
  pin.value = ''
  setTimeout(() => {
    shaking.value = false
  }, 420)
}

async function handleComplete(code) {
  errorMsg.value = ''

  if (props.mode === 'unlock') {
    const res = await unlockWithPin(code)
    if (res.ok) {
      pin.value = ''
      emit('done')
    } else if (res.lockedOut) {
      startCooldownTicker()
      triggerShake('输错次数过多，请稍后再试')
    } else {
      triggerShake(`密码错误，还可尝试 ${res.remainingTries} 次`)
    }
    return
  }

  if (props.mode === 'disable') {
    const res = await verifyPin(code)
    if (res.ok) {
      disableLock()
      showToast('已关闭隐私锁')
      emit('done')
      emit('close')
    } else if (res.lockedOut) {
      startCooldownTicker()
      triggerShake('输错次数过多，请稍后再试')
    } else {
      triggerShake(`原密码错误，还可尝试 ${res.remainingTries} 次`)
    }
    return
  }

  if (props.mode === 'setup') {
    if (step.value === 1) {
      firstNewPin.value = code
      pin.value = ''
      step.value = 2
    } else {
      if (code !== firstNewPin.value) {
        step.value = 1
        firstNewPin.value = ''
        triggerShake('两次输入不一致，请重新设置')
        return
      }
      await setPin(code)
      showToast('隐私锁已开启')
      emit('done')
      emit('close')
    }
    return
  }

  if (props.mode === 'change') {
    if (step.value === 1) {
      const res = await verifyPin(code)
      if (res.ok) {
        pin.value = ''
        step.value = 2
      } else if (res.lockedOut) {
        startCooldownTicker()
        triggerShake('输错次数过多，请稍后再试')
      } else {
        triggerShake(`当前密码错误，还可尝试 ${res.remainingTries} 次`)
      }
    } else if (step.value === 2) {
      firstNewPin.value = code
      pin.value = ''
      step.value = 3
    } else {
      if (code !== firstNewPin.value) {
        step.value = 2
        firstNewPin.value = ''
        triggerShake('两次新密码不一致，请重新输入')
        return
      }
      await setPin(code)
      showToast('隐私密码已修改')
      emit('done')
      emit('close')
    }
  }
}

function pressDigit(d) {
  if (cooldownSec.value > 0) return
  if (pin.value.length >= 4) return
  pin.value += d
  if (pin.value.length === 4) {
    const code = pin.value
    setTimeout(() => handleComplete(code), 80)
  }
}

function pressBackspace() {
  if (pin.value.length > 0) {
    pin.value = pin.value.slice(0, -1)
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open"
        class="fixed inset-0 z-[80] flex items-center justify-center journal-paper select-none"
      >
        <div
          class="w-full max-w-[430px] h-dvh sm:h-[min(860px,calc(100dvh-2rem))] sm:rounded-[36px] sm:shadow-2xl sm:border sm:border-[#E2D6C5] journal-paper flex flex-col justify-between px-6 pt-6 pb-8 safe-bottom relative"
        >
          <!-- 非解锁模式允许右上角关闭 -->
          <button
            v-if="mode !== 'unlock'"
            type="button"
            class="absolute top-5 right-5 w-8 h-8 rounded-full bg-[#EFE7DC] text-[#7A6C60] flex items-center justify-center active:scale-95"
            aria-label="取消"
            @click="emit('close')"
          >
            <X :size="17" />
          </button>

          <!-- 顶部锁图标与密码圆点 -->
          <div class="flex-1 flex flex-col items-center justify-center space-y-5">
            <div class="w-16 h-16 rounded-[24px] bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shadow-sm">
              <Lock v-if="mode === 'unlock'" :size="28" />
              <ShieldCheck v-else :size="28" />
            </div>

            <div class="text-center space-y-1.5">
              <h2 class="text-lg font-bold text-[#3D352E]">{{ titleText }}</h2>
              <p
                class="text-xs min-h-[18px]"
                :class="errorMsg || cooldownSec > 0 ? 'text-[#D95D5D] font-medium' : 'text-[#9A8B7E]'"
              >
                {{ subtitleText }}
              </p>
            </div>

            <!-- 4 位密码圆点 -->
            <div
              class="flex items-center gap-4 pt-2"
              :class="{ 'animate-shake': shaking }"
            >
              <div
                v-for="i in 4"
                :key="i"
                class="w-4 h-4 rounded-full border-2 transition-all duration-150"
                :class="
                  pin.length >= i
                    ? 'bg-[#D97757] border-[#D97757] scale-110'
                    : 'bg-[#FFFDF9] border-[#D7C8B7]'
                "
              />
            </div>
          </div>

          <!-- 温暖手账数字键盘 -->
          <div class="grid grid-cols-3 gap-3.5 max-w-[280px] w-full mx-auto pb-2">
            <button
              v-for="n in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
              :key="n"
              type="button"
              class="pin-key"
              :disabled="cooldownSec > 0"
              @click="pressDigit(n)"
            >
              {{ n }}
            </button>

            <div />

            <button
              type="button"
              class="pin-key"
              :disabled="cooldownSec > 0"
              @click="pressDigit('0')"
            >
              0
            </button>

            <button
              type="button"
              class="h-16 rounded-full flex items-center justify-center text-[#7A6C60] active:bg-[#EFE7DC] transition"
              aria-label="退格"
              @click="pressBackspace"
            >
              <Delete :size="22" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.pin-key {
  height: 4rem;
  border-radius: 9999px;
  background-color: #fffdf9;
  border: 1px solid #ece2d5;
  box-shadow: 0 2px 0 #e5d9ca;
  color: #3b312b;
  font-size: 1.4rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.08s ease, box-shadow 0.08s ease, background-color 0.08s ease;
}
.pin-key:active:not(:disabled) {
  transform: translateY(1px) scale(0.95);
  box-shadow: 0 0 0 #e5d9ca;
  background-color: #f6efe6;
}
.pin-key:disabled {
  opacity: 0.45;
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  20%, 60% { transform: translateX(-8px); }
  40%, 80% { transform: translateX(8px); }
}
.animate-shake {
  animation: shake 0.36s ease;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
