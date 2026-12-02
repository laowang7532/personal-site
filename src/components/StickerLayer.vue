<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDeck } from '@/composables/useDeck'
import { useMusic } from '@/composables/useMusic'
import { useStickerScene, type SceneView } from '@/composables/useStickerScene'
import {
  decorDefs,
  musicSticker,
  stickersEnabled as enabled,
  useStickerDrag,
  type StickerArt,
  type StickerDef,
} from '@/composables/useStickers'

const drag = useStickerDrag()
const { activeId } = useDeck()
const { onScreen, tearing, isTearing, isBursting, updatePosition, finishTear } =
  useStickerScene()
const { playing: musicPlaying, playerVisible: musicPlayerVisible, togglePlayer } = useMusic()

const layer = ref<HTMLElement | null>(null)

const preview = ref<{ art: StickerArt } | null>(null)
const previewPinned = ref(false)
const flipped = ref(false)
let closeTimer = 0
let suppressHoverUntil = 0

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const hoverCapable = window.matchMedia('(hover: hover) and (pointer: fine)').matches

let wiggleTimer = 0

/* 翻到背面时，小记逐字出现，模拟手写 */
const typedCount = ref(0)
const typing = ref(false)
let typeTimer = 0

const typedDesc = computed(() =>
  Array.from(preview.value?.art.desc ?? '')
    .slice(0, typedCount.value)
    .join(''),
)

function stopTyping(): void {
  window.clearTimeout(typeTimer)
  typeTimer = 0
  typing.value = false
}

/** 逐字写出；标点后停一拍，字与字之间带一点随机间隔，更像落笔 */
function typeNext(chars: string[]): void {
  typedCount.value += 1
  if (typedCount.value >= chars.length) {
    stopTyping()
    return
  }
  const previous = chars[typedCount.value - 1] ?? ''
  const pause = /[，。！？；：]/.test(previous) ? 240 : 52 + Math.random() * 40
  typeTimer = window.setTimeout(() => typeNext(chars), pause)
}

function startTyping(): void {
  stopTyping()
  typedCount.value = 0

  const chars = Array.from(preview.value?.art.desc ?? '')
  if (!chars.length) return

  if (reduce) {
    typedCount.value = chars.length
    return
  }

  typing.value = true
  typeTimer = window.setTimeout(() => typeNext(chars), 260)
}

watch(flipped, value => {
  if (value) startTyping()
  else stopTyping()
})

function managedStyle(view: SceneView, index: number): Record<string, string> {
  return {
    '--sticker-size': `${view.size}px`,
    '--sticker-rot': `${view.rot}deg`,
    left: `calc(${(view.x * 100).toFixed(3)}% - ${(view.x * view.size).toFixed(2)}px)`,
    top: `calc(${(view.y * 100).toFixed(3)}% - ${(view.y * view.size).toFixed(2)}px)`,
    '--sticker-delay': `${index * 70}ms`,
  }
}

function musicStyle(): Record<string, string> {
  return {
    '--sticker-size': `${musicSticker.size}px`,
    '--sticker-rot': `${musicSticker.rot}deg`,
  }
}

function decorStyle(def: StickerDef, index: number): Record<string, string | number | undefined> {
  const style: Record<string, string | number | undefined> = {
    transform: `rotate(${def.rot}deg)`,
    '--sticker-delay': `${index * 70}ms`,
  }

  if (def.left) style['--sticker-left'] = def.left
  if (def.right) style['--sticker-right'] = def.right
  if (def.top) style['--sticker-top'] = def.top
  if (def.bottom) style['--sticker-bottom'] = def.bottom
  if (def.size) style['--sticker-size'] = `${def.size}px`

  return style
}

function startManaged(event: PointerEvent, view: SceneView): void {
  drag.start(event, { rot: view.rot }, { onEnd: result => updatePosition(view.itemId, result) })
}

function startMusic(event: PointerEvent): void {
  drag.start(event, { rot: musicSticker.rot }, { onTap: togglePlayer })
}

function onMusicKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  togglePlayer()
}

function onTearEnd(event: AnimationEvent, itemId: string): void {
  if (event.animationName !== 'sticker-tear') return
  finishTear(itemId)
}

function resetTilt(element: HTMLElement | null): void {
  if (!element) return
  element.style.setProperty('--tilt-x', '0deg')
  element.style.setProperty('--tilt-y', '0deg')
  element.style.setProperty('--glow-x', '50%')
  element.style.setProperty('--glow-y', '30%')
}

function setPreview(art: StickerArt): void {
  if (preview.value?.art.id !== art.id) {
    flipped.value = false
    resetTilt(card.value)
  }
  preview.value = { art }
}

function openPreview(art: StickerArt): void {
  window.clearTimeout(closeTimer)
  setPreview(art)
  previewPinned.value = true
}

