import { onBeforeUnmount, ref, watch } from 'vue'
import heart from '@/assets/stickers/heart.svg?raw'
import note from '@/assets/stickers/note.svg?raw'
import rose from '@/assets/stickers/rose.svg?raw'
import spark from '@/assets/stickers/spark.svg?raw'
import star from '@/assets/stickers/star.svg?raw'
import tulip from '@/assets/stickers/tulip.svg?raw'

export interface StickerDef {
  svg?: string
  image?: string
  left?: string
  right?: string
  top?: string
  bottom?: string
  rot: number
  small?: boolean
  size?: number
  kind?: string
}

/** 可以出现在贴纸抽屉里的贴纸。 */
export interface StickerArt {
  /** 稳定 id，也会写进 localStorage 的贴纸场景 */
  id: string
  label: string
  latin: string
  /** 预览卡背面的小记 */
  desc: string
  /** 画这张图的日期，显示在预览卡背面 */
  date?: string
  /** 位图 / SVG 资源地址；与 svg 二选一 */
  image?: string
  /** 内联矢量图 */
  svg?: string
  size: number
  category: 'rabbit' | 'flower' | 'heart'
}

export type RabbitArtwork = StickerArt

interface RabbitMeta {
  label: string
  latin: string
  date?: string
  desc: string
}

/** 已有兔子贴纸的标题与小记；新放进来的 rabbit-*.svg 也能自动出现。 */
const rabbitMeta: Record<string, RabbitMeta> = {
  'rabbit-autumn': {
    label: '举叶拍照',
    latin: 'Leaf photo',
    date: '2026.11.07',
    desc: '特意做了攻略，去黄岛张家楼看千亩红枫林。那天是阴天，枫叶倒是红得很认真。跳起来摘了一片你喜欢的，举着叶子拍照——因为你在，阴天也像晴天。',
  },
  'rabbit-rose': {
    label: '跟我回家',
    latin: 'Come home',
    date: '2026.11.06',
    desc: '那天特意买了兔子玩偶，还有你喜欢的白色郁金香和一支浅粉色玫瑰。照着贴纸的样子让玩偶抱着花，正式地对你说：跟我回家吧。',
  },
  'rabbit-cooking': {
    label: '下厨',
    latin: 'Cooking',
    date: '2026.11.10',
    desc: '你给我做饭的样子，就是我见过最厉害的大厨。虽然慢慢悠悠的，但真的很好吃——这就是慢工出美食吧？',
  },
  'rabbit-winter': {
    label: '暖冬',
    latin: 'Winter',
    date: '2026.11.20',
    desc: '从夏天到秋天，从秋天到冬天，我想陪你走过所有的季节。冬天有你才不会变冷，心里总是暖暖的——当然啦，你也要注意保暖，温暖过冬。',
  },
  'rabbit-shopping': {
    label: '盒马送错',
    latin: 'Wrong order',
    date: '2026.11.13',
    desc: '那天你想吃干炒牛河，就点了盒马，想着送到吃完立马去洗头洗澡。没想到盒马送错了，还送错了两次——一堆你不喜欢的乱七八糟的东西，整得你哭笑不得。',
  },
  'rabbit-parking': {
    label: '找车位',
    latin: 'Parking spot',
    date: '2026.11.15',
    desc: '每次都是没有合适的车位，而且还是侧方位。以前停得不多，老是不会停；练过之后，越来越游刃有余了。以后不用担心我的车技啦，也能跑很长很长的路。哈哈。',
  },
  'rabbit-road': {
    label: '出发',
    latin: 'On the road',
    date: '2026.12.04',
    desc: '就算前路很远很远，只要有你在，我也有信心跟你一起走下去。安全到家！',
  },
  'rabbit-nap': {
    label: '靠我睡着',
    latin: 'Lean on me',
    date: '2026.11.14',
    desc: '我喜欢听你说，在我身边很踏实。总是睡得很快很香，吃饭也香，身体和生活都顺顺利利，简简单单就很幸福。我也很享受这一刻。',
  },
  'rabbit-blindbox': {
    label: '盲盒',
    latin: 'Blind box',
    date: '2026.11.17',
    desc: '那天看出你非常喜欢它，我就决定一定要买给你。我有预感，这个一定是咱们俩都会喜欢的。没想到真的应验了——而且那一天也顺顺利利、开开心心的。',
  },
}

/** 老贴纸在抽屉里的顺序；新文件排在后面 */
const rabbitOrder = [
  'rabbit-autumn',
  'rabbit-rose',
  'rabbit-cooking',
  'rabbit-winter',
  'rabbit-shopping',
  'rabbit-parking',
  'rabbit-road',
  'rabbit-nap',
  'rabbit-blindbox',
]

