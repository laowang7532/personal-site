<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import earthTextureUrl from '@/assets/earth/earth.webp'
import { useDeck } from '@/composables/useDeck'
import {
  BASE_RADIUS,
  clamp,
  lonLatToLocal,
  nearestAngle,
  pitchFor,
  viewVector,
  yawFor,
} from '@/utils/globeMath'
import type { GlobeOverlay } from '@/utils/globeOverlay'
import type { LiteGlobe } from '@/utils/liteGlobe'

/**
 * 首页封面地球：一个极轻量的 WebGL 球体。
 *
 * - 贴图是 NASA Blue Marble（Natural Earth 数据来源的 public domain 素材），
 *   压成 2048×1024 WebP（约 171 KB），页面空闲后才异步加载，不占首屏带宽；
 * - 全屏三角形 + 片元着色器做光线求交、经纬贴图、昼夜过渡、海面高光与大气边缘，
 *   只有一个 program / 一个 buffer，没有 three.js 或其它三维库；
 * - 国界、标注与飞行线画在铺满视口的屏幕空间 Canvas 2D 层上（globeOverlay.ts），
 *   不跟着舞台缩放一起放大，任何缩放下文字和线条都清晰；翻页时整页在 3D 旋转，
 *   屏空间投影会和球体错位，所以翻页期间隐藏这一层，页面落定后再淡入；
 * - 默认缓慢自转；可以按住拖动旋转；滚轮（或双指捏合、点下方按钮、双击）
 *   只在“全景”和“固定放大态”两档之间切换，与指针位置无关：放大时球体
 *   左缘停在视口 1/3、占页面右侧约 2/3，倍率固定为 6×，镜头同时补偿偏移，
 *   让当前视点落在可见区域中心；再操作一次回到全景；
 * - 缩放动画由 JS 逐帧推进舞台 transform，和屏幕空间矢量层在同一帧计算，
 *   避免“合成器动球、主线程画边界”造成的一两帧错位；动画期间 60fps、
 *   WebGL 绘制分辨率按放大倍数提升，结束后回到 30fps；
 * - 高亮位置优先用 IP 粗略定位（geojs.io，可在 DNT / GPC / 窄屏时跳过），
 *   失败则回落到中国北京；
 * - 如果 WebGL 不可用、是 SwiftShader / llvmpipe 之类的软件渲染、核数内存过低，
 *   或实测帧耗时中位数超过 16ms，就动态加载 Canvas 2D 线框地球（liteGlobe.ts）：
 *   交互、镜头、放大缩小的逻辑完全一样，只是画法更省性能；
 * - 只在封面页激活、画布在视口内、页面在前台时渲染；DPR 上限 2、30fps，
 *   减少动效模式下只画静态帧，拖动与定位仍然可用。
 */

type GlobeMode = 'gl' | 'lite' | 'none'

const canvas = ref<HTMLCanvasElement | null>(null)
const liteCanvas = ref<HTMLCanvasElement | null>(null)
const overlayCanvas = ref<HTMLCanvasElement | null>(null)
const stage = ref<HTMLDivElement | null>(null)
const mode = ref<GlobeMode>('gl')
const focused = ref(false)
const located = ref(false)
const placeLabel = ref('中国')

// ?globe=lite / ?globe=webgl 可强制切换渲染方式，方便对比和排查
const globeParam = new URLSearchParams(window.location.search).get('globe')
const forceLite = globeParam === 'lite'
const forceGL = globeParam === 'webgl'

const { activeIndex, turning } = useDeck()
const active = computed(() => activeIndex.value === 0)
/** 矢量层是否可见：翻页的 3D 旋转期间藏起，等页面落定后再淡入 */
const overlayShown = ref(false)

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const wide = window.matchMedia('(min-width: 1024px)')
const FOCUS_MS = 900
const AUTO_SPIN = 0.00005 // rad/ms，约 125 秒转一圈
const IDLE_RESUME = 2400
const PITCH_LIMIT = 1.25
const MAX_BUFFER = 2048
const MAX_ZOOM = 6

interface EarthPlace {
  lat: number
  lon: number
}

const CHINA: EarthPlace = { lat: 39.9042, lon: 116.4074 }

let markerLocal = lonLatToLocal(CHINA.lat, CHINA.lon)

let gl: WebGLRenderingContext | null = null
let program: WebGLProgram | null = null
let buffer: WebGLBuffer | null = null
let texture: WebGLTexture | null = null
let uniforms: Record<string, WebGLUniformLocation | null> = {}
let textureImage: HTMLImageElement | null = null
let mapReady = false
let mapFade = 0
let textureStarted = false
let locateStarted = false

let yaw = nearestAngle(yawFor(markerLocal) + 0.22, 0)
let pitch = 0.2
let targetYaw = yaw
let targetPitch = pitch
let tweenFromYaw = yaw
let tweenFromPitch = pitch
let tweenStart = 0
let tweenDuration = FOCUS_MS
let tweening = false
let dragging = false
let autoRotate = !reduce
let lastInteraction = 0
let spin = 0
let pulse = 0
let zoomLevel = 1
let panX = 0
let panY = 0
let renderScale = 1
let highFpsUntil = 0
let qualityTimer = 0
/**
 * 缩放的舞台位移由 JS 逐帧推进，和矢量层在同一帧绘制。
 * 交给 CSS transition 的话，球体在合成器上跑、边界在主线程画，两者总差一两帧，
 * 6× 时就是几十像素的错位，看起来像边界追不上球。
 */
