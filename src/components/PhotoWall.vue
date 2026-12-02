<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import SectionHead from '@/components/SectionHead.vue'
import { photos } from '@/utils/profile'
import type { PhotoEntry } from '@/types/site'

interface WallPhoto {
  key: string
  src: string
  caption: string
  alt: string
  dateLabel: string
  monthKey: string
  monthLabel: string
  stamp: number
  ratio: number
  width: number | null
  height: number | null
  filteredIndex: number
}

interface PlaceholderTile {
  caption: string
  ratio: number
  tone: number
}

const GAP = 14

const fallbackTiles: PlaceholderTile[] = [
  { caption: '起飞前的十分钟', ratio: 1.28, tone: 0 },
  { caption: '正射影像的另一种看法', ratio: 0.76, tone: 1 },
  { caption: '山里没有信号', ratio: 1.42, tone: 2 },
  { caption: '加班到路灯亮', ratio: 0.7, tone: 3 },
  { caption: '早餐是唯一准时的会议', ratio: 1.18, tone: 4 },
  { caption: '某个周五的黄昏', ratio: 0.82, tone: 5 },
  { caption: '跑完五公里的自拍', ratio: 1.05, tone: 6 },
  { caption: '机库里的安静时刻', ratio: 1.5, tone: 7 },
]

function dateInfo(entry: PhotoEntry): {
  dateLabel: string
  monthKey: string
  monthLabel: string
  stamp: number
} | null {
  let raw = String(entry.createdAt ?? '')
  if (!raw) {
    const fileMatch = String(entry.src ?? '').match(/(\d{4})-(\d{2})-(\d{2})/)
    if (fileMatch) raw = fileMatch[0]
  }
  const matched = raw.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (!matched) return null

  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  if (!year || !month || !day) return null

  return {
    dateLabel: `${matched[1]}.${matched[2]}.${matched[3]}`,
    monthKey: `${matched[1]}-${matched[2]}`,
    monthLabel: `${year} 年 ${month} 月`,
    stamp: Date.UTC(year, month - 1, day),
  }
}

const entries = computed<WallPhoto[]>(() =>
  photos
    .filter(entry => Boolean(entry.src))
    .map(entry => {
      const info = dateInfo(entry)
      const width = Number(entry.width) || null
      const height = Number(entry.height) || null
      const rawRatio = width && height ? width / height : 1.2
      return {
        key: `${entry.src}-${entry.caption}`,
        src: String(entry.src),
        caption: entry.caption || '',
        alt: entry.alt || entry.caption || '照片墙照片',
        dateLabel: info?.dateLabel ?? '',
        monthKey: info?.monthKey ?? '',
        monthLabel: info?.monthLabel ?? '',
        stamp: info?.stamp ?? 0,
        ratio: Math.min(2, Math.max(0.55, rawRatio)),
        width,
        height,
        filteredIndex: 0,
      }
    })
    .sort((a, b) => b.stamp - a.stamp || a.caption.localeCompare(b.caption, 'zh-CN')),
)

const query = ref('')
const activeMonth = ref('all')
const wallRef = ref<HTMLElement | null>(null)
const wallWidth = ref(0)

const monthOptions = computed(() => {
  const months = new Map<string, string>()
  for (const entry of entries.value) {
    if (entry.monthKey) months.set(entry.monthKey, entry.monthLabel)
  }
  return [...months.entries()].sort((a, b) => b[0].localeCompare(a[0]))
})

const filtered = computed<WallPhoto[]>(() => {
  const keyword = query.value.trim().toLowerCase()
  return entries.value
    .filter(entry => {
      if (activeMonth.value !== 'all' && entry.monthKey !== activeMonth.value) return false
      if (!keyword) return true
      return [entry.caption, entry.alt, entry.dateLabel, entry.monthKey, entry.monthLabel, entry.src]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    })
    .map((entry, index) => ({ ...entry, filteredIndex: index }))
})

const hasFilter = computed(() => Boolean(query.value.trim()) || activeMonth.value !== 'all')

const columnCount = computed(() => {
  if (wallWidth.value >= 1220) return 4
  if (wallWidth.value >= 860) return 3
  return 2
})

const columnWidth = computed(
  () => Math.max(120, (wallWidth.value - GAP * (columnCount.value - 1)) / columnCount.value),
)

