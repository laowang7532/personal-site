<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import rabbitToggleArt from '@/assets/stickers/rabbit-autumn.svg'
import { useStickerScene } from '@/composables/useStickerScene'
import {
  stickersEnabled,
  toggleStickers,
  type StickerArt,
} from '@/composables/useStickers'

const {
  catalog,
  onScreenIds,
  spawn,
  remove,
  isTearing,
  resetScene,
  spawnAll,
  removeAll,
} = useStickerScene()

const open = ref(false)
const query = ref('')
const menu = ref<HTMLElement | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const toggleButton = ref<HTMLButtonElement | null>(null)

let pressTimer = 0
let suppressClickUntil = 0

const anchor = ref({ left: 12, top: 70, width: 380, height: 560 })

const onCount = computed(() => onScreenIds.value.size)

const normalizedQuery = computed(() => query.value.trim().toLowerCase())

function matches(item: StickerArt): boolean {
  const keyword = normalizedQuery.value
  if (!keyword) return true
  return [item.label, item.latin, item.desc, item.id]
    .join(' ')
    .toLowerCase()
    .includes(keyword)
}

function categoryRank(item: StickerArt): number {
  if (item.category === 'rabbit') return 0
  if (item.category === 'flower') return 1
  return 2
}

function sorted(items: StickerArt[]): StickerArt[] {
  return [...items].sort((a, b) => {
    const aOn = onScreenIds.value.has(a.id) ? 0 : 1
    const bOn = onScreenIds.value.has(b.id) ? 0 : 1
    return (
      aOn - bOn ||
      categoryRank(a) - categoryRank(b) ||
      a.label.localeCompare(b.label, 'zh-CN')
    )
  })
}

const results = computed(() => catalog.filter(matches))
const onScreenItems = computed(() => sorted(results.value.filter(item => onScreenIds.value.has(item.id))))
const offScreenItems = computed(() =>
  sorted(results.value.filter(item => !onScreenIds.value.has(item.id))),
)

function openMenu(event?: MouseEvent): void {
  event?.preventDefault()
  const rect = toggleButton.value?.getBoundingClientRect()
  if (!rect) return
  const width = Math.min(392, window.innerWidth - 24)
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
  const top = Math.min(rect.bottom + 10, Math.max(70, window.innerHeight - 260))
  const maxHeight = window.innerWidth <= 640 ? window.innerHeight - top - 12 : 640
  anchor.value = {
    left,
    top,
    width,
    height: Math.max(180, Math.min(maxHeight, window.innerHeight - top - 16)),
  }
  open.value = true
  nextTick(() => {
    window.requestAnimationFrame(() => searchInput.value?.focus())
  })
}

function closeMenu(restoreFocus = false): void {
  if (!open.value) return
  open.value = false
  query.value = ''
  if (restoreFocus) toggleButton.value?.focus()
}

function toggleItem(item: StickerArt): void {
  if (isTearing(item.id)) return
  if (onScreenIds.value.has(item.id)) remove(item.id)
  else spawn(item.id)
}

function onToggleClick(): void {
  if (Date.now() < suppressClickUntil) return
  toggleStickers()
}

/** 触屏没有右键：长按兔子卡片同样打开贴纸盒。 */
function startPress(event: PointerEvent): void {
  if (event.pointerType === 'mouse') return
  window.clearTimeout(pressTimer)
  pressTimer = window.setTimeout(() => {
    pressTimer = 0
    suppressClickUntil = Date.now() + 600
    openMenu()
  }, 460)
}

function endPress(): void {
  window.clearTimeout(pressTimer)
  pressTimer = 0
}

function cancelPress(): void {
  window.clearTimeout(pressTimer)
  pressTimer = 0
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return
  const target = event.target as Node | null
  if (!target) return
  if (menu.value?.contains(target)) return
  if (toggleButton.value?.contains(target)) return
  closeMenu()
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (!open.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeMenu(true)
    return
  }

  // 抽屉打开时方向键留给列表 / 搜索框，不要翻动后面的书页
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    const target = event.target as HTMLElement | null
    if (target?.tagName !== 'INPUT') event.stopPropagation()
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown, true)
  cancelPress()
})
</script>

