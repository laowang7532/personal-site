<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { formatMusicTime, useMusic } from '@/composables/useMusic'

const {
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
  togglePlay,
  next,
  previous,
  selectTrack,
  seek,
  setVolume,
  toggleMute,
  closePlayer,
  primePlayer,
} = useMusic()

const playlistOpen = ref(false)
const isDev = import.meta.env.DEV

const progress = computed(() =>
  duration.value > 0 ? Math.min(100, (position.value / duration.value) * 100) : 0,
)
const volumeProgress = computed(() => (muted.value ? 0 : volume.value * 100))

function onSeek(event: Event): void {
  seek(Number((event.target as HTMLInputElement).value))
}

function onVolume(event: Event): void {
  setVolume(Number((event.target as HTMLInputElement).value))
}

function playAt(index: number): void {
  selectTrack(index, true)
}

onMounted(primePlayer)
</script>

<template>
  <Transition name="music-rise">
    <aside
      v-if="playerVisible"
      class="music-player"
      aria-label="背景音乐播放器"
      @wheel.stop
      @touchstart.stop
    >
      <button class="music-close" type="button" aria-label="收起播放器" @click="closePlayer">
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </button>

      <div class="music-top">
        <div class="music-disc" :class="{ 'is-playing': playing }" aria-hidden="true">
          <span class="music-grooves" />
          <span class="music-label">
            <img v-if="current?.cover" :src="current.cover" alt="" draggable="false" />
            <svg v-else viewBox="0 0 24 24" fill="none">
              <path
                d="M9 18.5V6.2l10-2v11.6"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linejoin="round"
              />
              <circle cx="6.6" cy="18.5" r="2.6" stroke="currentColor" stroke-width="1.6" />
              <circle cx="16.6" cy="15.8" r="2.6" stroke="currentColor" stroke-width="1.6" />
            </svg>
          </span>
          <span class="music-hole" />
        </div>

        <div class="music-meta">
          <span class="music-kicker">
            <i class="music-live" :class="{ 'is-on': playing }" />
            {{ playing ? 'NOW PLAYING' : 'BACKGROUND MUSIC' }}
          </span>
          <p class="music-title">{{ current?.title ?? '还没有音乐' }}</p>
          <p class="music-artist">
            {{ current?.artist ?? '把喜欢的歌放进来，它会一直陪着你' }}
          </p>
        </div>
      </div>

      <div v-if="hasTracks" class="music-progress">
        <span class="music-time">{{ formatMusicTime(position) }}</span>
        <input
          class="music-range"
          type="range"
          min="0"
          :max="duration || 0"
          step="0.1"
          :value="position"
          :style="{ '--range-progress': `${progress}%` }"
          aria-label="播放进度"
          :disabled="!duration"
          @input="onSeek"
        />
        <span class="music-time">{{ formatMusicTime(duration) }}</span>
      </div>

      <p v-if="error && hasTracks" class="music-error">{{ error }}</p>

      <div v-else-if="!hasTracks" class="music-empty">
        <span class="music-empty-title">音乐正在路上</span>
        <code v-if="isDev">src/assets/music/歌名 - 歌手.mp3</code>
        <span v-else class="music-empty-hint">下一首循环，会一直陪着你</span>
      </div>

      <div class="music-controls">
        <div class="music-buttons">
          <button
            class="music-btn"
            type="button"
            aria-label="上一首"
            :disabled="!hasTracks || tracks.length < 2"
            @click="previous"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M7 5v14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              <path d="M18 6.5 9.5 12l8.5 5.5z" fill="currentColor" />
            </svg>
          </button>

          <button
            class="music-play"
            type="button"
            :aria-label="playing ? '暂停' : '播放'"
            :disabled="!hasTracks"
            @click="togglePlay"
          >
            <svg v-if="loading" class="music-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 3a9 9 0 1 1-8.4 5.8"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              />
            </svg>
            <svg v-else-if="playing" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M9 6v12M15 6v12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M9 6.6 18 12 9 17.4z" fill="currentColor" />
            </svg>
          </button>

          <button
            class="music-btn"
            type="button"
            aria-label="下一首"
            :disabled="!hasTracks || tracks.length < 2"
            @click="next"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M17 5v14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              <path d="M6 6.5 14.5 12 6 17.5z" fill="currentColor" />
            </svg>
          </button>

          <button
            class="music-btn music-list-toggle"
            type="button"
            aria-label="播放列表"
            :aria-expanded="playlistOpen"
            :disabled="!hasTracks"
            @click="playlistOpen = !playlistOpen"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 7h11M4 12h11M4 17h7M18 15.5v-6l3 1"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <circle cx="16.4" cy="17.2" r="1.9" stroke="currentColor" stroke-width="1.7" />
            </svg>
            <span v-if="tracks.length" class="music-count">{{ tracks.length }}</span>
          </button>
        </div>

        <div v-if="hasTracks" class="music-volume">
          <button
            class="music-btn"
            type="button"
            :aria-label="muted ? '取消静音' : '静音'"
            @click="toggleMute"
          >
            <svg v-if="muted" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 9v6h4l5 4V5L9 9H5zM17 9.5l4 5M21 9.5l-4 5"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 9v6h4l5 4V5L9 9H5zM17 8.8a4.6 4.6 0 0 1 0 6.4M19.6 6.2a8 8 0 0 1 0 11.6"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <input
            class="music-range is-volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            :value="muted ? 0 : volume"
            :style="{ '--range-progress': `${volumeProgress}%` }"
            aria-label="音量"
            @input="onVolume"
          />
        </div>
      </div>

      <Transition name="music-list">
        <div v-if="playlistOpen && hasTracks" class="music-playlist">
          <span class="music-playlist-head">播放列表 · {{ tracks.length }} 首</span>
          <button
            v-for="(track, index) in tracks"
            :key="track.id"
            class="music-track-row"
            :class="{ 'is-current': index === trackIndex }"
            type="button"
            @click="playAt(index)"
          >
            <span class="music-track-index">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="music-track-names">
              <b>{{ track.title }}</b>
              <small>{{ track.artist }}</small>
            </span>
            <span v-if="index === trackIndex && playing" class="music-eq" aria-hidden="true">
              <i /><i /><i />
            </span>
          </button>
        </div>
      </Transition>

      <p class="music-hint">点音符贴纸，可以收起 / 展开播放器</p>
    </aside>
  </Transition>