function packColumns<T extends { ratio: number }>(items: T[], count: number, width: number): T[][] {
  const buckets: T[][] = Array.from({ length: count }, () => [])
  const heights = new Array<number>(count).fill(0)

  for (const item of items) {
    let target = 0
    for (let index = 1; index < count; index += 1) {
      if ((heights[index] ?? 0) < (heights[target] ?? 0)) target = index
    }
    buckets[target]?.push(item)
    heights[target] = (heights[target] ?? 0) + width / item.ratio + 68
  }
  return buckets
}

const columns = computed(() =>
  packColumns(filtered.value, columnCount.value, columnWidth.value),
)

const placeholderColumns = computed(() =>
  packColumns(fallbackTiles, columnCount.value, columnWidth.value),
)

function measure(): void {
  wallWidth.value = wallRef.value?.clientWidth ?? window.innerWidth
}

/* ---------------- 大图灯箱 ---------------- */

const activeIndex = ref<number | null>(null)
const imageLoaded = ref(false)
const lightboxEl = ref<HTMLElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const isFullscreen = ref(false)
let lastFocus: HTMLElement | null = null
let touchStartX = 0
let touchStartY = 0

const activePhoto = computed(() =>
  activeIndex.value === null ? null : (filtered.value[activeIndex.value] ?? null),
)

function preload(index: number): void {
  const total = filtered.value.length
  if (!total) return
  for (const offset of [-1, 0, 1]) {
    const photo = filtered.value[(index + offset + total) % total]
    if (!photo) continue
    const image = new Image()
    image.src = photo.src
  }
}

function openPhoto(index: number): void {
  lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  imageLoaded.value = false
  activeIndex.value = index
  document.documentElement.classList.add('photo-lightbox-open')
  preload(index)
  nextTick(() => {
    closeButton.value?.focus()
    measure()
  })
}

function closePhoto(): void {
  if (activeIndex.value === null) return
  activeIndex.value = null
  imageLoaded.value = false
  document.documentElement.classList.remove('photo-lightbox-open')
  lastFocus?.focus?.()
  lastFocus = null
}

function stepPhoto(delta: number): void {
  const total = filtered.value.length
  if (!total || activeIndex.value === null) return
  activeIndex.value = (activeIndex.value + delta + total) % total
  imageLoaded.value = false
  preload(activeIndex.value)
}

function onImageError(): void {
  imageLoaded.value = true
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (activeIndex.value === null) return

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closePhoto()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    event.stopPropagation()
    stepPhoto(1)
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    event.stopPropagation()
    stepPhoto(-1)
  }
}

function onLightboxWheel(event: WheelEvent): void {
  event.preventDefault()
  event.stopPropagation()
}

function onTouchStart(event: TouchEvent): void {
  event.stopPropagation()
  const touch = event.touches[0]
  if (!touch) return
  touchStartX = touch.clientX
  touchStartY = touch.clientY
}

function onTouchEnd(event: TouchEvent): void {
  event.stopPropagation()
  const touch = event.changedTouches[0]
  if (!touch) return
  const dx = touch.clientX - touchStartX
  const dy = touch.clientY - touchStartY
  if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    stepPhoto(dx < 0 ? 1 : -1)
  }
}

function onCardKeydown(event: KeyboardEvent, index: number): void {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  openPhoto(index)
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await lightboxEl.value?.requestFullscreen()
  } catch {
    // 浏览器拒绝全屏（权限或环境限制）时保持原样
  }
}

function onFullscreenChange(): void {
  isFullscreen.value = Boolean(document.fullscreenElement)
}

function clearFilters(): void {
  query.value = ''
  activeMonth.value = 'all'
}

function onResize(): void {
  measure()
}

onMounted(() => {
  measure()
  window.addEventListener('resize', onResize, { passive: true })
  window.addEventListener('keydown', onWindowKeydown, true)
  document.addEventListener('fullscreenchange', onFullscreenChange)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onWindowKeydown, true)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.documentElement.classList.remove('photo-lightbox-open')
})
</script>

