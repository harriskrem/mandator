<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Button from '@/components/ui/Button.vue'

const props = defineProps<{ showOnFirstVisit: boolean }>()
const emit = defineEmits<{ choose: [role: 'send' | 'receive'] }>()

const seenKey = 'mandator.transfer-guide.seen'
const dialog = ref<HTMLDialogElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)

function openGuide() {
  dialog.value?.showModal()
}

onMounted(() => {
  if (!props.showOnFirstVisit) return
  try {
    if (!localStorage.getItem(seenKey)) openGuide()
  } catch {
    // When storage is blocked, the guide is still available from the title bar.
  }
})

function onClose() {
  try {
    localStorage.setItem(seenKey, '1')
  } catch {
    // Dismissal and role selection also work without persistent storage.
  }
  const role = dialog.value?.returnValue
  if (role === 'send' || role === 'receive') emit('choose', role)
  else trigger.value?.focus({ preventScroll: true })
}
</script>

<template>
  <button
    ref="trigger"
    type="button"
    aria-haspopup="dialog"
    class="ml-auto shrink-0 min-h-9 px-1 text-xs text-neon-cyan underline decoration-neon-cyan/40 underline-offset-4 hover:decoration-neon-cyan"
    @click="openGuide"
  >
    How to transfer
  </button>

  <dialog
    ref="dialog"
    aria-labelledby="transfer-guide-title"
    class="transfer-guide fixed inset-x-0 top-auto bottom-0 m-0 w-full max-w-none overflow-y-auto overscroll-contain border border-border bg-card p-0 text-foreground sm:inset-0 sm:m-auto sm:max-w-md"
    @click.self="dialog?.close('')"
    @cancel.prevent="dialog?.close('')"
    @close="onClose"
  >
    <div class="p-5 sm:p-7">
      <header class="flex items-start justify-between gap-3">
        <h2 id="transfer-guide-title" tabindex="-1" autofocus class="text-xl font-bold tracking-tight focus:outline-none sm:text-2xl">
          How to transfer files
        </h2>
        <button
          type="button"
          aria-label="Close guide"
          class="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center text-secondary-foreground hover:text-neon-cyan"
          @click="dialog?.close('')"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      <p class="mt-1 text-sm leading-relaxed text-secondary-foreground">
        Open Mandator on both devices. Keep both tabs open until the transfer finishes.
      </p>

      <ol class="guide-steps my-6 list-decimal space-y-4 pl-7 text-sm leading-relaxed">
        <li>
          <strong>The receiver shares a code.</strong>
          <p>Open <b class="text-neon-magenta">Receive</b> and give the sender your code or share link.</p>
        </li>
        <li>
          <strong>The sender picks the files.</strong>
          <p>Open the link, or paste the code in <b class="text-neon-cyan">Send</b>. Choose your files and press Send.</p>
        </li>
        <li>
          <strong>The receiver saves each file.</strong>
          <p>In Receive, use the download button beside each finished file.</p>
        </li>
      </ol>

      <div class="grid grid-cols-2 gap-2 border-t border-border pt-4">
        <Button value="send" size="lg" class="px-2" @click="dialog?.close('send')">I'm sending</Button>
        <Button value="receive" size="lg" color="magenta" class="px-2" @click="dialog?.close('receive')">I'm receiving</Button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.transfer-guide {
  max-height: calc(100dvh - 1rem);
  padding-bottom: env(safe-area-inset-bottom);
}

.transfer-guide::backdrop {
  background: color-mix(in srgb, var(--color-background) 85%, transparent);
}

.guide-steps li {
  padding-inline-start: 0.4rem;
}

.guide-steps li::marker,
.guide-steps p {
  color: var(--color-secondary-foreground);
}

.guide-steps p {
  margin-top: 0.15rem;
}

:global(html:has(.transfer-guide[open])) {
  overflow: hidden;
}
</style>
