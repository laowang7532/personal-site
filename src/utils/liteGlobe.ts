/**
 * Canvas 2D 备用地球。
 *
 * 给没有 WebGL、或者 GPU 明显带不动的机器用：经纬线框 + 大气光晕 + 橙色高亮，
 * 和 WebGL 版共享外部的 yaw / pitch / marker / pulse，所以拖动、定位、放大缩小的
 * 交互完全一致，只是画法更省性能（每帧只有几条 Path2D 描边）。
 */

export interface LiteGlobeState {
  yaw: number
  pitch: number
  pulse: number
  marker: readonly [number, number, number]
  /** 舞台的 CSS 缩放倍数：线宽和标记保持屏幕尺寸不变 */
  zoom: number
}

export interface LiteGlobe {
  resize(pixelSize: number, cssSize: number): void
  draw(state: LiteGlobeState): void
}

const TAU = Math.PI * 2
const BASE_RADIUS = 0.8
const MERIDIANS = 12
const PARALLELS = [-60, -30, 0, 30, 60]
const STEP = Math.PI / 60 // 3°
const ALPHAS = [0.1, 0.18, 0.3, 0.45]

interface Polyline {
  points: Float32Array
}

/** 预生成经纬网的单位球坐标，逐帧只做旋转和投影 */
function buildLines(): Polyline[] {
  const lines: Polyline[] = []

  for (let meridian = 0; meridian < MERIDIANS; meridian += 1) {
    const lon = (meridian / MERIDIANS) * TAU
    const sin = Math.sin(lon)
    const cos = Math.cos(lon)
    const points: number[] = []
    for (let lat = -Math.PI / 2; lat <= Math.PI / 2 + 1e-6; lat += STEP) {
      const ring = Math.cos(lat)
      points.push(ring * sin, Math.sin(lat), ring * cos)
    }
    lines.push({ points: new Float32Array(points) })
  }

  for (const latDeg of PARALLELS) {
    const lat = (latDeg * Math.PI) / 180
    const ring = Math.cos(lat)
    const y = Math.sin(lat)
    const points: number[] = []
    for (let lon = 0; lon <= TAU + 1e-6; lon += STEP) {
      points.push(ring * Math.sin(lon), y, ring * Math.cos(lon))
    }
    lines.push({ points: new Float32Array(points) })
  }

  return lines
}

const LINES = buildLines()

export function createLiteGlobe(target: HTMLCanvasElement): LiteGlobe {
  const context = target.getContext('2d')
  if (!context) throw new Error('Canvas 2D unavailable')

  let pixelSize = 0
  let scale = 1

  function resize(next: number, cssSize: number): void {
    pixelSize = next
    scale = cssSize > 0 ? next / cssSize : 1
    if (target.width !== next || target.height !== next) {
      target.width = next
      target.height = next
    }
  }

  function draw(state: LiteGlobeState): void {
    if (!pixelSize) return

    const size = pixelSize
    const cx = size / 2
    const cy = size / 2
    const radius = (size / 2) * BASE_RADIUS
    const zoom = Math.max(1, state.zoom)
    const line = Math.max(1, scale / zoom)
    const ctx = context as CanvasRenderingContext2D

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, size, size)

    // 大气光晕
    const halo = ctx.createRadialGradient(cx, cy, radius * 0.86, cx, cy, radius * 1.14)
    halo.addColorStop(0, 'rgba(59, 130, 246, 0)')
    halo.addColorStop(0.46, 'rgba(59, 130, 246, 0.18)')
    halo.addColorStop(1, 'rgba(59, 130, 246, 0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(cx, cy, radius * 1.14, 0, TAU)
    ctx.fill()

    // 球体本身：左上受光、右下压暗
    const body = ctx.createRadialGradient(
      cx - radius * 0.36,
      cy - radius * 0.4,
      radius * 0.08,
      cx,
      cy,
      radius,
    )
    body.addColorStop(0, '#173f6e')
    body.addColorStop(0.55, '#0a2240')
    body.addColorStop(1, '#04101f')
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, TAU)
    ctx.fill()

    const cyaw = Math.cos(state.yaw)
    const syaw = Math.sin(state.yaw)
    const cp = Math.cos(state.pitch)
    const sp = Math.sin(state.pitch)
    const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]

    for (const line of LINES) {
      const points = line.points
      let px = 0
      let py = 0
      let pz = 0
      let visible = false

      for (let index = 0; index < points.length; index += 3) {
        const vx = points[index] ?? 0
        const vy = points[index + 1] ?? 0
        const vz = points[index + 2] ?? 0

        const x1 = cyaw * vx + syaw * vz
        const z1 = -syaw * vx + cyaw * vz
        const y2 = cp * vy - sp * z1
        const z2 = sp * vy + cp * z1
        const front = z2 > 0.015
        const sx = cx + x1 * radius
        const sy = cy - y2 * radius

        if (front && visible) {
          const depth = (pz + z2) / 2
          const bucket = depth < 0.25 ? 0 : depth < 0.5 ? 1 : depth < 0.78 ? 2 : 3
          const path = paths[bucket] as Path2D
          path.moveTo(px, py)
          path.lineTo(sx, sy)
        }

        px = sx
        py = sy
        pz = z2
        visible = front
      }
    }

    ctx.lineWidth = line
    for (let index = 0; index < paths.length; index += 1) {
      ctx.strokeStyle = `rgba(147, 197, 253, ${ALPHAS[index] ?? 0.3})`
      ctx.stroke(paths[index] as Path2D)
    }

    // 边缘一圈冷色描边，接近 WebGL 版的大气边缘
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.22)'
    ctx.lineWidth = line
    ctx.beginPath()
    ctx.arc(cx, cy, radius - line * 0.5, 0, TAU)
    ctx.stroke()

    // 高亮位置
    const [mvx, mvy, mvz] = state.marker
    const mx1 = cyaw * mvx + syaw * mvz
    const mz1 = -syaw * mvx + cyaw * mvz
    const my2 = cp * mvy - sp * mz1
    const mz2 = sp * mvy + cp * mz1

    if (mz2 > 0) {
      const mx = cx + mx1 * radius
      const my = cy - my2 * radius
      // 高亮的大小按屏幕像素走，放大时不会变成一个大光环
      const glowRadius = (radius * 0.075) / zoom

      const glow = ctx.createRadialGradient(mx, my, 0, mx, my, glowRadius)
      glow.addColorStop(0, 'rgba(255, 94, 20, 0.5)')
      glow.addColorStop(1, 'rgba(255, 94, 20, 0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(mx, my, glowRadius, 0, TAU)
      ctx.fill()

      ctx.fillStyle = '#ff5a12'
      ctx.beginPath()
      ctx.arc(mx, my, Math.max(2 * scale, (radius * 0.013) / zoom), 0, TAU)
      ctx.fill()

      const ring = (radius * (0.05 + 0.12 * state.pulse)) / zoom
      ctx.strokeStyle = `rgba(255, 106, 31, ${(1 - state.pulse) * 0.85})`
      ctx.lineWidth = Math.max(1, (1.4 * scale) / zoom)
      ctx.beginPath()
      ctx.arc(mx, my, ring, 0, TAU)
      ctx.stroke()
    }
  }

  return { resize, draw }
}