<template>
  <section class="section photo-wall-section relative px-[var(--pad)] py-[clamp(70px,11vw,140px)]">
    <SectionHead num="03" title="照片墙">
      <template #hint>
        {{ entries.length ? `${entries.length} 张照片 · 点击看大图` : '在内容工作台上传照片' }}
      </template>
    </SectionHead>

    <div v-if="entries.length" class="photo-wall-toolbar">
      <label class="photo-search">
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="8.6" cy="8.6" r="5.3" stroke="currentColor" stroke-width="1.6" />
          <path d="m12.7 12.7 4.1 4.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
        <input
          v-model="query"
          type="search"
          placeholder="搜索照片说明或日期，例如 2026-11"
          autocomplete="off"
          spellcheck="false"
          aria-label="搜索照片"
        />
        <button v-if="query" type="button" aria-label="清空搜索" @click="query = ''">×</button>
      </label>

      <label v-if="monthOptions.length" class="photo-month-filter">
        <span class="sr-only">按上传月份筛选</span>
        <select v-model="activeMonth">
          <option value="all">全部时间</option>
          <option v-for="option in monthOptions" :key="option[0]" :value="option[0]">{{ option[1] }}</option>
        </select>
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="m4.5 6 3.5 3.5L11.5 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </svg>
      </label>

      <button v-if="hasFilter" class="photo-clear" type="button" @click="clearFilters">
        清除筛选
      </button>

      <span class="photo-count">
        {{ filtered.length === entries.length ? `${entries.length} 张` : `${filtered.length} / ${entries.length} 张` }}
      </span>
    </div>

    <div
      v-if="entries.length"
      ref="wallRef"
      class="photo-wall"
      :style="{ '--photo-cols': columnCount }"
    >
      <div v-for="(column, columnIndex) in columns" :key="columnIndex" class="photo-column">
        <figure
          v-for="photo in column"
          :key="photo.key"
          class="photo-card"
          role="button"
          tabindex="0"
          :aria-label="`查看大图：${photo.caption || '未命名照片'}`"
          :style="{ '--photo-ratio': photo.ratio, '--photo-delay': `${photo.filteredIndex * 35}ms` }"
          @click="openPhoto(photo.filteredIndex)"
          @keydown="onCardKeydown($event, photo.filteredIndex)"
        >
          <div class="photo-frame">
            <img
              :src="photo.src"
              :alt="photo.alt"
              loading="lazy"
              decoding="async"
              draggable="false"
            />
            <span v-if="photo.dateLabel" class="photo-date-chip">{{ photo.dateLabel }}</span>
            <span class="photo-zoom" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="none">
                <circle cx="8.6" cy="8.6" r="5.3" stroke="currentColor" stroke-width="1.7" />
                <path d="m12.7 12.7 4.1 4.1M8.6 6.3v4.6M6.3 8.6h4.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
              </svg>
            </span>
          </div>
          <figcaption>
            <span class="photo-caption">{{ photo.caption || '未命名的照片' }}</span>
            <span class="photo-month">{{ photo.monthLabel || '时间待补' }}</span>
          </figcaption>
        </figure>
      </div>
    </div>

    <div v-else ref="wallRef" class="photo-wall is-placeholder" :style="{ '--photo-cols': columnCount }">
      <div v-for="(column, columnIndex) in placeholderColumns" :key="columnIndex" class="photo-column">
        <figure
          v-for="tile in column"
          :key="tile.caption"
          class="photo-card is-placeholder"
          :style="{ '--photo-ratio': tile.ratio }"
        >
          <div class="photo-frame" :class="`tone-${tile.tone}`" />
          <figcaption>
            <span class="photo-caption">{{ tile.caption }}</span>
            <span class="photo-month">等待第一张照片</span>
          </figcaption>
        </figure>
      </div>
    </div>

    <p v-if="entries.length && !filtered.length" class="photo-wall-empty">
      没有找到匹配的照片。
      <button type="button" @click="clearFilters">清除筛选</button>
    </p>
  </section>

  <Teleport to="body">
    <Transition name="photo-lightbox">
      <div
        v-if="activePhoto"
        ref="lightboxEl"
        class="photo-lightbox"
        role="dialog"
        aria-modal="true"
        :aria-label="`照片大图：${activePhoto.caption || '未命名照片'}`"
        @wheel="onLightboxWheel"
        @touchstart="onTouchStart"
        @touchend="onTouchEnd"
        @click.self="closePhoto"
      >
        <header class="photo-lightbox-head">
          <span class="photo-lightbox-kicker">PHOTO WALL</span>
          <div class="photo-lightbox-actions">
            <button type="button" :aria-label="isFullscreen ? '退出全屏' : '全屏查看'" @click.stop="toggleFullscreen">
              <svg v-if="isFullscreen" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M8 4v4H4M12 4v4h4M8 16v-4H4M12 16v-4h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              </svg>
              <svg v-else viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M7.5 3.5H4v3.5M12.5 3.5H16v3.5M7.5 16.5H4V13M12.5 16.5H16V13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              </svg>
            </button>
            <button
              ref="closeButton"
              type="button"
              aria-label="关闭大图"
              @click.stop="closePhoto"
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </header>

        <div class="photo-lightbox-body">
          <button
            v-if="filtered.length > 1"
            class="photo-lightbox-side is-prev"
            type="button"
            aria-label="上一张"
            @click.stop="stepPhoto(-1)"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m14.5 6-6 6 6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>

          <div class="photo-lightbox-stage" @click.self="closePhoto">
            <span v-if="!imageLoaded" class="photo-lightbox-loading" aria-label="正在加载" />
            <img
              :key="activePhoto.src"
              :src="activePhoto.src"
              :alt="activePhoto.alt"
              :class="{ 'is-loaded': imageLoaded }"
              draggable="false"
              @load="imageLoaded = true"
              @error="onImageError"
              @click.stop
            />
          </div>

          <button
            v-if="filtered.length > 1"
            class="photo-lightbox-side is-next"
            type="button"
            aria-label="下一张"
            @click.stop="stepPhoto(1)"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m9.5 6 6 6-6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>

        <footer class="photo-lightbox-caption">
          <div class="photo-lightbox-text">
            <p class="photo-lightbox-title">{{ activePhoto.caption || '未命名的照片' }}</p>
            <p class="photo-lightbox-meta">
              <span v-if="activePhoto.dateLabel">上传于 {{ activePhoto.dateLabel }}</span>
              <span v-if="activePhoto.width && activePhoto.height">
                {{ activePhoto.width }} × {{ activePhoto.height }}
              </span>
              <span>{{ (activeIndex ?? 0) + 1 }} / {{ filtered.length }}</span>
            </p>
          </div>
          <span class="photo-lightbox-hint">← → 切换 · Esc 关闭 · 点击空白处退出</span>
        </footer>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.photo-wall-section {
  position: relative;
}