<template>
  <button
    ref="toggleButton"
    class="sticker-toggle"
    type="button"
    role="switch"
    :aria-checked="stickersEnabled"
    :aria-label="stickersEnabled ? '隐藏贴纸' : '显示贴纸'"
    :title="stickersEnabled ? '隐藏贴纸 · 右键打开贴纸盒' : '显示贴纸 · 右键打开贴纸盒'"
    aria-haspopup="dialog"
    :aria-expanded="open"
    @click="onToggleClick"
    @pointerdown="startPress"
    @pointerup="endPress"
    @pointercancel="cancelPress"
    @pointerleave="cancelPress"
    @contextmenu="openMenu"
  >
    <img class="sticker-toggle-art" :src="rabbitToggleArt" alt="" draggable="false" />
  </button>

  <Teleport to="body">
    <Transition name="sticker-drawer">
      <section
        v-if="open"
        ref="menu"
        class="sticker-drawer"
        role="dialog"
        aria-modal="false"
        aria-label="贴纸盒"
        :style="{
          left: `${anchor.left}px`,
          top: `${anchor.top}px`,
          width: `${anchor.width}px`,
          height: `${anchor.height}px`,
        }"
        @contextmenu.prevent
        @wheel.stop
      >
        <header class="sticker-drawer-head">
          <div>
            <p class="sticker-drawer-kicker">STICKER DRAWER</p>
            <h2 class="sticker-drawer-title">贴纸盒</h2>
          </div>
          <span class="sticker-drawer-count">{{ onCount }} / {{ catalog.length }} 在场</span>
          <button
            class="sticker-drawer-close"
            type="button"
            aria-label="关闭贴纸盒"
            @click="closeMenu(true)"
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="m4 4 8 8M12 4l-8 8"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </header>

        <label class="sticker-drawer-search">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.1" stroke="currentColor" stroke-width="1.6" />
            <path d="m10.2 10.2 3.3 3.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
          <input
            ref="searchInput"
            v-model="query"
            type="search"
            placeholder="搜索标题、小记或关键词"
            autocomplete="off"
            spellcheck="false"
          />
          <button v-if="query" type="button" aria-label="清空搜索" @click="query = ''">×</button>
        </label>

        <div class="sticker-drawer-body">
          <template v-if="results.length">
            <section v-if="onScreenItems.length" class="sticker-drawer-group">
              <p class="sticker-drawer-group-head">
                <span>已在屏幕上</span>
                <span>{{ onScreenItems.length }}</span>
              </p>
              <ul>
                <li v-for="item in onScreenItems" :key="item.id">
                  <button
                    class="sticker-drawer-item is-on"
                    :class="{ 'is-tearing': isTearing(item.id) }"
                    type="button"
                    :aria-pressed="true"
                    :disabled="isTearing(item.id)"
                    @click="toggleItem(item)"
                  >
                    <span class="sticker-drawer-thumb">
                      <img v-if="item.image" :src="item.image" alt="" draggable="false" />
                      <span v-else class="sticker-drawer-svg" v-html="item.svg" />
                    </span>
                    <span class="sticker-drawer-meta">
                      <span class="sticker-drawer-label">{{ item.label }}</span>
                      <span class="sticker-drawer-latin">{{ item.latin }}</span>
                    </span>
                    <span class="sticker-drawer-action">
                      {{ isTearing(item.id) ? '撕除中…' : '点击撕下' }}
                    </span>
                  </button>
                </li>
              </ul>
            </section>

            <section v-if="offScreenItems.length" class="sticker-drawer-group">
              <p class="sticker-drawer-group-head">
                <span>在贴纸盒里</span>
                <span>{{ offScreenItems.length }}</span>
              </p>
              <ul>
                <li v-for="item in offScreenItems" :key="item.id">
                  <button
                    class="sticker-drawer-item"
                    type="button"
                    :aria-pressed="false"
                    @click="toggleItem(item)"
                  >
                    <span class="sticker-drawer-thumb is-off">
                      <img v-if="item.image" :src="item.image" alt="" draggable="false" />
                      <span v-else class="sticker-drawer-svg" v-html="item.svg" />
                    </span>
                    <span class="sticker-drawer-meta">
                      <span class="sticker-drawer-label">{{ item.label }}</span>
                      <span class="sticker-drawer-latin">{{ item.latin }}</span>
                    </span>
                    <span class="sticker-drawer-action">点击贴上</span>
                  </button>
                </li>
              </ul>
            </section>
          </template>

          <p v-else class="sticker-drawer-empty">
            没找到「{{ query.trim() }}」相关贴纸，换个关键词试试。
          </p>
        </div>

        <footer class="sticker-drawer-foot">
          <button type="button" @click="spawnAll">全部贴上</button>
          <button type="button" @click="removeAll">全部撕下</button>
          <button type="button" class="is-ghost" @click="resetScene">恢复默认</button>
          <span class="sticker-drawer-tip">右键兔子打开这个盒子</span>
        </footer>
      </section>
    </Transition>
  </Teleport>
</template>