</template>

<style scoped>
.music-player {
  position: fixed;
  left: max(18px, calc(var(--pad) * 0.35));
  bottom: 24px;
  z-index: 555;
  width: min(376px, calc(100vw - 36px));
  padding: 18px 18px 14px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background:
    radial-gradient(120% 100% at 0% 0%, rgba(var(--orange-rgb), 0.1), transparent 58%),
    var(--tooltip-bg);
  backdrop-filter: blur(18px) saturate(1.1);
  -webkit-backdrop-filter: blur(18px) saturate(1.1);
  box-shadow:
    0 26px 70px var(--shadow-sheet),
    0 1px 0 rgba(255, 255, 255, 0.05) inset;
  color: var(--ink);
}

.music-close {
  position: absolute;
  top: 10px;
  right: 10px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  transition:
    color 0.2s,
    border-color 0.2s,
    transform 0.25s var(--ease);
}

.music-close:hover {
  color: var(--ink);
  border-color: var(--line);
  transform: rotate(90deg);
}

.music-close svg {
  width: 12px;
  height: 12px;
}

.music-top {
  display: flex;
  align-items: center;
  gap: 15px;
  padding-right: 22px;
}

.music-disc {
  position: relative;
  flex: none;
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background:
    repeating-radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.05) 0 1px, transparent 1px 4px),
    radial-gradient(circle at 38% 30%, #3a3430, #14100e 68%);
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.38),
    0 0 0 1px rgba(255, 255, 255, 0.08) inset;
  animation: music-spin 7.5s linear infinite;
  animation-play-state: paused;
}

.music-disc.is-playing {
  animation-play-state: running;
}

.music-grooves {
  position: absolute;
  inset: 7px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.music-label {
  position: absolute;
  inset: 19px;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 50%;
  background:
    radial-gradient(circle at 34% 30%, rgba(255, 255, 255, 0.28), transparent 46%),
    linear-gradient(145deg, #ff8a3d, #c2410c);
  color: #fff3e6;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.18);
}

.music-label img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.music-label svg {
  width: 17px;
  height: 17px;
}

.music-hole {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--bg);
  transform: translate(-50%, -50%);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
}

.music-meta {
  min-width: 0;
}

.music-kicker {
  display: flex;
  align-items: center;
  gap: 7px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.28em;
  color: var(--ink-3);
}

.music-live {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--ink-3);
  transition:
    background 0.3s,
    box-shadow 0.3s;
}