interface ViewTween {
  fromZoom: number
  fromPanX: number
  fromPanY: number
  toZoom: number
  toPanX: number
  toPanY: number
  start: number
  duration: number
}
let viewTween: ViewTween | null = null
/** 是否处于手动放大后的固定格局（球体占页面右侧约 2/3） */
let fixedZoomed = false
/** 进入固定放大态前的镜头角度，用于原样退出 */
let restYaw = 0
let restPitch = 0
/** 放大期间是否拖动过镜头；拖动过就保留用户的视角，只补偿布局偏移 */
let fixedDragged = false

let raf = 0
let running = false
let lastFrame = 0
let lastDraw = 0
let pixelSize = 0
let dpr = 1
let onScreen = true

let lite: LiteGlobe | null = null
let liteLoading = false
let globeOverlay: GlobeOverlay | null = null
let overlayLoading = false
let overlayTimer = 0
let benchmarked = false
let benchmarkTimer = 0
let lostTimer = 0

let resizeObserver: ResizeObserver | null = null
let intersection: IntersectionObserver | null = null
let textureTimer = 0
let locateTimer = 0
let locator: AbortController | null = null

let dragX = 0
let dragY = 0
let lastMoveX = 0
let lastMoveTime = 0

const VERTEX = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FRAGMENT = `
precision highp float;

uniform vec2 uRes;
uniform float uYaw;
uniform float uPitch;
uniform float uPulse;
uniform vec3 uMarker;
uniform float uMarkerScale;
uniform sampler2D uMap;
uniform float uMapReady;

const float PI = 3.141592653589793;

vec3 rotY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

vec3 rotX(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);
  p /= ${BASE_RADIUS.toFixed(2)};
  float b = dot(p, p);

  if (b > 1.3) discard;

  // 球体外面留一圈很淡的大气辉光
  if (b > 1.0) {
    float t = sqrt(b) - 1.0;
    float halo = exp(-t * 22.0) * 0.55;
    gl_FragColor = vec4(0.26, 0.5, 0.95, halo);
    return;
  }

  float z = sqrt(1.0 - b);
  vec3 n = vec3(p, z);

  // 视图空间法线转回经纬度
  vec3 local = rotY(rotX(n, -uPitch), -uYaw);
  float lat = asin(clamp(local.y, -1.0, 1.0));
  float lon = atan(local.x, local.z);
  vec2 uv = vec2(0.5 + lon / (2.0 * PI), 0.5 + lat / PI);

  vec3 tex = texture2D(uMap, uv).rgb;
  tex = mix(vec3(0.03, 0.09, 0.17), tex, uMapReady);

  vec3 lightDir = normalize(vec3(-0.5, 0.62, 0.85));
  float day = smoothstep(-0.22, 0.35, dot(n, lightDir));

  vec3 col = tex * (0.18 + 0.82 * day);
  col += vec3(0.012, 0.025, 0.05) * (1.0 - day);

  // 海面高光：用蓝色通道相对红色的强度粗略判断海洋
  float ocean = smoothstep(0.02, 0.3, tex.b - tex.r);
  vec3 halfDir = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, halfDir), 0.0), 42.0) * ocean * day * 0.3;
  col += vec3(0.8, 0.9, 1.0) * spec;

  // 大气边缘
  float rim = pow(1.0 - z, 3.0);
  col += vec3(0.2, 0.45, 0.95) * rim * (0.3 + 0.7 * day);

  // 高亮：常亮小点 + 呼吸扩散环。uMarkerScale 随缩放变小，
  // 让高亮在屏幕上始终保持同样大小，不会在放大后变成一个大光环。
  vec3 marker = normalize(uMarker);
  float md = acos(clamp(dot(n, marker), -1.0, 1.0));
  float ms = uMarkerScale;
  float glow = smoothstep(0.19 * ms, 0.0, md) * 0.18;
  float core = smoothstep(0.05 * ms, 0.014 * ms, md);
  float ringRadius = mix(0.06, 0.17, uPulse) * ms;
  float ring = smoothstep(0.014 * ms, 0.0, abs(md - ringRadius)) * (1.0 - uPulse) * 0.9;
  vec3 markerColor = vec3(1.0, 0.38, 0.12);
  col += markerColor * (glow + ring);
  col = mix(col, markerColor, core);

  // 边缘抗锯齿
  float edge = 1.0 - smoothstep(0.985, 1.0, b);
  gl_FragColor = vec4(col, edge);
}
`

function compile(type: number, source: string): WebGLShader | null {
  if (!gl) return null
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('Globe shader compile failed:', gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function setupGL(): WebGLRenderingContext | null {
  const element = canvas.value
  if (!element) return null

  const context = element.getContext('webgl', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
  })
  if (!context) return null
  gl = context

  const vertex = compile(gl.VERTEX_SHADER, VERTEX)
  const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT)
  if (!vertex || !fragment) return null

  const nextProgram = gl.createProgram()
  if (!nextProgram) return null
  gl.attachShader(nextProgram, vertex)
  gl.attachShader(nextProgram, fragment)
  gl.linkProgram(nextProgram)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)

  if (!gl.getProgramParameter(nextProgram, gl.LINK_STATUS)) {
    console.warn('Globe program link failed:', gl.getProgramInfoLog(nextProgram))
    return null
  }

  program = nextProgram
  gl.useProgram(program)

  const nextBuffer = gl.createBuffer()
  if (!nextBuffer) return null
  gl.bindBuffer(gl.ARRAY_BUFFER, nextBuffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'aPos')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  buffer = nextBuffer

  uniforms = {}
  for (const name of [
    'uRes',
    'uYaw',
    'uPitch',
    'uPulse',
    'uMarker',
    'uMarkerScale',
    'uMap',
    'uMapReady',
  ]) {
    uniforms[name] = gl.getUniformLocation(program, name)
  }
  gl.uniform1i(uniforms.uMap ?? null, 0)

  gl.disable(gl.DEPTH_TEST)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(0, 0, 0, 0)

  const nextTexture = gl.createTexture()
  if (!nextTexture) return null
  texture = nextTexture
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([8, 23, 43, 255]),
  )
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  return context
}

