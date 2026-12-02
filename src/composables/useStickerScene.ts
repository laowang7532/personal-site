import { computed, ref, watch } from 'vue'
import {
  getStickerArt,
  pickRabbits,
  setStickersEnabled,
  stickerCatalog,
  type DragResult,
  type StickerArt,
} from '@/composables/useStickers'

/** 贴在屏幕上的贴纸：x / y 是「可用空间」的 0–1 比例，随视口缩放。 */
export interface SceneSticker {
  uid: number
  itemId: string
  x: number
  y: number
  rot: number
  /** 本次会话里从贴纸盒贴上的；由波纹负责入场，跳过首屏的错峰掉落动画 */
  spawned?: boolean
}

export interface SceneView extends SceneSticker {
  item: StickerArt
  size: number
}

const STORAGE_KEY = 'personal-site:sticker-scene'
// CSS 的撕除动画是 1250ms，这里留一点余量做兜底；正常路径由 animationend 收尾。
const TEAR_MS = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 1450

interface Anchor {
  x: number
  y: number
  rot: number
}

/** 右侧三只兔子的默认落点 */
const rabbitAnchors: Anchor[] = [
  { x: 0.95, y: 0.08, rot: -8 },
  { x: 0.975, y: 0.22, rot: 7 },
  { x: 0.94, y: 0.4, rot: -5 },
]

/** 花与爱心的默认落点：右侧留白，避开翻页导轨 */
const flowerAnchors: Record<string, Anchor> = {
  heart: { x: 0.955, y: 0.58, rot: 12 },
  rose: { x: 0.935, y: 0.7, rot: 8 },
  tulip: { x: 0.972, y: 0.85, rot: -7 },
}

let uidSeed = 1

function makeUid(): number {
  return uidSeed++
}

function narrowEdge(x: number): number {
  return window.innerWidth <= 640 ? Math.min(x, 0.86) : x
}

function defaultScene(): SceneSticker[] {
  const rabbits = pickRabbits(rabbitAnchors.length)
  const items: SceneSticker[] = rabbits.map((rabbit, index) => {
    const anchor = rabbitAnchors[index] ?? rabbitAnchors[0]
    return {
      uid: makeUid(),
      itemId: rabbit.id,
      x: narrowEdge(anchor.x),
      y: anchor.y,
      rot: anchor.rot,
    }
  })

  for (const id of ['heart', 'rose', 'tulip']) {
    const anchor = flowerAnchors[id]
    if (!anchor) continue
    items.push({
      uid: makeUid(),
      itemId: id,
      x: narrowEdge(anchor.x),
      y: anchor.y,
      rot: anchor.rot,
    })
  }

  return items
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function loadScene(): SceneSticker[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null

    const seen = new Set<string>()
    const items: SceneSticker[] = []
    for (const value of parsed) {
      if (!value || typeof value !== 'object') continue
      const entry = value as Record<string, unknown>
      const itemId = String(entry.itemId ?? '')
      if (!getStickerArt(itemId) || seen.has(itemId)) continue
      const x = Number(entry.x)
      const y = Number(entry.y)
      const rot = Number(entry.rot)
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rot)) continue
      seen.add(itemId)
      items.push({
        uid: makeUid(),
        itemId,
        x: clamp01(x),
        y: clamp01(y),
        rot,
      })
    }
    // 空数组也是合法状态：用户可能把所有贴纸都撕掉了
    return items
  } catch {
    return null
  }
}

const scene = ref<SceneSticker[]>(loadScene() ?? defaultScene())
const tearing = ref<string[]>([])
const tearTimers = new Map<string, number>()
const bursting = ref<number[]>([])
const burstTimers = new Map<number, number>()

const viewport = ref({ w: window.innerWidth, h: window.innerHeight })

function syncViewport(): void {
  viewport.value = { w: window.innerWidth, h: window.innerHeight }
}
window.addEventListener('resize', syncViewport, { passive: true })

/** 小屏把贴纸整体缩小一点，避免遮住正文 */
const sizeScale = computed(() => {
  if (viewport.value.w <= 640) return 0.8
  if (viewport.value.w <= 900) return 0.9
  return 1
})

const onScreen = computed<SceneView[]>(() =>
  scene.value.flatMap(entry => {
    const item = getStickerArt(entry.itemId)
    if (!item) return []
    return [{ ...entry, item, size: Math.round(item.size * sizeScale.value) }]
  }),
)

const onScreenIds = computed(() => new Set(onScreen.value.map(entry => entry.itemId)))

function saveScene(): void {
  try {
    const payload = scene.value.map(({ itemId, x, y, rot }) => ({ itemId, x, y, rot }))
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 隐私模式下不持久化，拖拽与撕除仍然生效
  }
}

watch(scene, saveScene, { deep: true })

function rectOf(entry: SceneView): { left: number; top: number; right: number; bottom: number } {
  const { w, h } = viewport.value
  const left = entry.x * Math.max(0, w - entry.size)
  const top = entry.y * Math.max(0, h - entry.size)
  return { left, top, right: left + entry.size, bottom: top + entry.size }
}

