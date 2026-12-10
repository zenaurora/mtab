<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ label: string; busy: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()

function dismiss() {
  if (!props.busy) emit('close')
}

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" :aria-label="label" @cancel.prevent="dismiss" @click.self="dismiss">
      <slot />
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog {
  --read-later-danger: #f19a8e;
  width: min(420px, calc(100% - 28px));
  max-height: calc(100dvh - 28px);
  margin: auto;
  padding: 0;
  overflow: auto;
  color: var(--text-primary);
  color-scheme: dark;
  background: color-mix(in srgb, var(--bg-secondary), var(--wallpaper-background));
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: var(--shadow); /* taste-skill-ignore: modal dialog */
}
:global(.light) dialog { --read-later-danger: #a1342c; color-scheme: light; }
dialog::backdrop { background: rgba(3, 5, 8, 0.54); }
</style>
