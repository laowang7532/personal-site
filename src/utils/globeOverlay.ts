/**
 * 封面地球的屏幕空间矢量层。
 *
 * 画布铺满 deck 页面（100vw × 100vh），不跟着 globe-stage 的 CSS 缩放一起放大：
 * 国界、省界、标注和飞行线都用球体在屏幕上的实际圆心和半径投影，任何缩放下都保持锐利；
 * 线宽和字号按 CSS 像素定义，只乘画布自身的 dpr。
 *
 * 分级显示（zoom 即舞台的 CSS 缩放倍数）：
 * - 1× 起：世界国界、国家名、飞行线；
 * - 约 1.4× 起：中国省界淡入；约 1.6× 起省名淡入；
 * - 约 3× 起：省会与主要城市名；约 4× 起其余城市；
 * - 国家名在 4.2× 之后逐渐让位给省市，避免深层缩放时文字打架。
 */
import chinaCities from '@/content/geo/china-cities.json'
import chinaProvinces from '@/content/geo/china-provinces.json'
import worldBorders from '@/content/geo/world-borders.json'
import worldLabels from '@/content/geo/world-labels.json'
import travel from '@/content/travel.json'
import { CHINA_RING_VECTORS } from '@/utils/chinaBorder'
import { TAU, clamp, lonLatToLocal, viewVector, type ReadonlyVec3 } from '@/utils/globeMath'

export interface OverlayView {
  /** 球心在画布中的位置（backing px） */
  cx: number
  cy: number
  /** 球体在画布中的半径（backing px） */
  radius: number
  yaw: number
  pitch: number
  /** 舞台的 CSS 缩放倍数，用于分级显示标注 */
  zoom: number
  pulse: number
  now: number
  reduce: boolean
  marker: ReadonlyVec3
}

export interface GlobeOverlay {
  resize(width: number, height: number, scale: number): void
  draw(view: OverlayView): void
}

interface ScreenPoint {
  x: number
  y: number
  z: number
}

interface Frame {
  cx: number
  cy: number
  radius: number
  cyaw: number
  syaw: number
  cp: number
  sp: number
  zoom: number
  now: number
  reduce: boolean
  width: number
  height: number
  scale: number
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/* ---------------- 数据预计算 ---------------- */

function toRing(flat: readonly number[]): Float32Array {
  const ring = new Float32Array((flat.length / 2) * 3)
  for (let index = 0; index + 1 < flat.length; index += 2) {
    const v = lonLatToLocal(flat[index + 1] ?? 0, flat[index] ?? 0)
    const offset = (index / 2) * 3
    ring[offset] = v[0]
    ring[offset + 1] = v[1]
    ring[offset + 2] = v[2]
  }
  return ring
}

const WORLD_RINGS = (worldBorders as number[][]).map(toRing)

/** 省名出现时优先占位的省份：直辖市与人口/面积大省 */
const PROVINCE_FIRST = new Set([
  '北京', '天津', '上海', '重庆',
  '广东', '江苏', '浙江', '山东', '四川', '河南',
  '河北', '湖北', '湖南', '福建', '安徽', '陕西',
  '辽宁', '广西', '云南', '江西', '山西',
])

const PROVINCES = (chinaProvinces as {
  name: string
  label: number[]
  rings: number[][]
}[]).map(province => ({
  name: province.name,
  center: lonLatToLocal(province.label[1] ?? 0, province.label[0] ?? 0),
  rings: province.rings.map(toRing),
  priority: PROVINCE_FIRST.has(province.name) ? 0 : 1,
}))

const CITIES = (chinaCities as {
  name: string
  lon: number
  lat: number
  rank: number
}[]).map(city => ({
  name: city.name,
  point: lonLatToLocal(city.lat, city.lon),
  rank: city.rank,
}))

/* ---------------- 国家名：ISO 码本地化 ---------------- */

const NAME_OVERRIDES: Record<string, string> = {
  HK: '香港',
  MO: '澳门',
  AE: '阿联酋',
  CD: '刚果（金）',
  BA: '波黑',
}

/** 没有 ISO 代码、或者中文名特别长的条目，用短名 */
const FALLBACK_OVERRIDES: Record<string, string> = {
  '中华民国': '台湾',
  '北塞浦路斯土耳其共和国': '北塞浦路斯',
  '波斯尼亚和黑塞哥维那': '波黑',
  '特立尼达和多巴哥': '特立尼达',
}

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['zh-CN'], { type: 'region' })
  } catch {
    return null
  }
})()

