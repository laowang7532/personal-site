import { onBeforeUnmount, ref, watch } from 'vue'
import flower from '@/assets/stickers/flower.svg?raw'
import heart from '@/assets/stickers/heart.svg?raw'
import note from '@/assets/stickers/note.svg?raw'
import rabbitAutumn from '@/assets/stickers/rabbit-autumn.svg'
import rabbitBlindbox from '@/assets/stickers/rabbit-blindbox.svg'
import rabbitCooking from '@/assets/stickers/rabbit-cooking.svg'
import rabbitNap from '@/assets/stickers/rabbit-nap.svg'
import rabbitParking from '@/assets/stickers/rabbit-parking.svg'
import rabbitRoad from '@/assets/stickers/rabbit-road.svg'
import rabbitRose from '@/assets/stickers/rabbit-rose.svg'
import rabbitShopping from '@/assets/stickers/rabbit-shopping.svg'
import rabbitWinter from '@/assets/stickers/rabbit-winter.svg'
import spark from '@/assets/stickers/spark.svg?raw'
import star from '@/assets/stickers/star.svg?raw'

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

export interface RabbitArtwork {
  src: string
  label: string
  latin: string
  /** 画这张图的日期，显示在预览卡背面 */
  date?: string
  /** 背面的小记，翻面时逐字出现 */
  desc: string
}

/** 可随机出场的兔子贴纸池。 */
export const rabbitPool: RabbitArtwork[] = [
  {
    src: rabbitAutumn,
    label: '举叶拍照',
    latin: 'Leaf photo',
    date: '2026.11.07',
    desc: '特意做了攻略，去黄岛张家楼看千亩红枫林。那天是阴天，枫叶倒是红得很认真。跳起来摘了一片你喜欢的，举着叶子拍照——因为你在，阴天也像晴天。',
  },
  {
    src: rabbitRose,
    label: '跟我回家',
    latin: 'Come home',
    date: '2026.11.06',
    desc: '那天特意买了兔子玩偶，还有你喜欢的白色郁金香和一支浅粉色玫瑰。照着贴纸的样子让玩偶抱着花，正式地对你说：跟我回家吧。',
  },
  {
    src: rabbitCooking,
    label: '下厨',
    latin: 'Cooking',
    date: '2026.11.10',
    desc: '你给我做饭的样子，就是我见过最厉害的大厨。虽然慢慢悠悠的，但真的很好吃——这就是慢工出美食吧？',
  },
  {
    src: rabbitWinter,
    label: '暖冬',
    latin: 'Winter',
    date: '2026.11.20',
    desc: '从夏天到秋天，从秋天到冬天，我想陪你走过所有的季节。冬天有你才不会变冷，心里总是暖暖的——当然啦，你也要注意保暖，温暖过冬。',
  },
  {
    src: rabbitShopping,
    label: '盒马送错',
    latin: 'Wrong order',
    date: '2026.11.13',
    desc: '那天你想吃干炒牛河，就点了盒马，想着送到吃完立马去洗头洗澡。没想到盒马送错了，还送错了两次——一堆你不喜欢的乱七八糟的东西，整得你哭笑不得。',
  },
  {
    src: rabbitParking,
    label: '找车位',
    latin: 'Parking spot',
    date: '2026.11.15',
    desc: '每次都是没有合适的车位，而且还是侧方位。以前停得不多，老是不会停；练过之后，越来越游刃有余了。以后不用担心我的车技啦，也能跑很长很长的路。哈哈。',
  },
  {
    src: rabbitRoad,
    label: '出发',
    latin: 'On the road',
    date: '2026.12.04',
    desc: '就算前路很远很远，只要有你在，我也有信心跟你一起走下去。安全到家！',
  },
  {
    src: rabbitNap,
    label: '靠我睡着',
    latin: 'Lean on me',
    date: '2026.11.14',
    desc: '我喜欢听你说，在我身边很踏实。总是睡得很快很香，吃饭也香，身体和生活都顺顺利利，简简单单就很幸福。我也很享受这一刻。',
  },
  {
    src: rabbitBlindbox,
    label: '盲盒',
    latin: 'Blind box',
    date: '2026.11.17',
    desc: '那天看出你非常喜欢它，我就决定一定要买给你。我有预感，这个一定是咱们俩都会喜欢的。没想到真的应验了——而且那一天也顺顺利利、开开心心的。',
  },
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

watch(stickersEnabled, value => {
  try {
    localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
  } catch {
    // localStorage 不可用时只影响记忆，不影响本次开关
  }
})

/** 随机抽 count 张不重复的兔子；每次刷新、每次开关都会重新抽。 */
export function pickRabbits(count = 3): RabbitArtwork[] {
  const pool = [...rabbitPool]
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const current = pool[i]
    pool[i] = pool[j]
    pool[j] = current
  }
  return pool.slice(0, Math.max(0, Math.min(count, pool.length)))
}