function hoverPreview(art: StickerArt): void {
  // 刚按 Esc / 关闭按钮收起时，不要让仍停在按钮上的鼠标立刻又弹出来
  if (performance.now() < suppressHoverUntil) return
  window.clearTimeout(closeTimer)
  setPreview(art)
}

function keepPreview(): void {
  window.clearTimeout(closeTimer)
}

function scheduleHide(): void {
  if (previewPinned.value) return
  window.clearTimeout(closeTimer)
  closeTimer = window.setTimeout(() => {
    preview.value = null
  }, 200)
}

function closePreview(): void {
  window.clearTimeout(closeTimer)
  previewPinned.value = false
  preview.value = null
  flipped.value = false
  suppressHoverUntil = performance.now() + 400
}

function flipPreview(): void {
  flipped.value = !flipped.value
}

const card = ref<HTMLElement | null>(null)

function onCardMove(event: PointerEvent): void {
  if (!hoverCapable) return
  const element = event.currentTarget as HTMLElement
  const rect = element.getBoundingClientRect()
  if (!rect.width || !rect.height) return

  const x = (event.clientX - rect.left) / rect.width - 0.5
  const y = (event.clientY - rect.top) / rect.height - 0.5

  element.style.setProperty('--tilt-y', `${(x * 16).toFixed(2)}deg`)
  element.style.setProperty('--tilt-x', `${(-y * 10).toFixed(2)}deg`)
  element.style.setProperty('--glow-x', `${((x + 0.5) * 100).toFixed(1)}%`)
  element.style.setProperty('--glow-y', `${((y + 0.5) * 100).toFixed(1)}%`)
}

function onCardLeave(event: MouseEvent): void {
  resetTilt(event.currentTarget as HTMLElement)
  scheduleHide()
}

function wiggleTick(): void {
  const nodes = layer.value?.querySelectorAll<HTMLElement>('.sticker')
  if (!nodes?.length) return

  const target = nodes[Math.floor(Math.random() * nodes.length)]
  if (!target || target.classList.contains('dragging') || target.classList.contains('is-tearing')) {
    return
  }

  target.classList.add('wiggle')
  window.setTimeout(() => target.classList.remove('wiggle'), 650)
}

function onKeydown(event: KeyboardEvent): void {
  if (!preview.value) return

  if (event.key === 'Escape') {
    closePreview()
    return
  }
  // 预览打开时别让左右方向键翻动后面的页面
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation()
}

watch(enabled, value => {
  if (!value) {
    drag.cancel()
    closePreview()
  }
})

// 贴纸被撕掉或收进抽屉时，预览卡也要一起收起
watch(tearing, ids => {
  if (preview.value && ids.includes(preview.value.art.id)) closePreview()
})

watch(
  () => onScreen.value.map(entry => entry.itemId),
  ids => {
    if (preview.value && !ids.includes(preview.value.art.id)) closePreview()
  },
)

onMounted(() => {
  if (!reduce) wiggleTimer = window.setInterval(wiggleTick, 4200)
  document.addEventListener('keydown', onKeydown, true)
})

onBeforeUnmount(() => {
  window.clearInterval(wiggleTimer)
  window.clearTimeout(closeTimer)
  stopTyping()
  document.removeEventListener('keydown', onKeydown, true)
})
</script>

