import { ref } from 'vue'
import { useReadLaterStore } from '../stores/readLater'
import type { ReadLaterItem } from '../types'

export function useReadLaterRemoval() {
  const store = useReadLaterStore()
  const removedItem = ref<ReadLaterItem>()
  const removing = ref(false)
  const removalMessage = ref('')
  const removalError = ref(false)

  function recordRemoval(item: ReadLaterItem, message = '已移除') {
    removedItem.value = item
    removalMessage.value = message
    removalError.value = false
  }

  async function remove(id: string, message = '已移除') {
    if (removing.value) return false
    removing.value = true
    const result = await store.changeItem({ type: 'remove', id })
    removing.value = false
    removalError.value = !result.ok
    if (result.ok) {
      recordRemoval(result.item, message)
    } else {
      removalMessage.value = result.reason === 'missing' ? '这条续看已被移除。' : '无法移除，请重试。'
    }
    return result.ok
  }

  async function undo() {
    if (!removedItem.value || removing.value) return
    removing.value = true
    const result = await store.changeItem({ type: 'restore', item: { ...removedItem.value } })
    removing.value = false
    removalError.value = !result.ok
    if (result.ok || result.reason === 'duplicate') {
      removedItem.value = undefined
      removalMessage.value = result.ok ? '已恢复' : '该链接已在续看中。'
    } else {
      removalMessage.value = result.reason === 'full' ? '续看已满，移除一条后可重试。' : '无法恢复，请重试。'
    }
  }

  return { removedItem, removing, removalMessage, removalError, recordRemoval, remove, undo }
}