/* ---------------- 工具栏 ---------------- */
.photo-wall-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: clamp(18px, 3vw, 30px);
}

.photo-search {
  display: flex;
  align-items: center;
  gap: 9px;
  flex: 1 1 260px;
  max-width: 400px;
  height: 40px;
  padding: 0 13px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: var(--overlay-soft);
  transition:
    border-color 0.25s,
    background 0.25s,
    box-shadow 0.25s;
}

.photo-search:focus-within {
  border-color: rgba(var(--orange-rgb), 0.6);
  background: var(--bg-soft);
  box-shadow: 0 0 0 4px rgba(var(--orange-rgb), 0.07);
}

.photo-search svg {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--ink-3);
}

.photo-search input {
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--ink);
  font-family: inherit;
  font-size: 12.5px;
}

.photo-search input::placeholder {
  color: var(--ink-3);
}

.photo-search input::-webkit-search-cancel-button {
  display: none;
}

.photo-search button {
  flex: none;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.photo-search button:hover {
  color: var(--orange);
}

.photo-month-filter {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.photo-month-filter select {
  height: 40px;
  padding: 0 34px 0 15px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  outline: 0;
  background: var(--overlay-soft);
  color: var(--ink-2);
  font-family: inherit;
  font-size: 12px;
  letter-spacing: 0.02em;
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  transition:
    border-color 0.25s,
    background 0.25s;
}

.photo-month-filter select:hover,
.photo-month-filter select:focus-visible {
  border-color: rgba(var(--orange-rgb), 0.5);
  background: var(--bg-soft);
}

.photo-month-filter svg {
  position: absolute;
  right: 13px;
  width: 13px;
  height: 13px;
  color: var(--ink-3);
  pointer-events: none;
}

.photo-clear {
  padding: 5px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: transparent;
  color: var(--ink-3);
  font-family: inherit;
  font-size: 10.5px;
  cursor: pointer;
  transition:
    color 0.2s,
    border-color 0.2s;
}

.photo-clear:hover {
  border-color: var(--orange);
  color: var(--orange);
}

.photo-count {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  color: var(--ink-3);
  white-space: nowrap;
}

/* ---------------- 瀑布流 ---------------- */
.photo-wall {
  display: grid;
  grid-template-columns: repeat(var(--photo-cols, 4), minmax(0, 1fr));
  gap: 14px;
  align-items: start;
}

.photo-column {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 14px;
}

.photo-card {
  position: relative;
  margin: 0;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: 16px;
  background: var(--bg-soft);
  cursor: zoom-in;
  animation: photo-in 0.6s var(--ease) both;
  animation-delay: var(--photo-delay, 0ms);
  transition:
    transform 0.4s var(--ease),
    border-color 0.3s,
    box-shadow 0.4s var(--ease);
}

.photo-card:hover {
  border-color: rgba(var(--orange-rgb), 0.35);
  transform: translateY(-4px);
  box-shadow: 0 24px 54px var(--shadow-sheet);
}

.photo-card:focus-visible {
  outline: 2px solid var(--orange);
  outline-offset: 3px;
}

.photo-frame {
  position: relative;
  aspect-ratio: var(--photo-ratio, 1.33);
  overflow: hidden;
  background:
    radial-gradient(circle at 30% 20%, rgba(var(--orange-rgb), 0.08), transparent 55%),
    var(--bg-hover);
}

.photo-frame img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition:
    transform 0.75s var(--ease),
    filter 0.4s;
}

.photo-card:hover .photo-frame img {
  transform: scale(1.045);
}

.photo-frame::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.22), transparent 42%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.35s;
}