function countryName(code: string, fallback: string): string {
  const override = NAME_OVERRIDES[code]
  if (override) return override
  if (code && regionNames) {
    try {
      const name = regionNames.of(code)
      if (name && name.length <= 8) return name
    } catch {
      // 用数据里的中文名兜底
    }
  }
  const short = FALLBACK_OVERRIDES[fallback] ?? fallback
  return short.length <= 8 ? short : short.slice(0, 8)
}

const COUNTRIES = (worldLabels as {
  code: string
  nameZh: string
  lon: number
  lat: number
  rank: number
}[])
  // 台湾在省级数据里已经是“台湾”，不再画第二个国名
  .filter(label => label.code !== 'CN-TW')
  .map(label => ({
    name: countryName(label.code, label.nameZh),
    point: lonLatToLocal(label.lat, label.lon),
    rank: label.rank,
    home: label.code === 'CN',
  }))
  .filter(label => label.name.length > 0)
  .sort((a, b) => a.rank - b.rank)

/* ---------------- 飞行线 ---------------- */

interface Route {
  points: Float32Array
  screens: Float32Array
  segments: number
  phase: number
  lift: number
  short: boolean
}

function buildRoute(
  from: ReadonlyVec3,
  to: ReadonlyVec3,
  segments: number,
  phase: number,
  lift: number,
  short = false,
): Route {
  const points = new Float32Array((segments + 1) * 3)
  const dot = clamp(from[0] * to[0] + from[1] * to[1] + from[2] * to[2], -1, 1)
  const theta = Math.acos(dot)
  const sinTheta = Math.sin(theta)

  for (let index = 0; index <= segments; index += 1) {
    const t = index / segments
    let x = from[0]
    let y = from[1]
    let z = from[2]
    if (sinTheta > 1e-5) {
      const w1 = Math.sin((1 - t) * theta) / sinTheta
      const w2 = Math.sin(t * theta) / sinTheta
      x = from[0] * w1 + to[0] * w2
      y = from[1] * w1 + to[1] * w2
      z = from[2] * w1 + to[2] * w2
    } else if (t > 0.5) {
      x = to[0]
      y = to[1]
      z = to[2]
    }
    const offset = index * 3
    points[offset] = x
    points[offset + 1] = y
    points[offset + 2] = z
  }

  return {
    points,
    screens: new Float32Array((segments + 1) * 4),
    segments,
    phase,
    lift,
    short,
  }
}

const HOME_POINT = lonLatToLocal(travel.home.lat, travel.home.lon)
const BASE_POINT = lonLatToLocal(travel.base.lat, travel.base.lon)
const ROUTES: Route[] = travel.visited.map((stop, index) =>
  buildRoute(
    BASE_POINT,
    lonLatToLocal(stop.lat, stop.lon),
    40,
    index * 0.27,
    index === 0 ? 0.05 : 0.085,
  ),
)
// 老家到常驻地的一小段，画得低调一点
ROUTES.push(buildRoute(HOME_POINT, BASE_POINT, 18, 0.62, 0.02, true))

interface TravelStop {
  key: string
  name: string
  note: string
  point: ReadonlyVec3
  dx: number
  dy: number
  align: 'left' | 'right'
  priority: number
  /** 家乡级别的强调：圆点更大、带一圈柔光 */
  warm?: boolean
}