function uploadTexture(): void {
  if (!gl || !texture || !textureImage) return

  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textureImage)
  // 球面 uv 在 ±180° 接缝处导数不连续，mipmap 会自动选到最高层，
  // 在接缝上留下一条平均色的亮线；2048 贴图直接用 LINEAR 就够清晰。
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  mapReady = true
  mapFade = reduce ? 1 : 0
  if (!reduce) startLoop()
  draw(performance.now())
}

function draw(now: number): void {
  pulse = reduce ? 0.35 : (now % 2200) / 2200
  if (mode.value === 'lite') drawLite()
  else drawGlobe()
  drawOverlay(now)
}

/** 矢量层铺满视口，用球体当前在屏幕上的圆心和半径投影，不跟着舞台一起缩放 */
function drawOverlay(now: number): void {
  const element = overlayCanvas.value
  const stageElement = stage.value
  if (!globeOverlay || !element || !stageElement) return
  // 翻页时整页在做 3D 旋转，包围盒被透视压扁，屏空间投影会和球体错位：
  // 这期间不画，等 turning 结束由 revealOverlay() 补一帧再淡入
  if (turning.value) return

  if (!element.width || !element.height) syncOverlaySize()
  if (!element.width || !element.height) return

  const stageRect = stageElement.getBoundingClientRect()
  const overlayRect = element.getBoundingClientRect()
  if (!stageRect.width || !overlayRect.width) return

  // 矢量层画布是 backing px（视网膜屏是 CSS 的 2 倍），投影坐标要一起换算
  const ratio = element.width / Math.max(1, element.clientWidth)
  const stageWidth = stageElement.offsetWidth || stageRect.width
  globeOverlay.draw({
    cx: (stageRect.left + stageRect.width / 2 - overlayRect.left) * ratio,
    cy: (stageRect.top + stageRect.height / 2 - overlayRect.top) * ratio,
    radius: (stageRect.width / 2) * BASE_RADIUS * ratio,
    yaw,
    pitch,
    zoom: stageRect.width / Math.max(1, stageWidth),
    pulse,
    now,
    reduce,
    marker: markerLocal,
  })
}

function drawGlobe(): void {
  if (!gl || !program || !texture || pixelSize === 0) return

  const marker = viewVector(markerLocal, yaw, pitch)
  if (mapReady && mapFade < 1) mapFade = Math.min(1, mapFade + 0.06)

  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.useProgram(program)
  gl.uniform2f(uniforms.uRes ?? null, pixelSize, pixelSize)
  gl.uniform1f(uniforms.uYaw ?? null, yaw)
  gl.uniform1f(uniforms.uPitch ?? null, pitch)
  gl.uniform1f(uniforms.uPulse ?? null, pulse)
  gl.uniform3f(uniforms.uMarker ?? null, marker[0], marker[1], marker[2])
  gl.uniform1f(uniforms.uMarkerScale ?? null, 1 / Math.max(1, zoomLevel))
  gl.uniform1f(uniforms.uMapReady ?? null, mapReady ? mapFade : 0)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}

function drawLite(): void {
  if (!lite) return
  // lite 渲染器内部自己做 yaw / pitch 旋转，传本地坐标即可
  lite.draw({ yaw, pitch, pulse, marker: markerLocal, zoom: zoomLevel })
}

function resize(): void {
  if (mode.value === 'lite') {
    resizeLite()
    return
  }

  const element = canvas.value
  if (!element || !gl || mode.value !== 'gl') return

  const size = Math.max(0, Math.min(element.clientWidth, element.clientHeight))
  if (!size) return

  dpr = Math.min(window.devicePixelRatio || 1, 2)
  const next = Math.min(MAX_BUFFER, Math.round(size * dpr * renderScale))
  if (next === pixelSize) return

  pixelSize = next
  element.width = next
  element.height = next
  gl.viewport(0, 0, next, next)
  draw(performance.now())
}

function resizeLite(): void {
  const element = liteCanvas.value
  if (!element || !lite) return

  const size = Math.max(0, Math.min(element.clientWidth, element.clientHeight))
  if (!size) return

  dpr = Math.min(window.devicePixelRatio || 1, 2)
  const next = Math.min(MAX_BUFFER, Math.round(size * dpr * renderScale))
  if (next === pixelSize) return

  pixelSize = next
  lite.resize(next, size)
  draw(performance.now())
}

function syncOverlaySize(): void {
  const element = overlayCanvas.value
  if (!globeOverlay || !element) return

  const cssWidth = element.clientWidth
  const cssHeight = element.clientHeight
  if (!cssWidth || !cssHeight) return

  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.min(4096, Math.round(cssWidth * ratio))
  const height = Math.min(4096, Math.round(cssHeight * ratio))
  if (element.width === width && element.height === height) return

  element.width = width
  element.height = height
  globeOverlay.resize(width, height, width / cssWidth)
}

function allowed(): boolean {
  if (!active.value || !onScreen || document.hidden || mode.value === 'none') return false
  return mode.value === 'lite' ? lite !== null : gl !== null
}

function startLoop(): void {
  if (running || !allowed()) return
  running = true
  lastFrame = 0
  lastDraw = 0
  raf = requestAnimationFrame(tick)
}

