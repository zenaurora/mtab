<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useReadLaterRemoval } from '../composables/useReadLaterRemoval'
import { useReadLaterStore } from '../stores/readLater'
import type { OpenTabCandidate } from '../types'
import { extractDomain } from '../utils/url'
import FaviconImage from './FaviconImage.vue'
import ReadLaterCategoryField from './ReadLaterCategoryField.vue'

const props = withDefaults(defineProps<{
  surface?: 'popup' | 'modal'
  initialCategory?: string
}>(), { surface: 'modal', initialCategory: '' })
const emit = defineEmits<{ close: []; saved: [count: number]; busy: [value: boolean] }>()

const store = useReadLaterStore()
const { removedItem, removing, removalMessage, removalError, remove, undo } = useReadLaterRemoval()
const tabs = ref<OpenTabCandidate[]>([])
const selected = ref<number[]>([])
const category = ref(props.initialCategory)
const loading = ref(true)
const loadError = ref(false)
const saving = ref(false)
const savedCount = ref(0)
const saveError = ref('')
const savedByUrl = computed(() => new Map(store.items.map((item) => [new URL(item.url).href, item])))
const rows = computed(() => tabs.value.map((tab) => ({ tab, saved: savedByUrl.value.get(new URL(tab.url).href) })))
const busy = computed(() => saving.value || removing.value)
const allSelected = computed(() => tabs.value.length === selected.value.length)

function toggleAll() {
  selected.value = allSelected.value ? [] : tabs.value.map((tab) => tab.id)
}

async function removeTab(tab: OpenTabCandidate) {
  const url = new URL(tab.url).href
  const item = savedByUrl.value.get(url)
  if (!item) return
  savedCount.value = 0
  emit('busy', true)
  if (await remove(item.id)) {
    const matchingIds = new Set(tabs.value.filter((candidate) => new URL(candidate.url).href === url).map((candidate) => candidate.id))
    selected.value = selected.value.filter((id) => !matchingIds.has(id))
  }
  emit('busy', false)
}

async function undoRemoval() {
  savedCount.value = 0
  emit('busy', true)
  await undo()
  emit('busy', false)
}

async function confirmSelection() {
  if (!selected.value.length || busy.value) return
  saving.value = true
  savedCount.value = 0
  saveError.value = ''
  emit('busy', true)
  const result = await store.captureTabs(selected.value, category.value)
  saving.value = false
  emit('busy', false)
  if (!result.ok || !result.items?.length) {
    saveError.value = result.reason === 'no-page'
      ? '所选页面已关闭。刷新标签页后可重新选择。'
      : '暂时无法保存，请重试。'
    return
  }
  selected.value = []
  savedCount.value = result.items.length
  emit('saved', savedCount.value)
}

async function loadTabs() {
  loading.value = true
  saveError.value = ''
  const [result] = await Promise.all([store.listOpenTabs(), store.load()])
  tabs.value = result.tabs ?? []
  const active = tabs.value.find((tab) => tab.active)
  selected.value = active ? [active.id] : []
  loadError.value = !result.ok
  loading.value = false
}

onMounted(() => void loadTabs())
</script>

