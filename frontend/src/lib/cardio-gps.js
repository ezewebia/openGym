// Pure GPS tracking & route geometry helpers (Haversine distance, filtering, elevation gain, sampling).
// Uses no external dependencies; paired with Leaflet only in CardioRouteMap.jsx.

const EARTH_RADIUS_M = 6371000
const MAX_ACCURACY_M = 35
const MIN_STEP_M = 3

/** Great-circle distance in metres between two lat/lon pairs. */
export function haversineM(lat1, lon1, lat2, lon2) {
  const toRad = d => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/**
 * Filter a noisy GPS fix and append to the route if valid.
 * Returns `{ accepted, route, addedM, addedEleM }`.
 */
export function appendGpsFix(route, fix) {
  const cur = Array.isArray(route) ? route : []
  if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) {
    return { accepted: false, route: cur, addedM: 0, addedEleM: 0 }
  }
  if (Number.isFinite(fix.accuracy) && fix.accuracy > MAX_ACCURACY_M) {
    return { accepted: false, route: cur, addedM: 0, addedEleM: 0 }
  }
  const ele = Number.isFinite(fix.ele) ? Math.round(fix.ele) : null
  const pt = ele != null
    ? [Math.round(fix.lat * 1e6) / 1e6, Math.round(fix.lon * 1e6) / 1e6, ele]
    : [Math.round(fix.lat * 1e6) / 1e6, Math.round(fix.lon * 1e6) / 1e6]
  if (!cur.length) {
    return { accepted: true, route: [pt], addedM: 0, addedEleM: 0 }
  }
  const prev = cur[cur.length - 1]
  const dist = haversineM(prev[0], prev[1], pt[0], pt[1])
  if (dist < MIN_STEP_M) {
    return { accepted: false, route: cur, addedM: 0, addedEleM: 0 }
  }
  // Reject impossible GPS teleports (> 15 m/s = 54 km/h on foot)
  if (dist > 150 && fix.ts && prev[3] && (fix.ts - prev[3]) < 5000) {
    return { accepted: false, route: cur, addedM: 0, addedEleM: 0 }
  }
  const addedEleM = ele != null && prev.length >= 3 && prev[2] != null && ele > prev[2] + 1
    ? ele - prev[2]
    : 0
  return {
    accepted: true,
    route: [...cur, pt],
    addedM: dist,
    addedEleM,
  }
}

/** Total route distance in metres and approximate elevation gain in metres. */
export function routeMetrics(route) {
  const pts = Array.isArray(route) ? route : []
  let distanceM = 0
  let elevationGainM = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    distanceM += haversineM(a[0], a[1], b[0], b[1])
    if (a.length >= 3 && b.length >= 3 && Number.isFinite(a[2]) && Number.isFinite(b[2])) {
      const d = b[2] - a[2]
      if (d > 1) elevationGainM += d
    }
  }
  return { distanceM: Math.round(distanceM), elevationGainM: Math.round(elevationGainM) }
}

/** Downsample a route to at most `maxPoints` to keep profile storage compact. */
export function downsampleRoute(route, maxPoints = 300) {
  const pts = Array.isArray(route) ? route : []
  if (pts.length <= maxPoints) return pts
  const step = pts.length / maxPoints
  const out = []
  for (let i = 0; i < maxPoints - 1; i++) {
    out.push(pts[Math.floor(i * step)])
  }
  out.push(pts[pts.length - 1])
  return out
}
