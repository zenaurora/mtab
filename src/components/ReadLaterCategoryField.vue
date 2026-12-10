<script setup lang="ts">
import { useId } from 'vue'
import { READ_LATER_CATEGORY_LIMIT } from '../readLater/model'
import { useReadLaterStore } from '../stores/readLater'

const category = defineModel<string>({ required: true })
const store = useReadLaterStore()
const id = useId()
</script>

<template>
  <div class="category-field">
    <label :for="id">分类 <span>可选</span></label>
    <input
      :id="id"
      v-model="category"
      :list="store.categories.length ? id + '-options' : undefined"
      :maxlength="READ_LATER_CATEGORY_LIMIT"
      placeholder="选择或输入分类"
      autocomplete="off"
    />
    <datalist v-if="store.categories.length" :id="id + '-options'">
      <option v-for="name in store.categories" :key="name" :value="name" />
    </datalist>
  </div>
</template>

<style scoped>
.category-field { display: grid; gap: 6px; min-width: 0; }
label { font-size: 12px; font-weight: 600; }
label span { margin-left: 4px; color: var(--text-secondary); font-size: 11px; font-weight: 400; }
input { width: 100%; min-height: 36px; }
</style>