function overlaps(
  candidate: { left: number; top: number; right: number; bottom: number },
  others: SceneView[],
): boolean {
  const gap = 10
  return others.some(other => {
    const rect = rectOf(other)
    return (
      candidate.left < rect.right + gap &&
      candidate.right > rect.left - gap &&
      candidate.top < rect.bottom + gap &&
      candidate.bottom > rect.top - gap
    )
  })
}

/** 在安全区里随机找一个不压住其它贴纸的位置。 */
function randomSpot(size: number, others: SceneView[]): { x: number; y: number } {
  const { w, h } = viewport.value
  const minX = 10 / Math.max(1, w - size)
  const maxX = 1 - 10 / Math.max(1, w - size)
  const minY = Math.min(0.9, 84 / Math.max(1, h - size))
  const maxY = 1 - 14 / Math.max(1, h - size)

  let last = { x: minX + Math.random() * (maxX - minX), y: minY + Math.random() * (maxY - minY) }
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const x = minX + Math.random() * (maxX - minX)
    const y = minY + Math.random() * (maxY - minY)
    last = { x, y }
    const left = x * Math.max(0, w - size)
    const top = y * Math.max(0, h - size)
    const candidate = { left, top, right: left + size, bottom: top + size }
    if (!overlaps(candidate, others)) return last
  }
  return last
}

function spawn(itemId: string): boolean {
  const item = getStickerArt(itemId)
  if (!item) return false

  // 正在撕除时再点一次：把撕除取消，贴纸留在原地
  if (tearing.value.includes(itemId)) {
    cancelTear(itemId)
    return true
  }
  if (scene.value.some(entry => entry.itemId === itemId)) return false

  setStickersEnabled(true)
  const size = Math.round(item.size * sizeScale.value)
  const spot = randomSpot(size, onScreen.value)
  const entry: SceneSticker = {
    uid: makeUid(),
    itemId,
    x: spot.x,
    y: spot.y,
    rot: Number(((Math.random() - 0.5) * 22).toFixed(1)),
    spawned: true,
  }
  scene.value.push(entry)
  markBurst(entry.uid)
  return true
}

function remove(itemId: string): boolean {
  if (!scene.value.some(entry => entry.itemId === itemId)) return false
  if (tearing.value.includes(itemId)) return false

  tearing.value = [...tearing.value, itemId]
  const timer = window.setTimeout(() => {
    tearTimers.delete(itemId)
    scene.value = scene.value.filter(entry => entry.itemId !== itemId)
    tearing.value = tearing.value.filter(id => id !== itemId)
  }, TEAR_MS)
  tearTimers.set(itemId, timer)
  return true
}

function cancelTear(itemId: string): void {
  const timer = tearTimers.get(itemId)
  if (timer) window.clearTimeout(timer)
  tearTimers.delete(itemId)
  tearing.value = tearing.value.filter(id => id !== itemId)
}

function finishTear(itemId: string): void {
  const timer = tearTimers.get(itemId)
  if (timer) window.clearTimeout(timer)
  tearTimers.delete(itemId)
  scene.value = scene.value.filter(entry => entry.itemId !== itemId)
  tearing.value = tearing.value.filter(id => id !== itemId)
}

function isTearing(itemId: string): boolean {
  return tearing.value.includes(itemId)
}

/** 新贴纸落纸时的波纹只跑一次；按 uid 标记，重复贴上同一素材也会重新扩散。 */
function markBurst(uid: number): void {
  const previous = burstTimers.get(uid)
  if (previous) window.clearTimeout(previous)
  if (!bursting.value.includes(uid)) bursting.value = [...bursting.value, uid]
  const timer = window.setTimeout(() => {
    burstTimers.delete(uid)
    bursting.value = bursting.value.filter(value => value !== uid)
  }, 1250)
  burstTimers.set(uid, timer)
}

function isBursting(uid: number): boolean {
  return bursting.value.includes(uid)
}

function updatePosition(itemId: string, result: DragResult): void {
  const entry = scene.value.find(item => item.itemId === itemId)
  if (!entry) return
  const { w, h } = viewport.value
  entry.x = clamp01(result.left / Math.max(1, w - result.width))
  entry.y = clamp01(result.top / Math.max(1, h - result.height))
  entry.rot = result.rot
}

function resetScene(): void {
  for (const itemId of [...tearTimers.keys()]) cancelTear(itemId)
  scene.value = defaultScene()
}

function spawnAll(): void {
  for (const item of stickerCatalog) {
    if (!onScreenIds.value.has(item.id)) spawn(item.id)
  }
}

function removeAll(): void {
  for (const entry of scene.value) remove(entry.itemId)
}

export function useStickerScene() {
  return {
    catalog: stickerCatalog,
    onScreen,
    onScreenIds,
    scene,
    tearing,
    spawn,
    remove,
    cancelTear,
    finishTear,
    isTearing,
    isBursting,
    updatePosition,
    resetScene,
    spawnAll,
    removeAll,
  }
}