const TRAVEL_STOPS: TravelStop[] = [
  {
    key: 'base',
    name: travel.base.short,
    note: '常驻',
    point: BASE_POINT,
    dx: 9,
    dy: -15,
    align: 'left',
    priority: 0,
  },
  {
    key: 'home',
    name: travel.home.short,
    note: '家乡',
    point: HOME_POINT,
    dx: -7,
    dy: -26,
    align: 'right',
    priority: 1,
    warm: true,
  },
  ...travel.visited.map(stop => {
    const key = String(stop.order)
    const note = stop.note ?? ''
    const warm = note !== ''
    if (stop.short === '黄岛') {
      return { key, name: stop.short, note, point: lonLatToLocal(stop.lat, stop.lon), dx: 9, dy: 14, align: 'left' as const, priority: 2, warm }
    }
    if (stop.short === '四平') {
      return { key, name: stop.short, note, point: lonLatToLocal(stop.lat, stop.lon), dx: 9, dy: -15, align: 'left' as const, priority: 2, warm }
    }
    if (stop.lon < 118) {
      return { key, name: stop.short, note, point: lonLatToLocal(stop.lat, stop.lon), dx: -9, dy: 0, align: 'right' as const, priority: 2, warm }
    }
    return { key, name: stop.short, note, point: lonLatToLocal(stop.lat, stop.lon), dx: 9, dy: 0, align: 'left' as const, priority: 2, warm }
  }),
]

/* ---------------- 颜色与字体 ---------------- */

const FONT_SANS = '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif'
const BORDER_WORLD = 'rgba(176, 208, 250, 0.18)'
const BORDER_CHINA = 'rgba(255, 138, 60, 0.95)'
const ARC_GLOW = 'rgba(255, 118, 36, 0.2)'
const ARC_DASH = 'rgba(255, 178, 116, 0.66)'
const HALO = 'rgba(4, 8, 16, 0.62)'

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/* ---------------- 投影 ---------------- */

function projectTo(
  frame: Frame,
  vx: number,
  vy: number,
  vz: number,
  lift: number,
  out: ScreenPoint,
): void {
  const x1 = frame.cyaw * vx + frame.syaw * vz
  const z1 = -frame.syaw * vx + frame.cyaw * vz
  const y2 = frame.cp * vy - frame.sp * z1
  const z2 = frame.sp * vy + frame.cp * z1
  out.x = frame.cx + x1 * frame.radius * lift
  out.y = frame.cy - y2 * frame.radius * lift
  out.z = z2
}

const scratch: ScreenPoint = { x: 0, y: 0, z: 0 }

function labelVisible(frame: Frame, point: ReadonlyVec3, margin: number): ScreenPoint | null {
  projectTo(frame, point[0], point[1], point[2], 1, scratch)
  if (scratch.z < 0.12) return null
  if (
    scratch.x < -margin ||
    scratch.y < -margin ||
    scratch.x > frame.width + margin ||
    scratch.y > frame.height + margin
  ) {
    return null
  }
  return { x: scratch.x, y: scratch.y, z: scratch.z }
}

/* ---------------- 画布入口 ---------------- */

function drawBorders(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
): void {
  const ringSegments = (rings: Float32Array[], path: Path2D): void => {
    for (const ring of rings) {
      let previousX = 0
      let previousY = 0
      let previousVisible = false

      for (let index = 0; index < ring.length; index += 3) {
        const vx = ring[index] ?? 0
        const vy = ring[index + 1] ?? 0
        const vz = ring[index + 2] ?? 0
        const x1 = frame.cyaw * vx + frame.syaw * vz
        const z1 = -frame.syaw * vx + frame.cyaw * vz
        const y2 = frame.cp * vy - frame.sp * z1
        const z2 = frame.sp * vy + frame.cp * z1
        const front = z2 > 0.02
        const sx = frame.cx + x1 * frame.radius
        const sy = frame.cy - y2 * frame.radius

        if (front && previousVisible) {
          path.moveTo(previousX, previousY)
          path.lineTo(sx, sy)
        }

        previousX = sx
        previousY = sy
        previousVisible = front
      }
    }
  }

  // 世界国界压在最底层，颜色最淡
  const worldPath = new Path2D()
  ringSegments(WORLD_RINGS, worldPath)
  ctx.strokeStyle = BORDER_WORLD
  ctx.lineWidth = 0.75 * frame.scale
  ctx.stroke(worldPath)

  const provinceAlpha = smoothstep(1.35, 1.9, frame.zoom)
  if (provinceAlpha > 0.01) {
    const provincePath = new Path2D()
    for (const province of PROVINCES) ringSegments(province.rings, provincePath)
    ctx.strokeStyle = `rgba(255, 216, 180, ${0.3 * provinceAlpha})`
    ctx.lineWidth = 0.8 * frame.scale
    ctx.stroke(provincePath)
  }
}