function stopLoop(): void {
  running = false
  cancelAnimationFrame(raf)
}

function tick(now: number): void {
  if (!running) return
  raf = requestAnimationFrame(tick)

  const fast = dragging || viewTween !== null || now < highFpsUntil
  const interval = 1000 / (fast ? 60 : 30)
  // 60Hz 的 rAF 间隔在 16.6~16.8ms 之间抖动，留 1.5ms 容差，
  // 否则偶尔 16.6 < 16.67 会被跳过，60fps 变成一顿一顿的 30fps
  if (now - lastDraw < interval - 1.5) return

  const delta = lastFrame ? Math.min(now - lastFrame, 100) : interval
  lastFrame = now
  lastDraw = now

  if (viewTween) {
    const progress = Math.min(1, (now - viewTween.start) / viewTween.duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    zoomLevel = viewTween.fromZoom + (viewTween.toZoom - viewTween.fromZoom) * eased
    panX = viewTween.fromPanX + (viewTween.toPanX - viewTween.fromPanX) * eased
    panY = viewTween.fromPanY + (viewTween.toPanY - viewTween.fromPanY) * eased

    if (progress >= 1) {
      zoomLevel = viewTween.toZoom
      panX = viewTween.toPanX
      panY = viewTween.toPanY
      viewTween = null
    }
    // 先落 transform 再画矢量层：同一帧读到的包围盒就是当前帧显示的位置
    applyStage()
  }

  if (tweening) {
    const progress = tweenDuration ? Math.min(1, (now - tweenStart) / tweenDuration) : 1
    const eased = 1 - Math.pow(1 - progress, 3)
    yaw = tweenFromYaw + (targetYaw - tweenFromYaw) * eased
    pitch = tweenFromPitch + (targetPitch - tweenFromPitch) * eased

    if (progress >= 1) {
      yaw = targetYaw
      pitch = targetPitch
      tweening = false
    }
  } else if (!dragging) {
    if (Math.abs(spin) > 0.00005) {
      yaw += spin * (delta / 16.67)
      spin *= Math.pow(0.9, delta / 16.67)
      if (Math.abs(spin) < 0.00005) spin = 0
    } else if (!focused.value && autoRotate && !reduce && now - lastInteraction > IDLE_RESUME) {
      yaw += delta * AUTO_SPIN
    }
  }

  draw(now)

  // 减少动效模式下没有持续动画，画完这一帧就停
  if (reduce && !tweening && !viewTween && !dragging && Math.abs(spin) < 0.00005) {
    stopLoop()
  }
}

function sync(): void {
  if (!allowed()) {
    stopLoop()
    return
  }
  if (reduce) draw(performance.now())
  else startLoop()
}

function markInteraction(): void {
  lastInteraction = performance.now()
  autoRotate = !reduce
}

const pointers = new Map<number, { x: number; y: number }>()
let pinching = false
let pinchSpan = 0

function onPointerDown(event: PointerEvent): void {
  if (!allowed() || event.button !== 0) return

  if (event.pointerType === 'touch') {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size >= 2) {
      pinching = true
      dragging = false
      spin = 0
      stage.value?.classList.remove('is-dragging')
      const [a, b] = [...pointers.values()]
      pinchSpan = Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0))
      return
    }
  }

  dragging = true
  tweening = false
  spin = 0
  markInteraction()
  dragX = event.clientX
  dragY = event.clientY
  lastMoveX = event.clientX
  lastMoveTime = performance.now()
  stage.value?.setPointerCapture(event.pointerId)
  stage.value?.classList.add('is-dragging')
  startLoop()
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch' && pointers.has(event.pointerId)) {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pinching && pointers.size >= 2) {
      const [a, b] = [...pointers.values()]
      if (!a || !b) return
      const span = Math.hypot(a.x - b.x, a.y - b.y)
      // 双指捏合同样只在“全景 ⇄ 固定放大态”两档间切换
      if (pinchSpan > 10 && span > 10) {
        const ratio = span / pinchSpan
        if (ratio > 1.05) enterFixedZoom()
        else if (ratio < 0.95 && focused.value) resetView()
      }
      pinchSpan = span
      return
    }
  }

  if (!dragging) return

  if (fixedZoomed) fixedDragged = true
  const now = performance.now()
  const dx = event.clientX - dragX
  const dy = event.clientY - dragY
  dragX = event.clientX
  dragY = event.clientY
  const sensitivity = 1 / Math.max(1, zoomLevel)
  yaw += dx * 0.006 * sensitivity
  pitch = clamp(pitch + dy * 0.005 * sensitivity, -PITCH_LIMIT, PITCH_LIMIT)

  const elapsed = Math.max(1, now - lastMoveTime)
  spin = clamp(((event.clientX - lastMoveX) / elapsed) * 0.1, -0.04, 0.04)
  lastMoveX = event.clientX
  lastMoveTime = now

  markInteraction()
  if (reduce) draw(now)
}

function endDrag(event: PointerEvent): void {
  pointers.delete(event.pointerId)
  if (pointers.size < 2) pinching = false
  if (!dragging) return
  dragging = false
  stage.value?.classList.remove('is-dragging')
  if (stage.value?.hasPointerCapture(event.pointerId)) {
    stage.value.releasePointerCapture(event.pointerId)
  }
  markInteraction()
  if (reduce) draw(performance.now())
}

/* ---------------- 视图：全景与固定放大态 ---------------- */

