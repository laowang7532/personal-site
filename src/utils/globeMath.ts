/** 封面地球共用的球面数学：经纬度、视图旋转与角度工具。 */

export const TAU = Math.PI * 2

/** 球体在画布里的半径占画布边长的比例，shader、线框兜底和矢量层必须一致 */
export const BASE_RADIUS = 0.8

export type Vec3 = [number, number, number]
export type ReadonlyVec3 = readonly [number, number, number]

/** 经纬度（度）转单位球坐标，y 轴朝北，z 轴朝本初子午线 */
export function lonLatToLocal(latDeg: number, lonDeg: number): Vec3 {
  const lat = (latDeg * Math.PI) / 180
  const lon = (lonDeg * Math.PI) / 180
  const cosLat = Math.cos(lat)
  return [cosLat * Math.sin(lon), Math.sin(lat), cosLat * Math.cos(lon)]
}

/** 先绕 y 轴转 yaw，再绕 x 轴转 pitch，得到视图空间坐标 */
export function viewVector(
  v: ReadonlyVec3,
  yawValue: number,
  pitchValue: number,
): Vec3 {
  const cy = Math.cos(yawValue)
  const sy = Math.sin(yawValue)
  const x1 = cy * v[0] + sy * v[2]
  const z1 = -sy * v[0] + cy * v[2]

  const cp = Math.cos(pitchValue)
  const sp = Math.sin(pitchValue)
  return [x1, cp * v[1] - sp * z1, sp * v[1] + cp * z1]
}

export function yawFor(v: ReadonlyVec3): number {
  return Math.atan2(-v[0], v[2])
}

export function pitchFor(v: ReadonlyVec3): number {
  return Math.atan2(v[1], Math.hypot(v[0], v[2]))
}

/** 把目标角折算到离当前角最近的一圈，避免镜头飞远路 */
export function nearestAngle(target: number, current: number): number {
  let delta = (target - current) % TAU
  if (delta > Math.PI) delta -= TAU
  if (delta < -Math.PI) delta += TAU
  return current + delta
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