function drawChinaBorder(ctx: CanvasRenderingContext2D, frame: Frame): void {
  const { cx, cy, radius, cyaw, syaw, cp, sp } = frame
  const path = new Path2D()

  for (const ring of CHINA_RING_VECTORS) {
    const points = ring.points
    let px = 0
    let py = 0
    let visible = false

    for (let index = 0; index < points.length; index += 3) {
      const vx = points[index] ?? 0
      const vy = points[index + 1] ?? 0
      const vz = points[index + 2] ?? 0

      const x1 = cyaw * vx + syaw * vz
      const z1 = -syaw * vx + cyaw * vz
      const y2 = cp * vy - sp * z1
      const z2 = sp * vy + cp * z1
      const front = z2 > 0.02
      const sx = cx + x1 * radius
      const sy = cy - y2 * radius

      if (front && visible) {
        path.moveTo(px, py)
        path.lineTo(sx, sy)
      }

      px = sx
      py = sy
      visible = front
    }
  }

  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(255, 106, 31, 0.22)'
  ctx.lineWidth = 4.4 * frame.scale
  ctx.stroke(path)
  ctx.strokeStyle = BORDER_CHINA
  ctx.lineWidth = 1.35 * frame.scale
  ctx.stroke(path)
}

/* ---------------- 飞行线 ---------------- */

function projectRoute(route: Route, frame: Frame): void {
  const points = route.points
  const screens = route.screens
  for (let index = 0; index <= route.segments; index += 1) {
    const offset = index * 3
    const vx = points[offset] ?? 0
    const vy = points[offset + 1] ?? 0
    const vz = points[offset + 2] ?? 0

    const x1 = frame.cyaw * vx + frame.syaw * vz
    const z1 = -frame.syaw * vx + frame.cyaw * vz
    const y2 = frame.cp * vy - frame.sp * z1
    const z2 = frame.sp * vy + frame.cp * z1

    const out = index * 4
    screens[out] = frame.cx + x1 * frame.radius
    screens[out + 1] = frame.cy - y2 * frame.radius
    screens[out + 2] = z2
    screens[out + 3] = index / route.segments
  }
}

function routePath(route: Route, frame: Frame): Path2D {
  const path = new Path2D()
  const screens = route.screens
  const segments = route.segments
  let previousVisible = false
  let px = 0
  let py = 0

  for (let index = 0; index <= segments; index += 1) {
    const offset = index * 4
    const z = screens[offset + 2] ?? 0
    const visible = z > 0.02
    if (visible) {
      const t = index / segments
      const lift = 1 + route.lift * Math.sin(Math.PI * t)
      const x = frame.cx + ((screens[offset] ?? 0) - frame.cx) * lift
      const y = frame.cy + ((screens[offset + 1] ?? 0) - frame.cy) * lift
      if (previousVisible) {
        path.moveTo(px, py)
        path.lineTo(x, y)
      }
      px = x
      py = y
    }
    previousVisible = visible
  }
  return path
}

function routePoint(route: Route, frame: Frame, t: number): ScreenPoint | null {
  const clamped = clamp(t, 0, 1)
  const index = Math.min(route.segments, Math.round(clamped * route.segments))
  const offset = index * 4
  const z = route.screens[offset + 2] ?? 0
  if (z <= 0.02) return null

  const lift = 1 + route.lift * Math.sin(Math.PI * clamped)
  return {
    x: frame.cx + ((route.screens[offset] ?? 0) - frame.cx) * lift,
    y: frame.cy + ((route.screens[offset + 1] ?? 0) - frame.cy) * lift,
    z,
  }
}