/** 舞台未缩放时的球心（viewport 坐标） */
function baseCenter(): { x: number; y: number } {
  const element = stage.value
  const wrapper = element?.parentElement
  if (!element || !wrapper) {
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  }
  const rect = wrapper.getBoundingClientRect()
  const width = element.offsetWidth || rect.width
  return { x: rect.left + rect.width / 2, y: rect.top + width / 2 }
}

function applyStage(): void {
  const element = stage.value
  if (!element) return

  if (zoomLevel <= 1.0005 && Math.abs(panX) < 0.5 && Math.abs(panY) < 0.5) {
    zoomLevel = 1
    panX = 0
    panY = 0
    element.style.transform = ''
    return
  }

  element.style.transform = `translate3d(${panX.toFixed(2)}px, ${panY.toFixed(2)}px, 0) scale(${zoomLevel.toFixed(4)})`
}

function setZoomed(value: boolean): void {
  if (focused.value !== value) focused.value = value
}

/**
 * 让定位标记正好落在右侧可见区域中心所需的镜头角度。
 * 先按屏幕横向偏移 u 解出 yaw（x 只受 yaw 影响），再按纬度把俯仰对到
 * 视线水平线上；高纬度点横向够不到面板中心时按边界收敛。
 * 传入目标缩放 / 位移可以在应用之前算出最终角度。
 */
function markerAimAngles(zoomValue = zoomLevel, panValue = panX): { yaw: number; pitch: number } {
  const element = stage.value
  const base = baseCenter()
  const radius = (element?.offsetWidth || 1) * BASE_RADIUS * 0.5 * zoomValue
  const panelCenterX = (window.innerWidth / 3 + window.innerWidth) / 2
  const u = clamp((panelCenterX - (base.x + panValue)) / radius, -0.999, 0.999)

  const lat = Math.asin(clamp(markerLocal[1], -1, 1))
  const lon = Math.atan2(markerLocal[0], markerLocal[2])
  const cosLat = Math.cos(lat) || 1e-6
  const shifted = Math.asin(clamp(u / cosLat, -0.999, 0.999))

  return {
    yaw: shifted - lon,
    pitch: clamp(Math.atan2(Math.sin(lat), cosLat * Math.cos(shifted)), -PITCH_LIMIT, PITCH_LIMIT),
  }
}

/**
 * 固定放大态下，右侧 2/3 可见区域中心相对球心的 yaw 偏移。
 * 放大后球心被推到屏幕右侧，要把镜头往左转同样的角度，当前视点才会落在
 * 可见区域中心；缩回时反向补偿，来回缩放不会改变朝向。
 */
function visibleCenterYawOffset(zoomValue = zoomLevel, panValue = panX): number {
  const element = stage.value
  if (!element) return 0

  const radius = (element.offsetWidth || 1) * BASE_RADIUS * 0.5 * zoomValue
  if (!radius) return 0

  const panelCenterX = (window.innerWidth / 3 + window.innerWidth) / 2
  const ballCenterX = baseCenter().x + panValue
  const u = clamp((panelCenterX - ballCenterX) / radius, -0.999, 0.999)
  return Math.asin(clamp(u / Math.cos(pitch), -1, 1))
}

/** 舞台缩放补间：从当前几何平滑过渡到目标几何 */
function tweenView(toZoom: number, toPanX: number, toPanY: number): void {
  const duration = reduce ? 0 : FOCUS_MS
  if (duration <= 0) {
    viewTween = null
    zoomLevel = toZoom
    panX = toPanX
    panY = toPanY
    applyStage()
    return
  }

  viewTween = {
    fromZoom: zoomLevel,
    fromPanX: panX,
    fromPanY: panY,
    toZoom,
    toPanX,
    toPanY,
    start: performance.now(),
    duration,
  }
  highFpsUntil = Math.max(highFpsUntil, performance.now() + duration + 120)
  startLoop()
}

/**
 * 手动缩放的固定放大态：直接放大到上限，球体左缘停在视口 1/3
 * （占页面约 2/3），并把当前视点转到可见区域中心。
 * 结果只取决于球体本身，和指针在哪儿无关。
 * aimAtMarker 用于“放大到我这里”按钮：镜头飞到高亮位置而不是停在当前视点。
 */
function enterFixedZoom(aimAtMarker = false): void {
  if (fixedZoomed) return
  const element = stage.value
  if (!element) return

  fixedZoomed = true
  fixedDragged = false
  restYaw = yaw
  restPitch = pitch
  setZoomed(true)
  lastInteraction = performance.now()
  spin = 0
  window.clearTimeout(qualityTimer)
  highFpsUntil = performance.now() + FOCUS_MS + 120

  // 聚焦后底部说明条会变成胶囊，挤动 hero-globe 的 flex 布局；
  // 等这次 DOM 更新落定再量球心，否则 panY 会差几个像素
  void nextTick(() => {
    if (!fixedZoomed || !stage.value) return

    const base = baseCenter()
    const radius = (element.offsetWidth || 1) * BASE_RADIUS * 0.5 * MAX_ZOOM
    const toPanX = window.innerWidth / 3 + radius - base.x
    const toPanY = window.innerHeight / 2 - base.y

    if (aimAtMarker) {
      const aim = markerAimAngles(MAX_ZOOM, toPanX)
      targetYaw = nearestAngle(aim.yaw, yaw)
      targetPitch = aim.pitch
    } else {
      targetYaw = yaw + visibleCenterYawOffset(MAX_ZOOM, toPanX)
      targetPitch = pitch
    }
    tweenFromYaw = yaw
    tweenFromPitch = pitch
    tweenStart = performance.now()
    tweenDuration = reduce ? 0 : FOCUS_MS
    tweening = !reduce

    // 放大后的球体需要更高的绘制分辨率，先升采样再开始缩放
    if (mode.value === 'gl') {
      renderScale = Math.min(2.5, MAX_ZOOM)
      resize()
    }

    tweenView(MAX_ZOOM, toPanX, toPanY)

    if (reduce) {
      yaw = targetYaw
      pitch = targetPitch
      draw(performance.now())
    } else {
      startLoop()
    }
  })
}