.music-live.is-on {
  background: var(--orange);
  box-shadow: 0 0 10px rgba(var(--orange-rgb), 0.7);
  animation: music-pulse 1.8s ease-in-out infinite;
}

.music-title {
  margin-top: 4px;
  overflow: hidden;
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-artist {
  margin-top: 1px;
  overflow: hidden;
  font-size: 11.5px;
  letter-spacing: 0.04em;
  color: var(--ink-2);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-progress {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 13px;
}

.music-time {
  flex: none;
  min-width: 27px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--ink-3);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.music-range {
  --range-progress: 0%;
  flex: 1;
  height: 14px;
  margin: 0;
  background: transparent;
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
}

.music-range::-webkit-slider-runnable-track {
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(
    to right,
    var(--orange) 0 var(--range-progress),
    var(--line) var(--range-progress) 100%
  );
}

.music-range::-moz-range-track {
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(
    to right,
    var(--orange) 0 var(--range-progress),
    var(--line) var(--range-progress) 100%
  );
}

.music-range::-webkit-slider-thumb {
  width: 9px;
  height: 9px;
  margin-top: -3.5px;
  border: 0;
  border-radius: 50%;
  background: var(--orange);
  box-shadow: 0 0 0 3px rgba(var(--orange-rgb), 0.18);
  appearance: none;
  -webkit-appearance: none;
  transition: transform 0.2s var(--ease);
}

.music-range::-moz-range-thumb {
  width: 9px;
  height: 9px;
  border: 0;
  border-radius: 50%;
  background: var(--orange);
  box-shadow: 0 0 0 3px rgba(var(--orange-rgb), 0.18);
}

.music-range:hover::-webkit-slider-thumb {
  transform: scale(1.2);
}

.music-range:disabled {
  cursor: default;
  opacity: 0.45;
}

.music-range:focus-visible {
  outline: 2px solid var(--orange);
  outline-offset: 3px;
  border-radius: 4px;
}

.music-empty {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-top: 13px;
  padding: 7px 10px;
  border: 1px dashed var(--line);
  border-radius: 9px;
  font-size: 11px;
  color: var(--ink-3);
}

.music-empty-title {
  color: var(--ink-2);
  letter-spacing: 0.05em;
}

.music-error {
  margin-top: 10px;
  padding: 6px 10px;
  border: 1px dashed rgba(var(--orange-rgb), 0.4);
  border-radius: 8px;
  color: var(--orange);
  font-size: 10.5px;
  letter-spacing: 0.03em;
  line-height: 1.5;
}

.music-empty code {
  overflow: hidden;
  font-size: 9.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-empty-hint {
  letter-spacing: 0.04em;
}

.music-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 9px;
}

.music-buttons {
  display: flex;
  align-items: center;
  gap: 2px;
}

.music-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-2);
  cursor: pointer;
  transition:
    color 0.2s,
    background 0.2s,
    transform 0.2s var(--ease);
}

.music-btn:hover:not(:disabled) {
  color: var(--ink);
  background: var(--overlay);
}

.music-btn:disabled {
  cursor: default;
  opacity: 0.32;
}

.music-btn svg {
  width: 15px;
  height: 15px;
}

.music-btn:focus-visible,
.music-play:focus-visible,
.music-close:focus-visible,
.music-track-row:focus-visible {
  outline: 2px solid var(--orange);
  outline-offset: 2px;
}

.music-list-toggle {
  position: relative;
  margin-left: 2px;
}

.music-count {
  position: absolute;
  top: 0;
  right: -1px;
  min-width: 13px;
  padding: 0 3px;
  border-radius: 999px;
  background: var(--overlay);
  font-family: var(--font-mono);
  font-size: 7.5px;
  line-height: 13px;
  color: var(--ink-3);
  text-align: center;
}

.music-play {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  margin: 0 3px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--orange);
  color: #fff6ec;
  cursor: pointer;
  box-shadow:
    0 8px 20px rgba(var(--orange-rgb), 0.3),
    0 1px 0 rgba(255, 255, 255, 0.24) inset;
  transition:
    transform 0.2s var(--ease),
    box-shadow 0.2s,
    opacity 0.2s;
}