.photo-card:hover .photo-frame::after {
  opacity: 1;
}

.photo-date-chip {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 1;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(8, 8, 10, 0.5);
  color: #f6f1e8;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  opacity: 0;
  transform: translateY(-4px);
  transition:
    opacity 0.3s,
    transform 0.3s var(--ease);
}

.photo-card:hover .photo-date-chip,
.photo-card:focus-visible .photo-date-chip {
  opacity: 1;
  transform: none;
}

.photo-zoom {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: rgba(8, 8, 10, 0.55);
  color: #f8f3ea;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  opacity: 0;
  transform: translateY(6px) scale(0.9);
  transition:
    opacity 0.3s,
    transform 0.32s var(--ease);
}

.photo-card:hover .photo-zoom,
.photo-card:focus-visible .photo-zoom {
  opacity: 1;
  transform: none;
}

.photo-zoom svg {
  width: 15px;
  height: 15px;
}

.photo-card figcaption {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 13px 12px;
}

.photo-caption {
  overflow: hidden;
  color: var(--ink);
  font-size: 12.5px;
  letter-spacing: 0.01em;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.photo-month {
  flex: none;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  color: var(--ink-3);
  white-space: nowrap;
}

.photo-card.is-placeholder {
  cursor: default;
}

.photo-card.is-placeholder:hover {
  transform: none;
  border-color: var(--line-soft);
  box-shadow: none;
}

.photo-card.is-placeholder .photo-frame {
  filter: saturate(0.8);
}

.photo-card.is-placeholder .photo-frame::after {
  opacity: 0.55;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='90' height='90'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='90' height='90' filter='url(%23n)' opacity='.5'/%3E%3C/svg%3E");
  mix-blend-mode: overlay;
  opacity: 0.14;
}

/* 占位渐变属于图片素材，不算主题色 */
.tone-0 {
  background: linear-gradient(150deg, #2b3a4a 0%, #ea580c 130%);
}
.tone-1 {
  background: linear-gradient(40deg, #1d2b3a, #2563eb 150%);
}
.tone-2 {
  background: linear-gradient(210deg, #3a2b22, #8a4a1e 160%);
}
.tone-3 {
  background: linear-gradient(120deg, #22242a, #4a3a55 150%);
}
.tone-4 {
  background: linear-gradient(20deg, #2a2a24, #6b5a2a 150%);
}
.tone-5 {
  background: linear-gradient(160deg, #20242c, #7a3a2a 160%);
}
.tone-6 {
  background: linear-gradient(80deg, #1c2a26, #2a5a4a 150%);
}
.tone-7 {
  background: linear-gradient(200deg, #241f2a, #3a2a4a 150%);
}

.photo-wall.is-placeholder .photo-caption {
  color: var(--ink-2);
}

.photo-wall-empty {
  padding: 40px 0 10px;
  color: var(--ink-3);
  font-size: 13px;
  text-align: center;
}

.photo-wall-empty button {
  margin-left: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--orange);
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

@keyframes photo-in {
  from {
    opacity: 0;
    transform: translateY(14px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

/* ---------------- 大图灯箱：固定深色，两套主题一致 ---------------- */
.photo-lightbox {
  position: fixed;
  inset: 0;
  z-index: 952;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  background:
    radial-gradient(90% 70% at 50% 30%, rgba(38, 30, 24, 0.5), transparent 65%),
    rgba(6, 6, 9, 0.92);
  backdrop-filter: blur(18px) saturate(0.9);
  -webkit-backdrop-filter: blur(18px) saturate(0.9);
  color: #f2efe9;
  overflow: hidden;
}

.photo-lightbox:fullscreen {
  background: #050507;
}

.photo-lightbox-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px clamp(16px, 3vw, 34px);
}

.photo-lightbox-kicker {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.34em;
  color: rgba(242, 239, 233, 0.45);
}

.photo-lightbox-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.photo-lightbox-actions button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.04);
  color: rgba(242, 239, 233, 0.78);
  cursor: pointer;
  transition:
    background 0.2s,
    border-color 0.2s,
    color 0.2s,
    transform 0.25s var(--ease);
}

.photo-lightbox-actions button:hover {
  border-color: #ea580c;
  background: #ea580c;
  color: #fff;
}

.photo-lightbox-actions button:last-child:hover {
  transform: rotate(90deg);
}

.photo-lightbox-actions button:focus-visible,
.photo-lightbox-side:focus-visible {
  outline: 2px solid #ea580c;
  outline-offset: 2px;
}

.photo-lightbox-actions svg {
  width: 15px;
  height: 15px;
}

.photo-lightbox-body {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 0 clamp(10px, 4vw, 72px);
}

.photo-lightbox-stage {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.photo-lightbox-stage img {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: calc(100svh - 202px);
  border-radius: 8px;
  opacity: 0;
  transform: scale(0.985);
  box-shadow: 0 36px 100px rgba(0, 0, 0, 0.6);
  user-select: none;
  -webkit-user-drag: none;
  transition:
    opacity 0.35s ease,
    transform 0.5s var(--ease);
}

.photo-lightbox-stage img.is-loaded {
  opacity: 1;
  transform: none;
}

.photo-lightbox-loading {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 30px;
  height: 30px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-top-color: #ea580c;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  animation: photo-spin 0.9s linear infinite;
}

@keyframes photo-spin {
  to {
    transform: translate(-50%, -50%) rotate(360deg);
  }
}

.photo-lightbox-side {
  position: absolute;
  top: 50%;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 50%;
  background: rgba(12, 12, 16, 0.55);
  color: rgba(255, 255, 255, 0.86);
  cursor: pointer;
  transform: translateY(-50%);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  transition:
    background 0.2s,
    border-color 0.2s,
    color 0.2s,
    transform 0.25s var(--ease);
}

.photo-lightbox-side:hover {
  border-color: #ea580c;
  background: #ea580c;
  color: #fff;
}

.photo-lightbox-side.is-prev {
  left: clamp(8px, 1.8vw, 26px);
}

.photo-lightbox-side.is-next {
  right: clamp(8px, 1.8vw, 26px);
}

.photo-lightbox-side svg {
  width: 20px;
  height: 20px;
}

.photo-lightbox-caption {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding: 14px clamp(18px, 4vw, 64px) 22px;
  background: linear-gradient(to top, rgba(6, 6, 9, 0.94), transparent);
}

.photo-lightbox-text {
  min-width: 0;
}

.photo-lightbox-title {
  overflow: hidden;
  font-size: 16px;
  font-weight: 500;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.photo-lightbox-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-top: 5px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: rgba(242, 239, 233, 0.48);
}

.photo-lightbox-hint {
  flex: none;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.06em;
  color: rgba(242, 239, 233, 0.32);
  white-space: nowrap;
}

.photo-lightbox-enter-active {
  transition: opacity 0.28s ease;
}

.photo-lightbox-leave-active {
  transition: opacity 0.2s ease;
}

.photo-lightbox-enter-from,
.photo-lightbox-leave-to {
  opacity: 0;
}

@media (max-width: 760px) {
  .photo-wall-toolbar {
    gap: 8px;
  }

  .photo-search {
    max-width: none;
    flex-basis: 100%;
  }

  .photo-count {
    margin-left: 0;
  }

  .photo-lightbox-hint {
    display: none;
  }

  .photo-lightbox-stage img {
    max-height: calc(100svh - 186px);
  }

  .photo-lightbox-side {
    top: auto;
    bottom: 92px;
    width: 40px;
    height: 40px;
    transform: none;
  }

  .photo-lightbox-side.is-prev {
    left: 14px;
  }

  .photo-lightbox-side.is-next {
    right: 14px;
  }

  .photo-lightbox-caption {
    padding-bottom: 18px;
  }
}

@media (max-width: 640px) {
  .photo-card figcaption {
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    padding: 9px 10px 10px;
  }

  .photo-caption {
    font-size: 12px;
  }

  .photo-month {
    font-size: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .photo-card,
  .photo-lightbox-stage img,
  .photo-lightbox-loading {
    animation: none;
    transition-duration: 1ms;
  }
}
</style>