/**
 * 自动发现 rabbit-* 素材：之后往 assets/stickers 里丢新的兔子贴纸，
 * 不改代码也会出现在右键贴纸抽屉里（缺省用文件名当标题）。
 */
const rabbitModules = import.meta.glob('@/assets/stickers/rabbit-*.{svg,png,webp,jpg,jpeg}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

function fileStem(path: string): string {
  return (path.split('/').pop() ?? '').replace(/\.[^.]+$/, '')
}

function titleFromStem(stem: string): string {
  const words = stem
    .replace(/^rabbit-/, '')
    .split(/[-_]+/)
    .filter(Boolean)
  if (!words.length) return '兔子贴纸'
  return words.map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

function buildRabbitPool(): StickerArt[] {
  const pool = Object.entries(rabbitModules)
    .map(([path, image]) => {
      const id = fileStem(path)
      if (id === 'rabbit-icon') return null
      const meta = rabbitMeta[id]
      const order = rabbitOrder.indexOf(id)
      return {
        id,
        image,
        label: meta?.label ?? titleFromStem(id),
        latin: meta?.latin ?? titleFromStem(id),
        date: meta?.date,
        desc: meta?.desc ?? '',
        size: 84 - (Math.max(0, order) % 3) * 8,
        category: 'rabbit' as const,
        order: order < 0 ? 900 : order,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'zh-CN'))

  return pool.map(item => ({
    id: item.id,
    image: item.image,
    label: item.label,
    latin: item.latin,
    date: item.date,
    desc: item.desc,
    size: item.size,
    category: item.category,
  }))
}

/** 可随机出场的兔子贴纸池。 */
export const rabbitPool: StickerArt[] = buildRabbitPool()

const flowerStickers: StickerArt[] = [
  {
    id: 'rose',
    label: '浅粉玫瑰',
    latin: 'Blush rose',
    desc: '一支浅粉色的玫瑰，花瓣边缘带一点奶油色的光。',
    svg: rose,
    size: 96,
    category: 'flower',
  },
  {
    id: 'tulip',
    label: '白色郁金香',
    latin: 'White tulip',
    desc: '白色郁金香，安静又温柔，是花店里最不张扬的一束。',
    svg: tulip,
    size: 84,
    category: 'flower',
  },
]

const heartStickers: StickerArt[] = [
  {
    id: 'heart',
    label: '一颗爱心',
    latin: 'Heart',
    desc: '一颗贴在页面上的爱心，走到哪里都跟着你。',
    svg: heart,
    size: 56,
    category: 'heart',
  },
]

/** 贴纸抽屉的全部内容：兔子 + 花 + 爱心。 */
export const stickerCatalog: StickerArt[] = [...rabbitPool, ...flowerStickers, ...heartStickers]

const catalogById = new Map(stickerCatalog.map(item => [item.id, item]))

export function getStickerArt(id: string): StickerArt | undefined {
  return catalogById.get(id)
}

/** 音乐贴纸是播放器的开关，不参与「贴上 / 撕下」。 */
export const musicSticker = {
  id: 'note',
  label: '音乐',
  svg: note,
  size: 52,
  rot: -8,
}

/** 固定在页面上的装饰贴纸。 */
export const decorDefs: StickerDef[] = [
  { svg: spark, right: '27%', top: '7%', rot: 10, small: true, kind: 'spark' },
  { svg: star, right: '27%', top: '17%', rot: -14, small: true, kind: 'star' },
]

/* ---------------- 贴纸开关（顶栏按钮与贴纸层共用） ---------------- */

const STORAGE_KEY = 'personal-site:stickers'

function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

export const stickersEnabled = ref(readPreference())

/** 每次开关 +1，贴纸层据此重新抽一批兔子 */
export const stickerRerollKey = ref(0)

export function toggleStickers(): void {
  stickersEnabled.value = !stickersEnabled.value
  stickerRerollKey.value += 1
}

export function setStickersEnabled(value: boolean): void {
  if (stickersEnabled.value === value) return
  stickersEnabled.value = value
}

watch(stickersEnabled, value => {
  try {
    localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
  } catch {
    // localStorage 不可用时只影响记忆，不影响本次开关
  }
})

/** 随机抽 count 张不重复的兔子；每次刷新、每次开关都会重新抽。 */
export function pickRabbits(count = 3): StickerArt[] {
  const pool = [...rabbitPool]
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const current = pool[i]
    pool[i] = pool[j]
    pool[j] = current
  }
  return pool.slice(0, Math.max(0, Math.min(count, pool.length)))
}

export interface DragResult {
  left: number
  top: number
  width: number
  height: number
  rot: number
  moved: boolean
}

interface DragOptions {
  /** 松手后回传最终位置；移动过才带 moved=true */
  onEnd?: (result: DragResult) => void
  /** 没有拖动（轻点）时触发；用于音乐贴纸这类开关 */
  onTap?: () => void
}

/**
 * 贴纸拖拽：pointer events + 边界钳制，松手后轻微随机旋转并抖一下。
 * 轻点与拖拽分开处理，贴纸既能被拖走，也能当作按钮用。
 */
export function useStickerDrag() {
  const rotations = new WeakMap<HTMLElement, number>()
  let element: HTMLElement | null = null
  let pointerId = -1
  let startX = 0
  let startY = 0
  let originX = 0
  let originY = 0
  let moved = false
  let dragging = false
  let options: DragOptions = {}
  let wiggleTimer = 0

  function release(target: HTMLElement): void {
    if (pointerId >= 0 && target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId)
    }
    pointerId = -1
  }

  function start(event: PointerEvent, def: StickerDef, dragOptions: DragOptions = {}): void {
    const target = event.currentTarget as HTMLElement
    element = target
    options = dragOptions
    pointerId = event.pointerId
    dragging = true
    moved = false
    target.classList.add('dragging')
    target.setPointerCapture(event.pointerId)

    // 旋转后的 getBoundingClientRect 是外接盒，会把起点向右下撑大；
    // 拖拽坐标用布局位置，避免第一次按下时贴纸跳一下。
    startX = event.clientX
    startY = event.clientY
    originX = target.offsetLeft
    originY = target.offsetTop

    if (!rotations.has(target)) rotations.set(target, def.rot)
    event.preventDefault()
  }

  function move(event: PointerEvent): void {
    if (!dragging || !element) return
    const dx = event.clientX - startX
    const dy = event.clientY - startY
    if (!moved) {
      if (Math.abs(dx) + Math.abs(dy) <= 3) return
      moved = true
      // 只有真正开始拖动才冻结布局坐标。轻点不写内联 left/top，
      // 这样 Vue 的响应式定位不会被绕过，贴纸也不会跳回左上角。
      element.style.left = `${originX}px`
      element.style.top = `${originY}px`
      element.style.right = 'auto'
      element.style.bottom = 'auto'
    }

    const nextX = originX + dx
    const nextY = originY + dy
    element.style.left = `${Math.max(4, Math.min(window.innerWidth - element.offsetWidth - 4, nextX))}px`
    element.style.top = `${Math.max(4, Math.min(window.innerHeight - element.offsetHeight - 4, nextY))}px`
  }

  /** allowTap=false 用于 pointercancel，避免系统手势被当成点击。 */
  function end(allowTap = true): void {
    if (!dragging || !element) return
    dragging = false
    const target = element
    element = null
    target.classList.remove('dragging')
    release(target)

    if (moved) {
      const base = rotations.get(target) ?? 0
      const next = Number((base + (Math.random() - 0.5) * 16).toFixed(1))
      rotations.set(target, next)
      target.style.transform = `rotate(${next}deg)`

      window.clearTimeout(wiggleTimer)
      target.classList.add('wiggle')
      wiggleTimer = window.setTimeout(() => target.classList.remove('wiggle'), 650)
    }

    // 旋转后的 getBoundingClientRect 是外接盒，会把贴纸尺寸算大；
    // 位置用拖拽时写入的 left/top，尺寸用布局尺寸，才能反推出正确比例。
    const left = Number.parseFloat(target.style.left) || target.getBoundingClientRect().left
    const top = Number.parseFloat(target.style.top) || target.getBoundingClientRect().top
    const result: DragResult = {
      left,
      top,
      width: target.offsetWidth,
      height: target.offsetHeight,
      rot: rotations.get(target) ?? 0,
      moved,
    }

    if (moved) options.onEnd?.(result)
    else if (allowTap) options.onTap?.()
    options = {}
  }

  /** 关闭贴纸时取消进行中的拖拽，避免再次开启后残留 dragging 状态。 */
  function cancel(): void {
    if (!element) return
    const target = element
    element = null
    dragging = false
    options = {}
    target.classList.remove('dragging')
    release(target)
  }

  onBeforeUnmount(() => window.clearTimeout(wiggleTimer))

  return { start, move, end, cancel }
}