.music-play:hover:not(:disabled) {
  transform: translateY(-1px) scale(1.04);
  box-shadow:
    0 11px 24px rgba(var(--orange-rgb), 0.4),
    0 1px 0 rgba(255, 255, 255, 0.24) inset;
}

.music-play:active:not(:disabled) {
  transform: scale(0.97);
}

.music-play:disabled {
  cursor: default;
  opacity: 0.38;
}

.music-play svg {
  width: 17px;
  height: 17px;
}

.music-spin {
  animation: music-spin 0.9s linear infinite;
}

.music-volume {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 104px;
}

.music-volume .music-btn {
  width: 24px;
  height: 24px;
}

.music-volume .music-btn svg {
  width: 14px;
  height: 14px;
}

.music-range.is-volume {
  height: 12px;
}

.music-range.is-volume::-webkit-slider-thumb {
  width: 7px;
  height: 7px;
  margin-top: -2.5px;
}

.music-range.is-volume::-moz-range-thumb {
  width: 7px;
  height: 7px;
}

.music-hint {
  margin-top: 7px;
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: 0.06em;
  color: var(--ink-3);
  opacity: 0.62;
  text-align: center;
}

.music-playlist {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: calc(100% + 8px);
  max-height: min(280px, 52vh);
  padding: 10px;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: 14px;
  background:
    radial-gradient(120% 100% at 0% 0%, rgba(var(--orange-rgb), 0.08), transparent 60%),
    var(--tooltip-bg);
  backdrop-filter: blur(30px) saturate(1.15);
  -webkit-backdrop-filter: blur(30px) saturate(1.15);
  box-shadow: 0 22px 60px var(--shadow-sheet);
  scrollbar-width: thin;
}

.music-playlist-head {
  display: block;
  padding: 2px 6px 8px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.2em;
  color: var(--ink-3);
}

.music-track-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-2);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.2s,
    color 0.2s;
}

.music-track-row:hover {
  background: var(--overlay);
  color: var(--ink);
}

.music-track-row.is-current {
  background: rgba(var(--orange-rgb), 0.09);
  color: var(--ink);
}

.music-track-index {
  flex: none;
  width: 18px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--ink-3);
}

.music-track-names {
  display: grid;
  min-width: 0;
  line-height: 1.35;
}

.music-track-names b {
  overflow: hidden;
  font-size: 11.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-track-names small {
  overflow: hidden;
  font-size: 9.5px;
  color: var(--ink-3);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.music-eq {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 12px;
  margin-left: auto;
}

.music-eq i {
  width: 2px;
  height: 100%;
  border-radius: 2px;
  background: var(--orange);
  animation: music-eq 0.9s ease-in-out infinite;
}

.music-eq i:nth-child(2) {
  animation-delay: 0.22s;
}

.music-eq i:nth-child(3) {
  animation-delay: 0.44s;
}

@keyframes music-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes music-pulse {
  0%,
  100% {
    opacity: 0.55;
  }

  50% {
    opacity: 1;
  }
}

@keyframes music-eq {
  0%,
  100% {
    transform: scaleY(0.35);
  }

  50% {
    transform: scaleY(1);
  }
}

.music-rise-enter-active {
  transition:
    opacity 0.32s ease,
    transform 0.44s cubic-bezier(0.2, 0.9, 0.25, 1);
}

.music-rise-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.24s ease;
}

.music-rise-enter-from,
.music-rise-leave-to {
  opacity: 0;
  transform: translateY(18px) scale(0.97);
}

.music-list-enter-active,
.music-list-leave-active {
  transition:
    opacity 0.22s ease,
    transform 0.26s var(--ease);
}

.music-list-enter-from,
.music-list-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

@media (max-width: 640px) {
  .music-player {
    left: 12px;
    bottom: 12px;
    width: calc(100vw - 24px);
    padding: 14px 14px 11px;
    border-radius: 16px;
  }

  .music-disc {
    width: 52px;
    height: 52px;
  }

  .music-label {
    inset: 16px;
  }

  .music-title {
    font-size: 14px;
  }

  .music-volume,
  .music-hint {
    display: none;
  }

  .music-top {
    gap: 12px;
  }

  .music-controls {
    margin-top: 6px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .music-disc,
  .music-live,
  .music-eq i,
  .music-spin {
    animation: none;
  }
}
</style>
