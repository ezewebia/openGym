// Bridge for live BLE Heart Rate straps (Polar H9/H10, etc.):
// - On Android APK: uses the native BleHeartRatePlugin (0x180D / 0x2A37).
// - On desktop/browser with Web Bluetooth: falls back to navigator.bluetooth if available.
import { registerPlugin, Capacitor } from '@capacitor/core'

const BleHeartRate = Capacitor.isNativePlatform() ? registerPlugin('BleHeartRate') : null

export function bleSupported() {
  if (BleHeartRate) return true
  return typeof navigator !== 'undefined' && !!navigator.bluetooth
}

export async function scanHrSensors(durationMs = 5000) {
  if (BleHeartRate) {
    const res = await BleHeartRate.scan({ durationMs })
    return Array.isArray(res?.devices) ? res.devices : []
  }
  if (typeof navigator !== 'undefined' && navigator.bluetooth) {
    const dev = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    })
    return dev ? [{ address: dev.id, name: dev.name || 'HR Sensor', _webDevice: dev }] : []
  }
  return []
}

export async function connectHrSensor(device, { onSample, onState } = {}) {
  if (BleHeartRate) {
    const handles = []
    if (onSample) {
      handles.push(await BleHeartRate.addListener('hrSample', ev => {
        if (ev && Number.isFinite(Number(ev.bpm))) {
          onSample({ bpm: Number(ev.bpm), ts: Number(ev.ts) || Date.now() })
        }
      }))
    }
    if (onState) {
      handles.push(await BleHeartRate.addListener('connectionState', ev => {
        if (ev?.state) onState(ev.state)
      }))
    }
    await BleHeartRate.connect({ address: device.address })
    return async () => {
      for (const h of handles) {
        try { await h.remove() } catch { /* ignore */ }
      }
      try { await BleHeartRate.disconnect() } catch { /* ignore */ }
    }
  }

  // Web Bluetooth fallback
  const webDev = device?._webDevice
  if (!webDev) throw new Error('BLE not available')
  onState?.('connecting')
  const server = await webDev.gatt.connect()
  const svc = await server.getPrimaryService('heart_rate')
  const ch = await svc.getCharacteristic('heart_rate_measurement')
  const handler = e => {
    const dv = e.target.value
    if (!dv || dv.byteLength < 2) return
    const flags = dv.getUint8(0)
    const bpm = (flags & 0x01) !== 0 && dv.byteLength >= 3 ? dv.getUint16(1, true) : dv.getUint8(1)
    if (bpm >= 25 && bpm <= 250) onSample?.({ bpm, ts: Date.now() })
  }
  ch.addEventListener('characteristicvaluechanged', handler)
  await ch.startNotifications()
  onState?.('connected')
  return async () => {
    try { ch.removeEventListener('characteristicvaluechanged', handler) } catch { /* ignore */ }
    try { await ch.stopNotifications() } catch { /* ignore */ }
    try { webDev.gatt.disconnect() } catch { /* ignore */ }
    onState?.('disconnected')
  }
}

export async function startCardioNotification(title, text) {
  if (!BleHeartRate) return
  try { await BleHeartRate.startNotification({ title, text }) } catch { /* ignore */ }
}

export async function updateCardioNotification(title, text) {
  if (!BleHeartRate) return
  try { await BleHeartRate.updateNotification({ title, text }) } catch { /* ignore */ }
}

export async function stopCardioNotification() {
  if (!BleHeartRate) return
  try { await BleHeartRate.stopNotification() } catch { /* ignore */ }
}

export function canAutoReconnect() {
  return !!BleHeartRate
}