function drawRoutes(ctx: CanvasRenderingContext2D, frame: Frame): void {
  const period = 3400
  const trail = 0.24

  for (const route of ROUTES) {
    projectRoute(route, frame)
    const path = routePath(route, frame)

    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.strokeStyle = route.short ? 'rgba(255, 120, 40, 0.09)' : ARC_GLOW
    ctx.lineWidth = (route.short ? 4 : 7.2) * frame.scale
    ctx.stroke(path)

    ctx.setLineDash([5 * frame.scale, 6.5 * frame.scale])
    ctx.lineDashOffset = frame.reduce ? 0 : (-(frame.now * 0.014 * frame.scale)) % (11.5 * frame.scale)
    ctx.strokeStyle = route.short ? 'rgba(255, 174, 110, 0.36)' : ARC_DASH
    ctx.lineWidth = (route.short ? 1 : 1.45) * frame.scale
    ctx.stroke(path)
    ctx.setLineDash([])
    ctx.lineDashOffset = 0

    // 彗星：一小段由暗到亮的拖尾 + 亮头
    const head = frame.reduce ? 0.64 : (frame.now / period + route.phase) % 1

    const headIndex = Math.round(head * route.segments)
    const tailIndex = Math.max(0, headIndex - Math.round(trail * route.segments))
    for (let index = Math.max(0, tailIndex); index < headIndex; index += 1) {
      const a = routePoint(route, frame, index / route.segments)
      const b = routePoint(route, frame, (index + 1) / route.segments)
      if (!a || !b) continue
      const strength = (index - tailIndex + 1) / Math.max(1, headIndex - tailIndex)
      ctx.strokeStyle = route.short
        ? `rgba(255, 214, 176, ${0.62 * strength})`
        : `rgba(255, 234, 206, ${0.95 * strength})`
      ctx.lineWidth = (1 + 1.8 * strength) * frame.scale
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }

    const tip = routePoint(route, frame, head)
    if (tip && !frame.reduce) {
      ctx.beginPath()
      ctx.arc(tip.x, tip.y, 6.5 * frame.scale, 0, TAU)
      ctx.fillStyle = 'rgba(255, 140, 60, 0.16)'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(tip.x, tip.y, 2 * frame.scale, 0, TAU)
      ctx.fillStyle = '#fff1dc'
      ctx.fill()
    }
  }
}

/* ---------------- 点与文字 ---------------- */

function drawTravelDots(ctx: CanvasRenderingContext2D, frame: Frame): void {
  for (const stop of TRAVEL_STOPS) {
    const at = labelVisible(frame, stop.point, 12)
    if (!at) continue
    const base = stop.key === 'base'
    const warm = base || stop.warm

    if (base) {
      ctx.beginPath()
      ctx.arc(at.x, at.y, 6 * frame.scale, 0, TAU)
      ctx.fillStyle = 'rgba(255, 120, 40, 0.2)'
      ctx.fill()
    }

    ctx.beginPath()
    ctx.arc(at.x, at.y, (base ? 3.1 : warm ? 2.7 : 2.1) * frame.scale, 0, TAU)
    ctx.fillStyle = base ? '#ff7a2f' : warm ? '#ffd9b8' : '#ffb27a'
    ctx.fill()

    if (warm) {
      ctx.beginPath()
      ctx.arc(at.x, at.y, (base ? 4.6 : 4) * frame.scale, 0, TAU)
      ctx.strokeStyle = base ? 'rgba(255, 154, 84, 0.8)' : 'rgba(255, 217, 184, 0.65)'
      ctx.lineWidth = 0.8 * frame.scale
      ctx.stroke()
    }
  }
}

function drawCityDots(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  alpha: number,
): void {
  if (alpha <= 0.01) return
  const showAll = frame.zoom >= 4.2

  for (const city of CITIES) {
    if (!showAll && city.rank > 0) continue
    const at = labelVisible(frame, city.point, 6)
    if (!at) continue
    ctx.beginPath()
    ctx.arc(at.x, at.y, (city.rank === 0 ? 1.35 : 1) * frame.scale, 0, TAU)
    ctx.fillStyle = `rgba(222, 238, 255, ${alpha * (city.rank === 0 ? 0.8 : 0.5)})`
    ctx.fill()
  }
}

/* ---------------- 城市/省份/国家名 ---------------- */