export interface RabbitSlot {
  right: string
  top: string
  rot: number
  size: number
}

/** 三只兔子沿右侧竖向错落摆放：避开翻页导轨、页头提示文字与第一行操作按钮。 */
export const rabbitSlots: RabbitSlot[] = [
  { right: '5%', top: '6%', rot: -8, size: 86 },
  { right: '2.5%', top: '18%', rot: 7, size: 68 },
  { right: '6%', top: '36%', rot: -5, size: 74 },
]

export const stickerDefs: StickerDef[] = [
  { svg: spark, right: '27%', top: '7%', rot: 10, small: true, kind: 'spark' },
  { svg: star, left: '2%', top: '7%', rot: -14, small: true, kind: 'star' },
  { svg: heart, right: '4%', bottom: '27%', rot: 5, small: true, kind: 'heart' },
  { svg: note, right: '4%', bottom: '19%', rot: -8, small: true, kind: 'note' },
  { svg: flower, right: '4%', bottom: '12%', rot: 8, small: true, kind: 'flower' },
]

/**
 * 贴纸拖拽：pointer events + 边界钳制，松手后轻微随机旋转并抖一下。
 * 与 v1 的手感保持一致。
 */
export function useStickerDrag() {
  const rotations = new WeakMap<HTMLElement, number>()
  let element: HTMLElement | null = null
  let pointerId = -1
  let startX = 0
  let startY = 0
  let originX = 0
  let originY = 0
  let dragging = false
  let wiggleTimer = 0

  function release(target: HTMLElement): void {
    if (pointerId >= 0 && target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId)
    }
    pointerId = -1
  }

  function start(event: PointerEvent, def: StickerDef): void {
    const target = event.currentTarget as HTMLElement
    element = target
    pointerId = event.pointerId
    dragging = true
    target.classList.add('dragging')
    target.setPointerCapture(event.pointerId)

    const rect = target.getBoundingClientRect()
    startX = event.clientX
    startY = event.clientY
    originX = rect.left
    originY = rect.top

    target.style.left = `${rect.left}px`
    target.style.top = `${rect.top}px`
    target.style.right = 'auto'
    target.style.bottom = 'auto'

    if (!rotations.has(target)) rotations.set(target, def.rot)
    event.preventDefault()
  }

  function move(event: PointerEvent): void {
    if (!dragging || !element) return
    const nextX = originX + (event.clientX - startX)
    const nextY = originY + (event.clientY - startY)
    element.style.left = `${Math.max(4, Math.min(window.innerWidth - element.offsetWidth - 4, nextX))}px`
    element.style.top = `${Math.max(4, Math.min(window.innerHeight - element.offsetHeight - 4, nextY))}px`
  }

  function end(): void {
    if (!dragging || !element) return
    dragging = false
    const target = element
    element = null
    target.classList.remove('dragging')
    release(target)

    const base = rotations.get(target) ?? 0
    const next = Number((base + (Math.random() - 0.5) * 16).toFixed(1))
    rotations.set(target, next)
    target.style.transform = `rotate(${next}deg)`

    window.clearTimeout(wiggleTimer)
    target.classList.add('wiggle')
    wiggleTimer = window.setTimeout(() => target.classList.remove('wiggle'), 650)
  }

  /** 关闭贴纸时取消进行中的拖拽，避免再次开启后残留 dragging 状态。 */
  function cancel(): void {
    if (!element) return
    const target = element
    element = null
    dragging = false
    target.classList.remove('dragging')
    release(target)
  }

  onBeforeUnmount(() => window.clearTimeout(wiggleTimer))

  return { start, move, end, cancel }
}
