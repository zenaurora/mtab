<script setup lang="ts">
import { ref } from 'vue'
import { READ_LATER_LIMIT, type ReadLaterChange, type ReadLaterDraft, type ReadLaterFailure } from '../readLater/model'
import { useReadLaterStore } from '../stores/readLater'
import type { ReadLaterItem } from '../types'
import ReadLaterCategoryField from './ReadLaterCategoryField.vue'

const props = defineProps<{ item?: ReadLaterItem; category?: string }>()
const emit = defineEmits<{ close: []; saved: [item: ReadLaterItem]; removed: [item: ReadLaterItem]; busy: [value: boolean] }>()
const store = useReadLaterStore()
const draft = ref<ReadLaterDraft>({
  url: props.item?.url ?? '',
  title: props.item?.title ?? '',
  category: props.item?.category ?? props.category ?? '',
})
const saving = ref(false)
const error = ref('')

const messages: Record<ReadLaterFailure, string> = {
  invalid: '请输入有效的网页链接。',
  duplicate: '这个链接已在续看中。',
  full: `续看已满（${READ_LATER_LIMIT} 条），移除一条后再添加。`,
  missing: '这条续看已被移除。',
  unavailable: '暂时无法保存，请重试。',
}

async function submit(change: ReadLaterChange) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  emit('busy', true)
  const result = await store.changeItem(change)
  saving.value = false
  emit('busy', false)
  if (result.ok) {
    if (change.type === 'remove') emit('removed', result.item)
    else emit('saved', result.item)
  } else {
    error.value = change.type === 'remove' && result.reason === 'unavailable'
      ? '暂时无法移除，请重试。'
      : messages[result.reason]
  }
}
</script>

<template>
  <form
    class="editor"
    @submit.prevent="submit({ type: 'save', id: item?.id, draft: { ...draft } })"
    @input="error = ''"
  >
    <h2>{{ item ? '编辑续看' : '添加链接' }}</h2>
    <fieldset :disabled="saving">
      <label class="field">
        网页链接
        <input
          v-model="draft.url"
          type="text"
          inputmode="url"
          placeholder="粘贴网址"
          autocomplete="off"
          spellcheck="false"
          required
          :autofocus="!item"
        />
      </label>
      <label class="field">
        标题
        <input v-model="draft.title" placeholder="留空时使用网站域名" :autofocus="Boolean(item)" />
      </label>
      <ReadLaterCategoryField v-model="draft.category" />
    </fieldset>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <footer>
      <button v-if="item" class="remove-button" type="button" :disabled="saving" @click="submit({ type: 'remove', id: item.id })">
        移除
      </button>
      <button class="cancel-button" type="button" :disabled="saving" @click="emit('close')">取消</button>
      <button class="primary" type="submit" :disabled="saving">
        {{ saving ? '正在保存…' : item ? '保存修改' : '加入续看' }}
      </button>
    </footer>
  </form>
</template>

<style scoped>
.editor { display: grid; gap: 18px; padding: 22px; }
h2 { font-size: 20px; font-weight: 650; line-height: 1.3; }
fieldset { display: grid; gap: 13px; min-width: 0; padding: 0; border: 0; }
.field { display: grid; gap: 6px; font-size: 12px; font-weight: 600; }
.field input { width: 100%; min-height: 36px; }
footer { display: flex; align-items: center; gap: 8px; }
footer button { min-height: 36px; white-space: nowrap; }
.cancel-button { margin-left: auto; }
.remove-button { color: var(--read-later-danger); background: transparent; }
.remove-button:hover { background: var(--bg-glass); }
.error { font-size: 12px; color: var(--read-later-danger); }
button:disabled { cursor: default; opacity: 0.55; transform: none; }
</style>