<template>
  <section data-ui class="tabs-picker" :class="`is-${surface}`">
    <header class="picker-header">
      <h1>从标签页添加</h1>
      <button
        v-if="surface === 'modal'"
        class="close-button"
        type="button"
        aria-label="关闭"
        :disabled="busy"
        @click="emit('close')"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </header>

    <div v-if="loading" class="state" role="status">正在读取标签页…</div>
    <div v-else-if="loadError || store.loadError" class="state" role="alert">
      <span>{{ loadError ? '无法读取打开的标签页。' : '无法读取续看列表。' }}</span>
      <button type="button" @click="loadTabs">重试</button>
    </div>
    <div v-else-if="!tabs.length" class="state">这个窗口没有可加入续看的网页。</div>

    <template v-else>
      <div class="list-header">
        <span>当前窗口 · {{ tabs.length }} 页</span>
        <button v-if="tabs.length > 1" type="button" :disabled="busy" @click="toggleAll">
          {{ allSelected ? '取消全选' : '全选' }}
        </button>
      </div>
      <ul class="tab-list" aria-label="打开的网页">
        <li v-for="{ tab, saved } in rows" :key="tab.id" class="tab-row" :class="{ selected: selected.includes(tab.id) }">
          <label class="tab-select">
            <input v-model="selected" type="checkbox" :value="tab.id" :disabled="busy" />
            <span class="favicon-wrap">
              <FaviconImage :bookmark="tab" alt="" image-class="favicon">
                <template #fallback>
                  <span class="favicon-fallback">{{ extractDomain(tab.url).charAt(0).toUpperCase() }}</span>
                </template>
              </FaviconImage>
            </span>
            <span class="tab-copy">
              <strong :title="tab.title">{{ tab.title }}</strong>
              <span>
                {{ extractDomain(tab.url) }}<template v-if="tab.active"> · 当前标签页</template>
                <template v-if="saved"> · {{ saved.category || '已加入' }}</template>
              </span>
            </span>
          </label>
          <button
            v-if="saved"
            class="tab-remove"
            type="button"
            :aria-label="`从续看移除 ${tab.title}`"
            title="从续看移除"
            :disabled="busy"
            @click="removeTab(tab)"
          >移除</button>
        </li>
      </ul>

      <footer class="picker-footer">
        <fieldset :disabled="busy">
          <ReadLaterCategoryField v-model="category" />
        </fieldset>
        <p v-if="savedCount" class="status" role="status">已加入 {{ savedCount }} 页</p>
        <div v-else-if="removalMessage" class="status">
          <span role="status" :class="{ error: removalError }">{{ removalMessage }}</span>
          <button v-if="removedItem" type="button" :disabled="busy" @click="undoRemoval">撤销</button>
        </div>
        <div v-if="saveError" class="status error" role="alert">
          <span>{{ saveError }}</span>
          <button type="button" :disabled="busy" @click="loadTabs">刷新</button>
        </div>
        <button
          class="primary save-button"
          type="button"
          :disabled="!selected.length || busy"
          @click="confirmSelection"
        >
          {{ saving ? '正在保存…' : selected.length ? `保存所选 · ${selected.length} 页` : '选择要续看的页面' }}
        </button>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.tabs-picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--text-primary);
}

.is-modal { padding: 20px; max-height: calc(100dvh - 30px); }
.is-popup {
  --read-later-danger: #f19a8e;
  min-height: 240px;
  max-height: 560px;
  padding: 17px;
  background: color-mix(in srgb, var(--bg-secondary), var(--wallpaper-background));
}

.picker-header, .list-header, .tab-row, .tab-select, .status { display: flex; align-items: center; }
.picker-header, .list-header, .status { justify-content: space-between; gap: 8px; }
.picker-header h1 { margin: 0; font-size: 19px; font-weight: 650; }
.close-button { display: grid; width: 30px; height: 30px; place-items: center; padding: 0; background: transparent; }
.close-button:hover { background: var(--bg-glass-hover); }
.list-header, .status { color: var(--text-secondary); font-size: 12px; }
.list-header button, .status button, .tab-remove { padding: 4px 7px; background: transparent; font-size: 11px; }
.list-header button:hover, .status button:hover { background: var(--bg-glass-hover); }
.list-header, .picker-header, .picker-footer { flex: none; }

.tab-list {
  min-height: 46px;
  max-height: 276px;
  overflow-y: auto;
  list-style: none;
  border-block: 1px solid var(--border);
}
.tab-row { min-height: 44px; padding: 0 6px; gap: 4px; }
.tab-row + .tab-row { border-top: 1px solid var(--border); }
.tab-row.selected, .tab-row:hover { background: var(--bg-glass); }
.tab-select { flex: 1; min-width: 0; gap: 9px; min-height: 43px; padding: 4px 2px; cursor: pointer; }
.tab-select input { width: 15px; height: 15px; flex: none; accent-color: var(--accent); }
.favicon-wrap, .favicon-fallback, :deep(.favicon) { width: 18px; height: 18px; flex: none; }
:deep(.favicon) { display: block; object-fit: contain; }
.favicon-fallback { display: grid; place-items: center; color: var(--text-secondary); font-size: 11px; }
.tab-copy { display: grid; min-width: 0; gap: 2px; }
.tab-copy strong, .tab-copy span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tab-copy strong { font-size: 12px; font-weight: 600; }
.tab-copy span { color: var(--text-secondary); font-size: 11px; }
.tab-remove { flex: none; min-height: 28px; color: var(--text-secondary); }
.tab-remove:hover { color: var(--read-later-danger); background: var(--bg-glass-hover); }

.picker-footer { display: grid; gap: 9px; padding-top: 2px; }
fieldset { min-width: 0; padding: 0; border: 0; }
.save-button { min-height: 38px; font-weight: 650; }
button:disabled { cursor: default; opacity: 0.5; transform: none; }
.state { flex: 1; display: flex; align-items: center; gap: 7px; padding: 16px 0; color: var(--text-secondary); font-size: 12px; }
.error { color: var(--read-later-danger); }
</style>
