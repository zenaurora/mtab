<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useReadLaterRemoval } from '../../composables/useReadLaterRemoval'
import { useReadLaterStore } from '../../stores/readLater'
import type { ReadLaterItem } from '../../types'
import { extractDomain } from '../../utils/url'
import { navigateAfterSavingSettings } from '../../utils/navigation'
import FaviconImage from '../FaviconImage.vue'
import OpenTabsPicker from '../OpenTabsPicker.vue'
import ReadLaterDialog from '../ReadLaterDialog.vue'
import ReadLaterEditor from '../ReadLaterEditor.vue'

const store = useReadLaterStore()
const { removedItem, removing, removalMessage, removalError, recordRemoval, remove, undo } = useReadLaterRemoval()
const modal = ref<'link' | 'tabs' | 'edit' | null>(null)
const editing = ref<ReadLaterItem>()
const modalBusy = ref(false)
const filter = ref<string | null>(null)
const notice = ref('')

const pages = computed(() => filter.value === null
  ? store.items
  : store.items.filter((item) => (item.category ?? '') === filter.value))
const modalTitle = computed(() => modal.value === 'tabs' ? '从标签页添加' : modal.value === 'edit' ? '编辑续看' : '添加链接')

watch(() => store.categories, (categories) => {
  if (filter.value && !categories.includes(filter.value)) filter.value = null
})

function openEditor(item?: ReadLaterItem) {
  editing.value = item
  modal.value = item ? 'edit' : 'link'
}

function closeModal() {
  modal.value = null
  modalBusy.value = false
}

function linkSaved(item: ReadLaterItem) {
  notice.value = modal.value === 'edit' ? '已保存修改' : '已加入续看'
  if (filter.value !== null) filter.value = item.category ?? ''
  closeModal()
}

function tabsSaved(count: number) {
  notice.value = `已收下 ${count} 页`
  closeModal()
}

function itemRemoved(item: ReadLaterItem) {
  notice.value = ''
  recordRemoval(item)
  closeModal()
}

function markDone(item: ReadLaterItem) {
  notice.value = ''
  void remove(item.id, '已看完并移除')
}

onMounted(() => void store.load())
</script>

<template>
  <section class="read-later-widget" data-ui aria-label="续看列表">
    <header class="read-later-header">
      <h3>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <path d="M6 4h12v16l-6-4-6 4V4Z" stroke-linejoin="round" />
        </svg>
        续看
        <span v-if="store.items.length" class="page-count">{{ pages.length }} 页</span>
      </h3>
      <div class="header-actions">
        <button type="button" class="tabs-button" title="从标签页添加" :disabled="!store.ready" @click="modal = 'tabs'">
          标签页
        </button>
        <button type="button" class="primary add-button" :disabled="!store.ready || store.loadError" @click="openEditor()">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>链接</span>
        </button>
      </div>
    </header>

    <div v-if="store.categories.length" class="filters">
      <select v-model="filter" aria-label="按分类筛选">
        <option :value="null">全部分类</option>
        <option value="">未分类</option>
        <option v-for="category in store.categories" :key="category" :value="category">{{ category }}</option>
      </select>
    </div>

    <div v-if="store.loadError" class="empty-state" role="alert">
      <span>无法读取续看列表</span>
      <button type="button" @click="store.load()">重试</button>
    </div>
    <div v-else-if="!store.ready" class="empty-state" role="status">正在读取续看…</div>
    <ul v-else-if="pages.length" class="reading-list">
      <li v-for="item in pages" :key="item.id" class="reading-item">
        <button class="page-button" type="button" :title="item.url" @click="navigateAfterSavingSettings(item.url)">
          <span class="favicon-wrap">
            <FaviconImage :bookmark="item" :alt="''" image-class="favicon">
              <template #fallback>
                <span class="favicon-fallback">{{ extractDomain(item.url).charAt(0).toUpperCase() }}</span>
              </template>
            </FaviconImage>
          </span>
          <span class="page-copy">
            <strong>{{ item.title || extractDomain(item.url) }}</strong>
            <span><template v-if="item.category">{{ item.category }} · </template>{{ extractDomain(item.url) }}</span>
          </span>
        </button>
        <button class="row-action" type="button" title="编辑标题、链接或分类" :aria-label="`编辑 ${item.title}`" @click="openEditor(item)">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
            <path d="m14 6 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" stroke-linejoin="round" />
          </svg>
        </button>
        <button class="row-action" type="button" title="看完并移除" :aria-label="`看完并移除 ${item.title}`"
          :disabled="removing" @click="markDone(item)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="m5 12 4 4L19 6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </li>
    </ul>
    <div v-else class="empty-state">
      {{ filter === null ? '把想继续看的网页放在这里。' : '这个分类暂无页面。' }}
    </div>

    <footer v-if="notice || removalMessage" class="feedback">
      <span :class="{ error: !notice && removalError }" role="status">{{ notice || removalMessage }}</span>
      <button v-if="!notice && removedItem" type="button" :disabled="removing" @click="undo">撤销</button>
      <button v-else type="button" aria-label="关闭提示" @click="notice = ''; removalMessage = ''">关闭</button>
    </footer>
  </section>

  <ReadLaterDialog v-if="modal" :label="modalTitle" :busy="modalBusy" @close="closeModal">
    <OpenTabsPicker
      v-if="modal === 'tabs'"
      :initial-category="filter ?? ''"
      @close="closeModal"
      @saved="tabsSaved"
      @busy="modalBusy = $event"
    />
    <ReadLaterEditor
      v-else
      :item="editing"
      :category="modal === 'link' ? filter ?? '' : undefined"
      @close="closeModal"
      @saved="linkSaved"
      @removed="itemRemoved"
      @busy="modalBusy = $event"
    />
  </ReadLaterDialog>