/** 回到全景：缩放、位移和固定放大态的镜头补偿一起复位 */
function resetView(): void {
  // 双击会在同一个 tick 里先进入再退出；布局还没应用时 zoomLevel 仍是 1，
  // 此时不能按放大后的球心去补偿镜头，否则会凭空转一个角度
  const zoomed = fixedZoomed && zoomLevel > 1
  const offset = zoomed ? visibleCenterYawOffset() : 0
  lastInteraction = performance.now()
  spin = 0
  window.clearTimeout(qualityTimer)
  fixedZoomed = false
  setZoomed(false)
  tweenView(1, 0, 0)

  if (zoomed) {
    if (fixedDragged) {
      // 放大期间用户自己转过地球：保留视角，只抵消布局造成的偏移
      targetYaw = yaw - offset
      targetPitch = pitch
    } else {
      // 否则原样还原进入前的角度（按钮进入时镜头飞过，不能只减偏移）
      targetYaw = nearestAngle(restYaw, yaw)
      targetPitch = clamp(restPitch, -PITCH_LIMIT, PITCH_LIMIT)
    }
    tweenFromYaw = yaw
    tweenFromPitch = pitch
    tweenStart = performance.now()
    tweenDuration = reduce ? 0 : FOCUS_MS
    tweening = !reduce && active.value
    if (!tweening) {
      yaw = targetYaw
      pitch = targetPitch
    }
  } else {
    tweening = false
  }

  qualityTimer = window.setTimeout(
    () => {
      renderScale = 1
      resize()
    },
    reduce ? 30 : FOCUS_MS + 100,
  )

  if (reduce) draw(performance.now())
  else startLoop()
}

function onWheel(event: WheelEvent): void {
  if (!allowed()) return
  // 地球上的滚轮只缩放球体，不翻页
  event.preventDefault()
  event.stopPropagation()

  const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1
  const delta = event.deltaY * multiplier
  if (Math.abs(delta) < 2) return

  if (delta < 0) enterFixedZoom()
  else if (focused.value) resetView()
}

function toggleFocus(): void {
  if (fixedZoomed) resetView()
  else enterFixedZoom()
}

/** “放大到我这里”按钮：进入固定放大态时对准定位标记 */
function focusHere(): void {
  if (fixedZoomed) resetView()
  else enterFixedZoom(true)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.key !== 'Escape' || !focused.value) return
  event.preventDefault()
  toggleFocus()
}

/* ---------------- 位置：IP 粗略定位，失败回落中国 ---------------- */

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['zh-CN'], { type: 'region' })
  } catch {
    return null
  }
})()

function localizedCountry(code: string | undefined, fallback: string | undefined): string {
  if (code && regionNames) {
    try {
      const name = regionNames.of(code)
      if (name) return name
    } catch {
      // 继续用接口返回的国家名
    }
  }
  return fallback || '当前位置'
}

function applyPlace(lat: number, lon: number, label: string, resolved: boolean): void {
  markerLocal = lonLatToLocal(lat, lon)
  placeLabel.value = label
  located.value = resolved

  if (focused.value) {
    // 固定放大态下只有右侧 2/3 可见，要按屏幕投影反解角度，标记才落在面板中心
    const aim = fixedZoomed
      ? markerAimAngles()
      : {
          yaw: yawFor(markerLocal),
          pitch: clamp(pitchFor(markerLocal), -PITCH_LIMIT, PITCH_LIMIT),
        }
    targetYaw = nearestAngle(aim.yaw, yaw)
    targetPitch = aim.pitch
    tweenFromYaw = yaw
    tweenFromPitch = pitch
    tweenStart = performance.now()
    tweenDuration = reduce ? 0 : 600
    tweening = !reduce

    if (reduce) {
      yaw = targetYaw
      pitch = targetPitch
      draw(performance.now())
    } else {
      highFpsUntil = performance.now() + 700
      startLoop()
    }
  } else if (reduce) {
    draw(performance.now())
  }
}