interface LabelJob {
  priority: number
  depth: number
  draw: () => void
}

function drawLabels(ctx: CanvasRenderingContext2D, frame: Frame): void {
  const placed: Rect[] = []
  const jobs: LabelJob[] = []
  const scale = frame.scale

  const fits = (rect: Rect): boolean => {
    for (const other of placed) {
      if (
        rect.x < other.x + other.w &&
        rect.x + rect.w > other.x &&
        rect.y < other.y + other.h &&
        rect.y + rect.h > other.y
      ) {
        return false
      }
    }
    placed.push(rect)
    return true
  }

  // 旅行点标签优先级最高，先占位
  for (const stop of TRAVEL_STOPS) {
    const at = labelVisible(frame, stop.point, 12)
    if (!at) continue
    jobs.push({
      priority: stop.priority / 10,
      depth: at.z,
      draw: () => {
        const text = stop.note ? `${stop.name} · ${stop.note}` : stop.name
        ctx.font = `600 ${11 * scale}px ${FONT_SANS}`
        const textWidth = ctx.measureText(text).width
        const padX = 5.5 * scale
        const dot = 2.2 * scale
        const width = textWidth + padX * 2 + dot * 2.2
        const height = 18 * scale
        const rawX = at.x + stop.dx * scale
        const rawY = at.y + stop.dy * scale - height / 2
        const x = stop.align === 'left' ? rawX : rawX - width
        const rect = { x, y: rawY, w: width, h: height }
        if (!fits(rect)) return

        ctx.beginPath()
        const radius = height / 2
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(rect.x, rect.y, rect.w, rect.h, radius)
        } else {
          ctx.rect(rect.x, rect.y, rect.w, rect.h)
        }
        ctx.fillStyle = 'rgba(8, 12, 20, 0.68)'
        ctx.fill()
        ctx.strokeStyle = stop.key === 'base' ? 'rgba(255, 148, 76, 0.72)' : 'rgba(255, 255, 255, 0.22)'
        ctx.lineWidth = 0.8 * scale
        ctx.stroke()

        ctx.beginPath()
        ctx.arc(rect.x + padX + dot, rect.y + height / 2, dot, 0, TAU)
        ctx.fillStyle = stop.key === 'base' ? '#ff7a2f' : '#ffd9b8'
        ctx.fill()

        ctx.fillStyle = '#f7f3ea'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(text, rect.x + padX + dot * 2.4, rect.y + height / 2 + 0.5 * scale)
      },
    })
  }

  const provinceAlpha = smoothstep(1.55, 2.15, frame.zoom)
  if (provinceAlpha > 0.02) {
    for (const province of PROVINCES) {
      const at = labelVisible(frame, province.center, 40)
      if (!at) continue
      jobs.push({
        priority: province.priority === 0 ? 2 : 3,
        depth: at.z,
        draw: () => {
          ctx.font = `600 ${11.5 * scale}px ${FONT_SANS}`
          const width = ctx.measureText(province.name).width
          const rect = {
            x: at.x - width / 2 - 3 * scale,
            y: at.y - 8.5 * scale,
            w: width + 6 * scale,
            h: 17 * scale,
          }
          if (!fits(rect)) return
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.strokeStyle = HALO
          ctx.lineWidth = 2.8 * scale
          ctx.strokeText(province.name, at.x, at.y)
          ctx.fillStyle = `rgba(255, 243, 229, ${0.9 * provinceAlpha})`
          ctx.fillText(province.name, at.x, at.y)
        },
      })
    }
  }

  const capitalAlpha = smoothstep(3.7, 4.3, frame.zoom)
  const cityAlpha = smoothstep(4.7, 5.4, frame.zoom)
  if (capitalAlpha > 0.02) {
    for (const city of CITIES) {
      const alpha = city.rank === 0 ? capitalAlpha : cityAlpha
      if (alpha <= 0.02) continue
      // 黄岛、诸城、青岛、四平已有旅行标签，避免同名重复
      if (TRAVEL_STOPS.some(stop => stop.name === city.name)) continue
      const at = labelVisible(frame, city.point, 24)
      if (!at) continue
      jobs.push({
        priority: city.rank === 0 ? 1 : 4,
        depth: at.z,
        draw: () => {
          ctx.font = `500 ${10 * scale}px ${FONT_SANS}`
          const width = ctx.measureText(city.name).width
          const rect = {
            x: at.x + 4 * scale,
            y: at.y - 7.5 * scale,
            w: width + 4 * scale,
            h: 15 * scale,
          }
          if (!fits(rect)) return
          ctx.textAlign = 'left'
          ctx.textBaseline = 'middle'
          ctx.strokeStyle = HALO
          ctx.lineWidth = 2.6 * scale
          ctx.strokeText(city.name, at.x + 5 * scale, at.y)
          ctx.fillStyle = `rgba(244, 249, 255, ${0.88 * alpha})`
          ctx.fillText(city.name, at.x + 5 * scale, at.y)
        },
      })
    }
  }

  const countryAlpha = 1 - smoothstep(2.9, 4.4, frame.zoom)
  if (countryAlpha > 0.02) {
    const maxRank = frame.zoom < 1.6 ? 2 : frame.zoom < 2.2 ? 3 : frame.zoom < 3 ? 4 : frame.zoom < 4 ? 5 : 7
    for (const country of COUNTRIES) {
      if (country.rank > maxRank) continue
      const at = labelVisible(frame, country.point, 32)
      if (!at) continue
      jobs.push({
        priority: country.home ? 1 : 5,
        depth: at.z,
        draw: () => {
          ctx.font = `500 ${10 * scale}px ${FONT_SANS}`
          const width = ctx.measureText(country.name).width
          const rect = {
            x: at.x - width / 2 - 3 * scale,
            y: at.y - 7.5 * scale,
            w: width + 6 * scale,
            h: 15 * scale,
          }
          if (!fits(rect)) return
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.strokeStyle = 'rgba(4, 8, 16, 0.5)'
          ctx.lineWidth = 2.6 * scale
          ctx.strokeText(country.name, at.x, at.y)
          ctx.fillStyle = `rgba(228, 239, 255, ${0.6 * countryAlpha})`
          ctx.fillText(country.name, at.x, at.y)
        },
      })
    }
  }

  jobs.sort((a, b) => a.priority - b.priority || b.depth - a.depth)
  for (const job of jobs) job.draw()
}

