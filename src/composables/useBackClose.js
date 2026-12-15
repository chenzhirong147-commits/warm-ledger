// 弹层打开时接管系统返回键：按返回先关弹层，再走路由返回
import { watch, onBeforeUnmount } from 'vue'
import { registerBackHandler } from '../platform/native'

/**
 * @param {import('vue').Ref<boolean>} openRef 弹层开关 ref
 * @param {() => void} onClose 关闭回调
 */
export function useBackClose(openRef, onClose) {
  let unregister = null

  const handler = () => {
    if (openRef.value) {
      onClose()
      return true
    }
    return false
  }

  watch(
    openRef,
    (open) => {
      if (open && !unregister) {
        unregister = registerBackHandler(handler)
      } else if (!open && unregister) {
        unregister()
        unregister = null
      }
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    if (unregister) unregister()
    unregister = null
  })
}