function locateVisitor(): void {
  if (typeof fetch !== 'function' || !wide.matches || !navigator.onLine) return

  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }
  if (nav.doNotTrack === '1' || nav.globalPrivacyControl) return

  locator?.abort()
  locator = new AbortController()
  const timer = window.setTimeout(() => locator?.abort(), 4000)

  fetch('https://get.geojs.io/v1/ip/geo.json', {
    signal: locator.signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
    .then(response => (response.ok ? response.json() : null))
    .then(data => {
      if (!data) return
      const lat = Number.parseFloat(String(data.latitude))
      const lon = Number.parseFloat(String(data.longitude))
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return

      const label = localizedCountry(
        typeof data.country_code === 'string' ? data.country_code : undefined,
        typeof data.country === 'string' ? data.country : undefined,
      )
      applyPlace(lat, lon, label, true)
    })
    .catch(() => {
      // 定位失败就保留中国北京的高亮，不影响地球本身
    })
    .finally(() => window.clearTimeout(timer))
}

function scheduleLocate(): void {
  if (locateStarted || located.value || !wide.matches) return
  locateStarted = true
  locateTimer = window.setTimeout(locateVisitor, 1400)
}

/* ---------------- 贴图：空闲后异步加载 ---------------- */

function loadTexture(): void {
  const image = new Image()
  image.decoding = 'async'
  image.onload = () => {
    textureImage = image
    if (gl) uploadTexture()
  }
  image.src = earthTextureUrl
}

function scheduleTexture(): void {
  // 备用渲染是纯线框，不需要这张 65KB 的贴图
  if (textureStarted || mode.value === 'lite' || !wide.matches) return
  textureStarted = true
  const delay = document.readyState === 'complete' ? 600 : 1500
  textureTimer = window.setTimeout(loadTexture, delay)
}

function onWideChange(): void {
  if (!wide.matches) {
    stopLoop()
    return
  }
  initGL()
  resize()
  scheduleTexture()
  scheduleLocate()
  scheduleOverlay()
  sync()
}

/* ---------------- 渲染方式：WebGL 优先，机器带不动就换 Canvas 2D ---------------- */

/** 核数或内存特别低的机器，直接跳过 WebGL，省得风扇转起来 */
function weakHardware(): boolean {
  const cores = navigator.hardwareConcurrency ?? 8
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  return cores <= 2 || memory <= 2
}

/** SwiftShader / llvmpipe 这类软件渲染器基本告别实时球体 */
function softwareGL(context: WebGLRenderingContext): boolean {
  try {
    const info = context.getExtension('WEBGL_debug_renderer_info')
    if (!info) return false
    const renderer = String(context.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '')
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)
  } catch {
    return false
  }
}

function releaseGL(): void {
  const context = gl
  if (context) {
    try {
      context.deleteProgram(program)
      context.deleteBuffer(buffer)
      context.deleteTexture(texture)
      context.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      // 上下文可能已经丢了，忽略释放失败
    }
  }
  gl = null
  program = null
  buffer = null
  texture = null
  uniforms = {}
  mapReady = false
  mapFade = 0
  pixelSize = 0
}

async function switchToLite(): Promise<void> {
  if (mode.value === 'lite' || mode.value === 'none' || liteLoading) return
  liteLoading = true
  window.clearTimeout(benchmarkTimer)
  window.clearTimeout(textureTimer)
  mode.value = 'lite'
  renderScale = 1
  stopLoop()
  releaseGL()

  try {
    const { createLiteGlobe } = await import('@/utils/liteGlobe')
    const element = liteCanvas.value
    if (!element) {
      liteLoading = false
      return
    }
    lite = createLiteGlobe(element)
    liteLoading = false
    resize()
    draw(performance.now())
    sync()
  } catch {
    liteLoading = false
    mode.value = 'none'
  }
}

/** 机器可能性能够，但旧 GPU 实际画不动：空闲时量一次真实帧耗时，超了就降级 */
function scheduleBenchmark(): void {
  if (forceGL || benchmarked) return
  window.clearTimeout(benchmarkTimer)
  // 等加载彩蛋（4.4s）结束再测，避免 finish() 的停顿卡到翻页动画
  benchmarkTimer = window.setTimeout(runBenchmark, 5200)
}

function runBenchmark(): void {
  if (benchmarked || mode.value !== 'gl' || !gl) return
  if (document.hidden) {
    benchmarkTimer = window.setTimeout(runBenchmark, 2000)
    return
  }
  benchmarked = true

  try {
    // 先画一帧热身，再取 4 帧的中位数：偶发的调度抖动不至于误判
    draw(performance.now())
    gl.finish()

    const times: number[] = []
    for (let index = 0; index < 4; index += 1) {
      const frameStart = performance.now()
      draw(performance.now())
      gl.finish()
      times.push(performance.now() - frameStart)
    }
    times.sort((a, b) => a - b)
    const median = ((times[1] ?? 0) + (times[2] ?? 0)) / 2

    // 聚焦动画是 60fps 且绘制分辨率更高，超过 16ms 就换更省性能的线框
    if (median > 16) void switchToLite()
  } catch {
    void switchToLite()
  }
}

/**
 * 页面落定后才显示矢量层：先按当前视角补画一帧，等这一帧真正提交后再淡入，
 * 避免翻页回来时闪一下旧视角的边界。
 */
function revealOverlay(): void {
  if (!globeOverlay || !active.value || turning.value) return
  draw(performance.now())
  requestAnimationFrame(() => {
    if (globeOverlay && active.value && !turning.value) overlayShown.value = true
  })
}

/** 矢量层（国界、标注、飞行线）单独异步加载，首屏不需要 */
function scheduleOverlay(): void {
  if (globeOverlay || overlayLoading || !wide.matches) return
  window.clearTimeout(overlayTimer)
  overlayTimer = window.setTimeout(
    () => void loadOverlay(),
    document.readyState === 'complete' ? 600 : 1200,
  )
}

async function loadOverlay(): Promise<void> {
  if (globeOverlay || overlayLoading || !wide.matches) return
  overlayLoading = true

  try {
    const { createGlobeOverlay } = await import('@/utils/globeOverlay')
    const element = overlayCanvas.value
    if (!element) return
    globeOverlay = createGlobeOverlay(element)
    syncOverlaySize()
    revealOverlay()
  } catch {
    // 矢量层加载失败只是少一层标注，不影响地球本身
  } finally {
    overlayLoading = false
  }
}

/* ---------------- 生命周期 ---------------- */