/* ---------------- 画布入口 ---------------- */

export function createGlobeOverlay(target: HTMLCanvasElement): GlobeOverlay {
  const context = target.getContext('2d')
  if (!context) throw new Error('Canvas 2D unavailable')

  let width = 0
  let height = 0
  let scale = 1

  function resize(nextWidth: number, nextHeight: number, nextScale: number): void {
    width = nextWidth
    height = nextHeight
    scale = nextScale
    if (target.width !== nextWidth || target.height !== nextHeight) {
      target.width = nextWidth
      target.height = nextHeight
    }
  }

  function draw(view: OverlayView): void {
    if (!width || !height) return

    const frame: Frame = {
      cx: view.cx,
      cy: view.cy,
      radius: view.radius,
      cyaw: Math.cos(view.yaw),
      syaw: Math.sin(view.yaw),
      cp: Math.cos(view.pitch),
      sp: Math.sin(view.pitch),
      zoom: view.zoom,
      now: view.now,
      reduce: view.reduce,
      width,
      height,
      scale,
    }

    const ctx = context as CanvasRenderingContext2D
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)

    drawBorders(ctx, frame)
    drawChinaBorder(ctx, frame)
    drawRoutes(ctx, frame)
    drawTravelDots(ctx, frame)
    drawCityDots(ctx, frame, smoothstep(2.7, 3.3, view.zoom))
    drawLabels(ctx, frame)

    const [x, y, z] = viewVector(view.marker, view.yaw, view.pitch)
    if (z > 0.02) {
      const sx = view.cx + x * view.radius
      const sy = view.cy - y * view.radius
      ctx.beginPath()
      ctx.arc(sx, sy, 2.6 * scale, 0, TAU)
      ctx.fillStyle = '#ff5a12'
      ctx.fill()
    }
  }

  return { resize, draw }
}
