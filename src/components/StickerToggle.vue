<script setup lang="ts">
import rabbitToggleArt from '@/assets/stickers/rabbit-autumn.svg'
import { stickersEnabled, toggleStickers } from '@/composables/useStickers'
</script>

<template>
  <button
    class="sticker-toggle"
    type="button"
    role="switch"
    :aria-checked="stickersEnabled"
    :aria-label="stickersEnabled ? '隐藏贴纸' : '显示贴纸'"
    :title="stickersEnabled ? '隐藏贴纸' : '显示贴纸'"
    @click="toggleStickers"
  >
    <img class="sticker-toggle-art" :src="rabbitToggleArt" alt="" draggable="false" />
  </button>
</template>
