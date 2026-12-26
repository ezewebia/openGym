import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

/**
 * Leaflet route map for GPS-tracked outdoor cardio sessions.
 * Shows OpenStreetMap tiles when online and cleanly draws the polyline even if tiles are unavailable.
 */
export default function CardioRouteMap({ route, height = 180 }) {
  const elRef = useRef(null)
  const mapRef = useRef(null)

  useEffect(() => {
    const pts = Array.isArray(route) ? route.filter(p => Array.isArray(p) && p.length >= 2) : []
    if (!elRef.current || pts.length < 2) return

    if (mapRef.current) {
      mapRef.current.remove()
      mapRef.current = null
    }

    const latLngs = pts.map(p => [p[0], p[1]])
    const map = L.map(elRef.current, {
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
    }).addTo(map)

    const line = L.polyline(latLngs, {
      color: '#30d158',
      weight: 4,
      opacity: 0.95,
    }).addTo(map)

    L.circleMarker(latLngs[0], { radius: 5, color: '#30d158', fillOpacity: 1 }).addTo(map)
    L.circleMarker(latLngs[latLngs.length - 1], { radius: 5, color: '#ff453a', fillOpacity: 1 }).addTo(map)

    map.fitBounds(line.getBounds(), { padding: [16, 16] })
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [route])

  if (!Array.isArray(route) || route.length < 2) return null

  return (
    <div
      ref={elRef}
      style={{
        width: '100%',
        height,
        borderRadius: 12,
        overflow: 'hidden',
        background: '#1c1c1e',
      }}
    />
  )
}
