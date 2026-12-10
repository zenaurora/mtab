<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Bookmark } from '../types'
import { faviconCandidates } from '../utils/bookmarkIcon'
import { shouldRejectLoadedFavicon } from '../utils/faviconValidation'

const props = defineProps<{
  bookmark: Pick<Bookmark, 'url' | 'iconUrl'>
  alt: string
  imageClass?: string
}>()

const candidateIndex = ref(0)
const candidates = computed(() => faviconCandidates(props.bookmark))
const iconSrc = computed(() => candidates.value[candidateIndex.value] ?? '')

watch(() => [props.bookmark.url, props.bookmark.iconUrl], () => { candidateIndex.value = 0 })

function nextCandidate() {
  candidateIndex.value = Math.min(candidateIndex.value + 1, candidates.value.length)
}

function onLoad(event: Event) {
  if (shouldRejectLoadedFavicon(event.target as HTMLImageElement)) nextCandidate()
}
</script>

<template>
  <img
    v-if="iconSrc"
    :src="iconSrc"
    :alt="alt"
    :class="imageClass"
    decoding="async"
    @load="onLoad"
    @error="nextCandidate"
  />
  <slot v-else name="fallback" />
</template>
