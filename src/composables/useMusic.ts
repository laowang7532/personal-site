import { computed, ref, watch } from 'vue'

export interface MusicTrack {
  id: string
  title: string
  artist: string
  url: string
  file: string
  cover?: string
}

/**
 * 音乐素材放在 src/assets/music/ 下即可，构建时会自动收集。
 * 文件名约定：「歌名 - 歌手.mp3」，前面的序号会被忽略。
 * 同名封面图（jpg / png / webp）会自动作为唱片封面。
 */
const audioModules = import.meta.glob('@/assets/music/*.{mp3,ogg,m4a,wav,flac}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const coverModules = import.meta.glob('@/assets/music/*.{jpg,jpeg,png,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

function stemOf(path: string): string {
  return (path.split('/').pop() ?? '').replace(/\.[^.]+$/, '')
}

function cleanStem(stem: string): string {
  return stem.replace(/^\s*\d{1,2}[\s._-]+/, '').trim()
}

function buildTracks(): MusicTrack[] {
  const covers = new Map<string, string>()
  for (const [path, url] of Object.entries(coverModules)) {
    covers.set(cleanStem(stemOf(path)).toLowerCase(), url)
  }

  return Object.entries(audioModules)
    .map(([path, url]) => {
      const file = path.split('/').pop() ?? ''
      const stem = cleanStem(stemOf(path))
      const parts = stem.split(/\s+[-–—]\s+/).map(part => part.trim()).filter(Boolean)
      const title = parts[0] || stem || '未命名音乐'
      const artist = parts.slice(1).join(' · ') || '未知艺术家'
      return {
        id: stem.toLowerCase(),
        title,
        artist,
        url,
        file,
        cover: covers.get(stem.toLowerCase()),
      }
    })
    .sort((a, b) => a.file.localeCompare(b.file, 'zh-CN', { numeric: true }))
}

const tracks = buildTracks()

const STORAGE_VISIBLE = 'personal-site:music-player'
const STORAGE_VOLUME = 'personal-site:music-volume'

function readVisible(): boolean {
  try {
    return localStorage.getItem(STORAGE_VISIBLE) === '1'
  } catch {
    return false
  }
}

function readVolume(): number {
  try {
    const value = Number(localStorage.getItem(STORAGE_VOLUME))
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0.65
  } catch {
    return 0.65
  }
}

const trackIndex = ref(0)
const playing = ref(false)
const loading = ref(false)
const playerVisible = ref(readVisible())
const volume = ref(readVolume())
const muted = ref(false)
const duration = ref(0)
const position = ref(0)
const error = ref('')

const current = computed<MusicTrack | null>(() => tracks[trackIndex.value] ?? null)
const hasTracks = computed(() => tracks.length > 0)

let audio: HTMLAudioElement | null = null
let loadedUrl = ''
let frame = 0
let mediaSessionBound = false

function stopFrame(): void {
  if (frame) cancelAnimationFrame(frame)
  frame = 0
}

function tick(): void {
  if (!audio) return
  position.value = audio.currentTime
  frame = requestAnimationFrame(tick)
}

function syncSession(): void {
  if (!('mediaSession' in navigator) || !current.value) return
  const track = current.value
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: '小王收藏',
      artwork: track.cover ? [{ src: track.cover, sizes: '512x512' }] : [],
    })
    navigator.mediaSession.playbackState = playing.value ? 'playing' : 'paused'
  } catch {
    // 部分浏览器不支持 MediaMetadata，忽略
  }
}

function bindMediaSession(): void {
  if (mediaSessionBound || !('mediaSession' in navigator)) return
  mediaSessionBound = true
  const session = navigator.mediaSession
  try {
    session.setActionHandler('play', () => play())
    session.setActionHandler('pause', () => pause())
    session.setActionHandler('previoustrack', () => previous())
    session.setActionHandler('nexttrack', () => next())
  } catch {
    // 浏览器只支持部分 action，忽略
  }
}

function ensureAudio(): HTMLAudioElement | null {
  if (!current.value) return null

  if (!audio) {
    audio = new Audio()
    audio.preload = 'metadata'
    audio.volume = volume.value

    audio.addEventListener('loadedmetadata', () => {
      duration.value = Number.isFinite(audio?.duration) ? (audio?.duration ?? 0) : 0
    })
    audio.addEventListener('timeupdate', () => {
      if (audio) position.value = audio.currentTime
    })
    audio.addEventListener('play', () => {
      playing.value = true
      loading.value = false
      error.value = ''
      stopFrame()
      frame = requestAnimationFrame(tick)
      syncSession()
    })
    audio.addEventListener('pause', () => {
      playing.value = false
      stopFrame()
      syncSession()
    })
    audio.addEventListener('ended', () => {
      if (tracks.length > 1) next()
      else {
        playing.value = false
        position.value = duration.value
        stopFrame()
      }
    })
    audio.addEventListener('error', () => {
      playing.value = false
      loading.value = false
      error.value = '音乐加载失败，请检查 src/assets/music/ 里的文件'
      stopFrame()
    })
    bindMediaSession()
  }

  if (loadedUrl !== current.value.url) {
    loadedUrl = current.value.url
    audio.src = current.value.url
    audio.loop = tracks.length <= 1
    duration.value = 0
    position.value = 0
    error.value = ''
    audio.load()
  }
  audio.volume = muted.value ? 0 : volume.value
  return audio
}

function play(): void {
  if (!hasTracks.value) return
  const element = ensureAudio()
  if (!element) return
  loading.value = true
  error.value = ''
  void element
    .play()
    .then(() => {
      loading.value = false
    })
    .catch(() => {
      // 自动播放被拦截或文件不可播放：保持暂停，等用户再点一次
      loading.value = false
      playing.value = false
    })
}

function pause(): void {
  audio?.pause()
}

function togglePlay(): void {
  if (playing.value) pause()
  else play()
}

function selectTrack(nextIndex: number, autoplay = true): void {
  if (!tracks.length) return
  const normalized = ((nextIndex % tracks.length) + tracks.length) % tracks.length
  trackIndex.value = normalized
  const element = ensureAudio()
  if (!element) return
  if (autoplay) play()
  else {
    pause()
    position.value = 0
  }
  syncSession()
}

function next(): void {
  if (tracks.length < 2) {
    if (tracks.length === 1) selectTrack(0)
    return
  }
  selectTrack(trackIndex.value + 1)
}

function previous(): void {
  if (tracks.length < 2) {
    if (tracks.length === 1) selectTrack(0)
    return
  }
  // 播放超过 3 秒时先回到本曲开头
  if (audio && audio.currentTime > 3) {
    seek(0)
    return
  }
  selectTrack(trackIndex.value - 1)
}

function seek(seconds: number): void {
  if (!audio) return
  const value = Math.max(0, Math.min(duration.value || 0, seconds))
  audio.currentTime = value
  position.value = value
}

function setVolume(value: number): void {
  volume.value = Math.max(0, Math.min(1, value))
  if (muted.value && volume.value > 0) muted.value = false
  if (audio) audio.volume = muted.value ? 0 : volume.value
}

function toggleMute(): void {
  muted.value = !muted.value
  if (audio) audio.volume = muted.value ? 0 : volume.value
}

/** 打开播放器：在同一次用户手势里开始播放，绕开自动播放限制。 */
function openPlayer(): void {
  playerVisible.value = true
  if (hasTracks.value && !playing.value) play()
}

function closePlayer(): void {
  playerVisible.value = false
}

function togglePlayer(): void {
  if (playerVisible.value) closePlayer()
  else openPlayer()
}

/** 展开的播放器刷新后只预取元信息，不擅自出声。 */
function primePlayer(): void {
  if (!playerVisible.value || !hasTracks.value) return
  ensureAudio()
  syncSession()
}

watch(playerVisible, value => {
  try {
    localStorage.setItem(STORAGE_VISIBLE, value ? '1' : '0')
  } catch {
    // 忽略持久化失败
  }
})

watch(volume, value => {
  try {
    localStorage.setItem(STORAGE_VOLUME, String(value))
  } catch {
    // 忽略持久化失败
  }
})

export function formatMusicTime(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0:00'
  const total = Math.floor(value)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function useMusic() {
  return {
    tracks,
    hasTracks,
    current,
    trackIndex,
    playing,
    loading,
    playerVisible,
    volume,
    muted,
    duration,
    position,
    error,
    play,
    pause,
    togglePlay,
    next,
    previous,
    selectTrack,
    seek,
    setVolume,
    toggleMute,
    openPlayer,
    closePlayer,
    togglePlayer,
    primePlayer,
    formatMusicTime,
  }
}