</template>

<style scoped>
.read-later-widget {
  --read-later-danger: #f19a8e;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 11px 8px;
  border: 1px solid var(--border);
  border-radius: 16px;
  color: var(--text-primary);
  color-scheme: dark;
  background: color-mix(in srgb, var(--bg-secondary), var(--wallpaper-background));
}

:global(.light) .read-later-widget { --read-later-danger: #a1342c; color-scheme: light; }

.read-later-header, .header-actions, h3, .reading-item, .page-button, .add-button, .feedback {
  display: flex;
  align-items: center;
}

.read-later-header { justify-content: space-between; gap: 6px; }
h3 { gap: 4px; margin: 0; font-size: 15px; font-weight: 650; white-space: nowrap; }
h3 svg { flex: none; color: var(--text-secondary); }
.page-count { margin-left: 3px; color: var(--text-secondary); font-size: 11px; font-weight: 450; font-variant-numeric: tabular-nums; }
.header-actions { gap: 4px; flex: none; }
.header-actions button { min-height: 30px; padding: 0 7px; font-size: 11px; white-space: nowrap; }
.tabs-button { background: transparent; }
.add-button { justify-content: center; gap: 2px; font-weight: 650; }

.filters { min-width: 0; }
.filters select {
  max-width: 100%;
  min-height: 28px;
  padding: 3px 5px;
  border: 0;
  font-size: 11px;
  cursor: pointer;
}

.reading-list { flex: 1; min-height: 0; overflow-y: auto; list-style: none; }
.reading-item { min-height: 41px; gap: 2px; padding: 0 2px; border-top: 1px solid var(--border); }
.page-button {
  flex: 1;
  min-width: 0;
  min-height: 38px;
  gap: 7px;
  padding: 4px;
  text-align: left;
  background: transparent;
}
.page-button:hover, .row-action:hover { background: var(--bg-glass-hover); }
.favicon-wrap, .favicon-fallback, :deep(.favicon) { width: 18px; height: 18px; flex: none; }
:deep(.favicon) { display: block; object-fit: contain; }
.favicon-fallback { display: grid; place-items: center; color: var(--text-secondary); font-size: 11px; }
.page-copy { min-width: 0; display: grid; gap: 2px; }
.page-copy strong, .page-copy span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.page-copy strong { color: var(--text-primary); font-size: 12px; font-weight: 600; }
.page-copy span { color: var(--text-secondary); font-size: 11px; }

.row-action {
  display: grid;
  flex: none;
  width: 28px;
  height: 30px;
  place-items: center;
  padding: 0;
  color: var(--text-secondary);
  background: transparent;
}
.row-action:hover { color: var(--text-primary); }
.reading-item button:focus-visible { outline-offset: -2px; }

.empty-state { flex: 1; display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--text-secondary); }
.empty-state button { font-size: 11px; }
.feedback { flex: none; justify-content: space-between; gap: 5px; padding-top: 2px; font-size: 11px; }
.feedback span { color: var(--text-secondary); }
.feedback span.error { color: var(--read-later-danger); }
.feedback button { padding: 4px 6px; background: transparent; font-size: 11px; font-weight: 650; }
.feedback button:hover { background: var(--bg-glass-hover); }
button:disabled { cursor: default; opacity: 0.5; transform: none; }
</style>
