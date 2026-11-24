const DEVICE_ONLINE_WINDOW_MS = 30_000

export function isDeviceConnected(lastSeenAt, now = Date.now()) {
  if (!lastSeenAt) return false

  const age = now - Date.parse(lastSeenAt)
  return Number.isFinite(age) && age >= -DEVICE_ONLINE_WINDOW_MS && age <= DEVICE_ONLINE_WINDOW_MS
}

export function formatDeviceLastSeen(lastSeenAt) {
  if (!lastSeenAt) return 'Never connected'

  const timestamp = Date.parse(lastSeenAt)
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString()
    : 'Unknown'
}