<template>
  <div
    v-show="enabled"
    ref="layer"
    class="stickers"
    :class="{ 'is-photos-page': activeId === 'photos' }"
  >
    <div
      v-for="(view, index) in onScreen"
      :key="view.uid"
      class="sticker managed-sticker"
      :class="[
        view.item.category === 'rabbit' ? 'rabbit-sticker' : `is-${view.item.category}`,
        {
          'is-tearing': isTearing(view.itemId),
          'is-bursting': isBursting(view.uid),
          'is-spawned': view.spawned,
          'is-edge-right': view.x > 0.7,
        },
      ]"
      :style="managedStyle(view, index)"
      @pointerdown="startManaged($event, view)"
      @pointermove="drag.move($event)"
      @pointerup="drag.end()"
      @pointercancel="drag.end(false)"
      @animationend="onTearEnd($event, view.itemId)"
    >
      <span class="sticker-burst" aria-hidden="true" />

      <div class="sticker-inner">
        <img
          v-if="view.item.image"
          class="sticker-image"
          :src="view.item.image"
          alt=""
          draggable="false"
        />
        <span v-else class="sticker-vector" v-html="view.item.svg" />

        <span v-if="isTearing(view.itemId)" class="sticker-crease" aria-hidden="true" />

        <button
          v-if="view.item.category === 'rabbit'"
          class="sticker-peek"
          type="button"
          :aria-label="`放大预览：${view.item.label}`"
          aria-haspopup="dialog"
          :aria-expanded="preview?.art.id === view.item.id"
          @pointerdown.stop
          @click.stop="openPreview(view.item)"
          @mouseenter="hoverPreview(view.item)"
          @mouseleave="scheduleHide()"
          @focus="hoverPreview(view.item)"
          @blur="scheduleHide()"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.1" stroke="currentColor" stroke-width="1.7" />
            <path
              d="m10.2 10.2 3.3 3.3"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <span v-if="isTearing(view.itemId)" class="sticker-curl" aria-hidden="true" />
    </div>

    <div
      class="sticker music-sticker"
      :class="{ 'is-playing': musicPlaying, 'is-open': musicPlayerVisible }"
      :style="musicStyle()"
      role="button"
      tabindex="0"
      :aria-label="musicPlayerVisible ? '收起背景音乐播放器' : '打开背景音乐播放器'"
      :title="musicPlayerVisible ? '收起音乐播放器' : '打开音乐播放器'"
      @pointerdown="startMusic"
      @pointermove="drag.move($event)"
      @pointerup="drag.end()"
      @pointercancel="drag.end(false)"
      @keydown="onMusicKeydown"
    >
      <div class="sticker-inner">
        <span class="sticker-vector" v-html="musicSticker.svg" />
        <span class="music-sticker-dot" aria-hidden="true" />
      </div>
    </div>

    <div
      v-for="(def, index) in decorDefs"
      :key="`vector-${index}`"
      class="sticker decor-sticker"
      :class="[def.small ? 'small' : '', def.kind ? `is-${def.kind}` : '']"
      :style="decorStyle(def, index)"
      @pointerdown="drag.start($event, def)"
      @pointermove="drag.move($event)"
      @pointerup="drag.end()"
      @pointercancel="drag.end(false)"
    >
      <div class="sticker-inner">
        <span class="sticker-vector" v-html="def.svg" />
      </div>
    </div>
  </div>

  <Teleport to="body">
    <Transition name="preview-fade">
      <div
        v-if="preview && previewPinned"
        class="sticker-preview-scrim"
        @click="closePreview"
        @wheel.stop
      />
    </Transition>

    <Transition name="preview-fade">
      <div v-if="preview" class="sticker-preview-aura" aria-hidden="true" />
    </Transition>

    <Transition name="preview-pop">
      <figure
        v-if="preview"
        ref="card"
        class="sticker-preview-card"
        :class="{ 'is-flipped': flipped }"
        role="dialog"
        aria-modal="false"
        :aria-label="`贴纸预览：${preview.art.label}`"
        @mouseenter="keepPreview"
        @mouseleave="onCardLeave"
        @pointermove="onCardMove"
        @wheel.stop
      >
        <button
          class="sticker-preview-close"
          type="button"
          aria-label="关闭预览"
          @click.stop="closePreview"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="m4 4 8 8M12 4l-8 8"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
            />
          </svg>
        </button>

        <div class="sticker-preview-flipper">
          <div class="sticker-preview-face sticker-preview-front" :inert="flipped">
            <div class="sticker-preview-art" title="翻面看日期" @click="flipPreview">
              <img
                :src="preview.art.image"
                :alt="`手绘兔子贴纸：${preview.art.label}`"
                draggable="false"
              />
            </div>

            <div class="sticker-preview-meta">
              <span class="sticker-preview-label">{{ preview.art.label }}</span>
              <span class="sticker-preview-side">
                <span class="sticker-preview-latin">{{ preview.art.latin }}</span>
                <button
                  class="sticker-preview-flip"
                  type="button"
                  aria-label="翻到背面看日期"
                  title="翻面看日期"
                  @click.stop="flipPreview"
                >
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M13.2 5.3A5.4 5.4 0 1 0 13.5 10"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                    />
                    <path
                      d="M13 2.2v3.9h-3.9"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  <span>翻面</span>
                </button>
              </span>
            </div>
          </div>

          <div
            class="sticker-preview-face sticker-preview-back"
            :inert="!flipped"
            @click="flipPreview"
          >
            <span class="sticker-back-kicker">DRAWN ON</span>
            <span v-if="preview.art.date" class="sticker-back-date">
              {{ preview.art.date }}
            </span>
            <span v-else class="sticker-back-empty">日期待补充</span>
            <span class="sticker-back-rule" />
            <p class="sticker-back-desc">
              <span class="sr-only">{{ preview.art.desc }}</span>
              <span class="sticker-back-desc-ghost" aria-hidden="true">
                {{ preview.art.desc }}
              </span>
              <span class="sticker-back-desc-typed" aria-hidden="true"
                >{{ typedDesc }}<i v-if="typing" class="sticker-back-caret"
              /></span>
            </p>
            <span class="sticker-back-label">
              {{ preview.art.label }} · {{ preview.art.latin }}
            </span>
            <button
              class="sticker-preview-flip is-back"
              type="button"
              aria-label="翻回正面"
              @click.stop="flipPreview"
            >
              翻回正面
            </button>
            <span class="sticker-back-hint">点击卡片任意处翻回</span>
          </div>
        </div>
      </figure>
    </Transition>
  </Teleport>
</template>
