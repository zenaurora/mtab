<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { createBackup, restoreBackup } from '../../config/backup'
import { useReadLaterStore } from '../../stores/readLater'
import { useSettingsStore } from '../../stores/settings'

const store = useSettingsStore()
const readLater = useReadLaterStore()
const importInput = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const message = ref('')
const messageType = ref<'success' | 'error'>('success')
let messageTimer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(messageTimer))

async function exportConfig() {
  busy.value = true
  try {
    await store.save()
    const config = createBackup(store.exportConfig(), await readLater.exportItems())
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `mtab-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    showMsg('备份已导出，包含续看列表。', 'success')
  } catch (error) {
    showMsg(`导出失败：${error instanceof Error ? error.message : '请重试。'}`, 'error')
  } finally {
    busy.value = false
  }
}

async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const config: unknown = JSON.parse(await file.text())
    const result = await restoreBackup(config, store, readLater)
    if (result.skipped) {
      showMsg(`设置已保存，续看新增 ${result.added} 条；列表已满，${result.skipped} 条未导入。可清理后再次导入。`, 'error')
    } else {
      showMsg(result.hasReadLater ? `备份已保存，续看新增 ${result.added} 条。` : '配置已保存，续看列表保持不变。', 'success')
    }
  } catch (error) {
    showMsg(`导入未完成：${error instanceof Error ? error.message : '请重试导入。'}`, 'error')
  } finally {
    busy.value = false
    input.value = ''
  }
}

function showMsg(msg: string, type: 'success' | 'error') {
  clearTimeout(messageTimer)
  message.value = msg
  messageType.value = type
  if (type === 'success') messageTimer = setTimeout(() => { message.value = '' }, 6000)
}
</script>

<template>
  <div class="config-io">
    <h4>备份与恢复</h4>
    <p class="desc">备份设置、桌面快捷方式、笔记和续看列表，壁纸不参与备份。导入会更新设置；续看按网址合并，保留已有条目，最多 50 条。</p>

    <div class="buttons">
      <button class="primary" :disabled="busy" @click="exportConfig">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
        </svg>
        导出备份
      </button>
      <button :disabled="busy" @click="importInput?.click()">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
        </svg>
        导入备份
      </button>
      <input
        ref="importInput"
        type="file"
        accept=".json"
        @change="onImportFile"
        style="display: none"
      />
    </div>

    <Transition name="fade">
      <p v-if="message" class="msg" :class="messageType" role="status">{{ message }}</p>
    </Transition>
  </div>
</template>

<style scoped>
.config-io {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

h4 {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}

.desc {
  font-size: 12px;
  color: var(--text-secondary);
  margin: 0;
  line-height: 1.5;
}

.buttons {
  display: flex;
  gap: 8px;
}

.buttons button {
  display: flex;
  align-items: center;
  gap: 6px;
}

.buttons button:disabled {
  opacity: 0.5;
  cursor: wait;
}

.msg {
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 6px;
}

.msg.success {
  background: rgba(34, 197, 94, 0.15);
  color: #4ade80;
}

.msg.error {
  background: rgba(239, 68, 68, 0.15);
  color: #f87171;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