/** 首次进入宽屏时才创建 WebGL 上下文；手机端不初始化，也不下载贴图 */
function initGL(): void {
  if (gl || mode.value !== 'gl') return
  if (forceLite || (!forceGL && weakHardware())) {
    void switchToLite()
    return
  }

  const element = canvas.value
  const context = setupGL()
  if (!context) {
    void switchToLite()
    return
  }
  if (!forceGL && softwareGL(context)) {
    void switchToLite()
    return
  }

  element?.addEventListener('webglcontextlost', onContextLost)
  element?.addEventListener('webglcontextrestored', onContextRestored)

  resize()
  draw(performance.now())
  scheduleBenchmark()
}

function onContextLost(event: Event): void {
  event.preventDefault()
  mapReady = false
  mapFade = 0
  stopLoop()

  // 有些环境丢了上下文就不会再恢复，等 2.5s 还没回来就切备用渲染
  window.clearTimeout(lostTimer)
  lostTimer = window.setTimeout(() => {
    if (mode.value === 'gl') void switchToLite()
  }, 2500)
}

function onContextRestored(): void {
  window.clearTimeout(lostTimer)
  if (mode.value !== 'gl') return

  pixelSize = 0
  if (!setupGL()) {
    void switchToLite()
    return
  }
  if (textureImage) uploadTexture()
  resize()
  sync()
}

function onWindowResize(): void {
  // 缩到地球被隐藏的宽度时，顺手退出聚焦，别让贴纸一直压暗
  if (focused.value && !wide.matches) {
    toggleFocus()
    return
  }

  const element = stage.value
  if (fixedZoomed && element) {
    // 窗口尺寸变化时直接跳到新布局；正在跑的缩放补间目标已失效，一并取消
    viewTween = null
    const previousOffset = visibleCenterYawOffset()
    const base = baseCenter()
    const radius = (element.offsetWidth || 1) * BASE_RADIUS * 0.5 * MAX_ZOOM
    zoomLevel = MAX_ZOOM
    panX = window.innerWidth / 3 + radius - base.x
    panY = window.innerHeight / 2 - base.y
    applyStage()
    // 窗口变化会改变球心位置，镜头跟着补偿，可见区域中心仍是原来的视点
    yaw += visibleCenterYawOffset() - previousOffset
  }
  resize()
  syncOverlaySize()
  // 减少动效时没有持续循环，尺寸变化后补一帧，避免矢量层被清空
  if (reduce) draw(performance.now())
}

watch(active, value => {
  // 离开封面页时退出聚焦，避免贴纸一直处于压暗状态
  if (!value && focused.value) toggleFocus()
  sync()
})
watch([active, turning], ([isActive, isTurning]) => {
  if (!isActive || isTurning) {
    overlayShown.value = false
    return
  }
  revealOverlay()
})
watch(focused, value => {
  document.documentElement.classList.toggle('globe-focus', value)
})

onMounted(() => {
  const element = canvas.value
  // 观察舞台而不是 WebGL 画布：切到备用渲染后 WebGL 画布是 display:none，
  // 用画布做可见性判断会让备用渲染永远不启动
  const target = stage.value ?? element
  if (!target) return

  if ('IntersectionObserver' in window) {
    intersection = new IntersectionObserver(
      entries => {
        onScreen = entries[0]?.isIntersecting ?? true
        sync()
      },
      { threshold: 0 },
    )
    intersection.observe(target)
  }

  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(onWindowResize)
    resizeObserver.observe(target)
  }
  window.addEventListener('resize', onWindowResize)

  document.addEventListener('visibilitychange', sync)
  document.addEventListener('keydown', onKeydown)
  wide.addEventListener('change', onWideChange)

  if (wide.matches) {
    initGL()
    scheduleTexture()
    scheduleLocate()
    scheduleOverlay()
    if (!reduce) startLoop()
  }
})

onBeforeUnmount(() => {
  stopLoop()
  window.clearTimeout(textureTimer)
  window.clearTimeout(locateTimer)
  window.clearTimeout(qualityTimer)
  window.clearTimeout(benchmarkTimer)
  window.clearTimeout(lostTimer)
  window.clearTimeout(overlayTimer)
  document.documentElement.classList.remove('globe-focus')
  locator?.abort()
  intersection?.disconnect()
  resizeObserver?.disconnect()
  window.removeEventListener('resize', onWindowResize)
  document.removeEventListener('visibilitychange', sync)
  document.removeEventListener('keydown', onKeydown)
  wide.removeEventListener('change', onWideChange)

  const element = canvas.value
  element?.removeEventListener('webglcontextlost', onContextLost)
  element?.removeEventListener('webglcontextrestored', onContextRestored)

  releaseGL()
  lite = null
  globeOverlay = null
})
</script>

<template>
  <div
    ref="stage"
    class="globe-stage"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="endDrag"
    @pointercancel="endDrag"
    @wheel="onWheel"
    @dblclick="toggleFocus"
  >
    <canvas v-show="mode === 'gl'" ref="canvas" class="globe-canvas" aria-hidden="true" />
    <canvas
      v-show="mode === 'lite'"
      ref="liteCanvas"
      class="globe-canvas"
      aria-hidden="true"
    />
    <div v-if="mode === 'none'" class="globe-fallback" aria-hidden="true" />
  </div>

  <canvas
    ref="overlayCanvas"
    class="globe-overlay"
    :class="{ 'is-shown': overlayShown }"
    aria-hidden="true"
  />

  <div class="globe-caption" :class="{ 'is-focused': focused }">
    <span class="globe-place">
      <i aria-hidden="true" />
      {{ located ? `你在这里 · ${placeLabel}` : `位置 · ${placeLabel}` }}
    </span>
    <button class="globe-action" type="button" :aria-pressed="focused" @click="focusHere">
      {{ focused ? '回到全景' : located ? '放大到我这里' : '放大到中国' }}
    </button>
  </div>
</template>
