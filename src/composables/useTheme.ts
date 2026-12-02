import { ref } from 'vue'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'personal-site:theme'
const media = window.matchMedia('(prefers-color-scheme: light)')

/** 显式选择：只有 light / dark 两个值；没有值表示跟随系统 */
function stored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

function system(): Theme {
  return media.matches ? 'light' : 'dark'
}

/** 启动脚本已经写入 data-theme，优先复用它，避免首屏与 Vue 状态不一致 */
function initial(): Theme {
  const boot = document.documentElement.dataset.theme
  if (boot === 'light' || boot === 'dark') return boot
  return stored() ?? system()
}

const theme = ref<Theme>(initial())

function syncMeta(next: Theme): void {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.appendChild(meta)
  }
  meta.content = next === 'light' ? '#F5F1E8' : '#0B0B0D'
}

export function applyTheme(next: Theme): void {
  theme.value = next
  document.documentElement.dataset.theme = next
  document.documentElement.style.colorScheme = next
  syncMeta(next)
}

function persist(next: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // 隐私模式只影响记忆，不影响本次切换
  }
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => {
    ready: Promise<void>
    finished: Promise<void>
  }
}

/**
 * 主题切换：新主题像涟漪一样从按钮中心铺满整个页面。
 * 优先用同文档 View Transition（合成器绘制，不卡主线程）；
 * 浏览器不支持或开了减弱动效时退化为瞬间切换。
 */
export function toggleTheme(origin?: { x: number; y: number }): void {
  const next = theme.value === 'light' ? 'dark' : 'light'
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const startViewTransition = (document as ViewTransitionDocument).startViewTransition

  if (!startViewTransition || reduce) {
    applyTheme(next)
    persist(next)
    return
  }

  const point = origin ?? {
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  }
  const radius = Math.hypot(
    Math.max(point.x, window.innerWidth - point.x),
    Math.max(point.y, window.innerHeight - point.y),
  )

  const root = document.documentElement
  root.classList.add('theme-switching')

  const transition = startViewTransition.call(document, () => {
    applyTheme(next)
    persist(next)
  })

  transition.ready
    .then(() => {
      root.animate(
        {
          clipPath: [
            `circle(0px at ${point.x}px ${point.y}px)`,
            `circle(${Math.ceil(radius)}px at ${point.x}px ${point.y}px)`,
          ],
        },
        {
          duration: 640,
          easing: 'cubic-bezier(.45,.05,.2,1)',
          pseudoElement: '::view-transition-new(root)',
        },
      )
    })
    .catch(() => {
      // 过渡被浏览器取消时主题已经切换，忽略即可
    })

  transition.finished
    .catch(() => undefined)
    .finally(() => root.classList.remove('theme-switching'))
}

export function useTheme() {
  return { theme, toggleTheme }
}

// 系统主题只在用户没有显式选择时跟随
media.addEventListener('change', () => {
  if (!stored()) applyTheme(system())
})

// 多标签页同步
window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY) applyTheme(stored() ?? system())
})

// 从 bfcache 返回时重新对齐，避免恢复旧文档的旧主题
window.addEventListener('pageshow', event => {
  if (event.persisted) applyTheme(stored() ?? system())
})
