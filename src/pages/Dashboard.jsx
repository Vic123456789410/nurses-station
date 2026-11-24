import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useNavigate } from 'react-router-dom'
import { LineChart, Line, ResponsiveContainer, YAxis } from 'recharts'
import PageShell from '../components/PageShell'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { formatDeviceLastSeen, isDeviceConnected } from '../deviceStatus'

export default function Dashboard() {
  const navigate = useNavigate()
  const { profile, organizationId, loading: userLoading, profileError } = useCurrentUser()
  const [patients, setPatients] = useState([])
  const [devices, setDevices] = useState([])
  const [readingsByPatient, setReadingsByPatient] = useState({})
  const [latestReadingsByDevice, setLatestReadingsByDevice] = useState({})
  const [reposByPatient, setReposByPatient] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [realtimeStatus, setRealtimeStatus] = useState('CONNECTING')
  const [now, setNow] = useState(() => Date.now())

  const orgName = profile?.organizations?.name || ''
  const wardName = profile?.wards?.name || ''
  const dashboardError = error || (profileError
    ? `Could not load your account workspace: ${profileError}`
    : !userLoading && !organizationId
    ? 'Your workspace is not available. Please sign out and sign back in. If the problem continues, contact support.'
    : '')
  const dashboardLoading = userLoading || (Boolean(organizationId) && loading)

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const fetchAll = useCallback(async () => {
    if (!organizationId) return

    try {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      const [patientsResult, devicesResult, readingsResult, reposResult] = await Promise.all([
        supabase
          .from('patients')
          .select('*')
          .eq('organization_id', organizationId)
          .order('bed_number', { ascending: true }),
        supabase
          .from('devices')
          .select('*')
          .eq('organization_id', organizationId),
        supabase
          .from('readings')
          .select('device_id, patient_id, movement_score, voltage_peak, event_type, recorded_at')
          .eq('organization_id', organizationId)
          .gte('recorded_at', oneDayAgo)
          .order('recorded_at', { ascending: false })
          .limit(1000),
        supabase
          .from('repositioning_events')
          .select('patient_id, event_type, created_at')
          .eq('organization_id', organizationId)
          .gte('created_at', oneDayAgo)
      ])

      const failedResult = [patientsResult, devicesResult, readingsResult, reposResult]
        .find((result) => result.error)
      if (failedResult) throw failedResult.error

      setError('')
      setPatients(patientsResult.data || [])
      setDevices(devicesResult.data || [])

      const grouped = {}
      const latestByDevice = {}
      ;(readingsResult.data || []).forEach((r) => {
        if (!grouped[r.patient_id]) grouped[r.patient_id] = []
        grouped[r.patient_id].push({
          score: r.movement_score ?? 0,
          time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        })
        if (r.device_id && !latestByDevice[r.device_id]) {
          latestByDevice[r.device_id] = r
        }
      })
      Object.values(grouped).forEach((readings) => readings.reverse())
      setReadingsByPatient(grouped)
      setLatestReadingsByDevice(latestByDevice)

      const repoGrouped = {}
      ;(reposResult.data || []).forEach((r) => {
        if (!repoGrouped[r.patient_id]) {
          repoGrouped[r.patient_id] = { major: 0, minor: 0, lastAt: null }
        }
        if (r.event_type === 'major') repoGrouped[r.patient_id].major++
        if (r.event_type === 'minor') repoGrouped[r.patient_id].minor++
        const t = new Date(r.created_at).getTime()
        if (!repoGrouped[r.patient_id].lastAt || t > repoGrouped[r.patient_id].lastAt) {
          repoGrouped[r.patient_id].lastAt = t
        }
      })
      setReposByPatient(repoGrouped)
    } catch (fetchError) {
      setError(`Could not refresh dashboard: ${fetchError.message}`)
    } finally {
      setLoading(false)
    }
  }, [organizationId])

  useEffect(() => {
    if (userLoading || !organizationId) return

    fetchAll()

    const channel = supabase.channel(`dashboard-${organizationId}`)
    ;['patients', 'devices', 'readings', 'repositioning_events', 'alerts'].forEach((table) => {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `organization_id=eq.${organizationId}` },
        fetchAll
      )
    })
    channel.subscribe((status) => {
      setRealtimeStatus(status)
    })

    const refreshInterval = setInterval(fetchAll, 30000)
    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') fetchAll()
    }
    document.addEventListener('visibilitychange', refreshOnFocus)

    return () => {
      clearInterval(refreshInterval)
      document.removeEventListener('visibilitychange', refreshOnFocus)
      supabase.removeChannel(channel)
    }
  }, [fetchAll, organizationId, userLoading])

  function getDeviceForPatient(patientId) {
    return devices.find((d) => d.patient_id === patientId)
  }

  function countdownText(patientId) {
    const device = getDeviceForPatient(patientId)
    if (!device || !device.monitoring_enabled) return { text: '—', urgent: false }

    const stats = reposByPatient[patientId] || { lastAt: null }
    const lastMoveTime = stats.lastAt

    if (!lastMoveTime) return { text: 'waiting', urgent: false }

    const thresholdMs = device.immobility_threshold_minutes * 60 * 1000
    const elapsed = now - lastMoveTime
    const remaining = thresholdMs - elapsed

    if (remaining <= 0) {
      return { text: 'ALERT', urgent: true }
    }

    const mins = Math.floor(remaining / 60000)
    const secs = Math.floor((remaining % 60000) / 1000)
    return { text: `${mins}m ${secs}s`, urgent: remaining < 5 * 60 * 1000 }
  }

  const statusColors = {
    stable: 'bg-green-100 text-green-800',
    critical: 'bg-red-100 text-red-800',
    recovering: 'bg-yellow-100 text-yellow-800'
  }
  const connectedDevices = devices.filter((device) => isDeviceConnected(device.last_seen_at, now)).length
  const activeMonitors = devices.filter((device) => device.monitoring_enabled).length
  const summaryCards = [
    { label: 'Registered devices', value: devices.length, detail: 'In this workspace', color: 'text-slate-900' },
    { label: 'Connected now', value: connectedDevices, detail: 'Heartbeat in the last 30 sec', color: 'text-emerald-700' },
    { label: 'Offline', value: devices.length - connectedDevices, detail: 'No recent heartbeat', color: 'text-rose-700' },
    { label: 'Monitoring active', value: activeMonitors, detail: 'Ready to record readings', color: 'text-blue-700' }
  ]
  const realtimeConnected = realtimeStatus === 'SUBSCRIBED'

  return (
    <PageShell>
      <header className="sticky top-0 z-30 bg-white shadow-sm">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">Nurses Station</p>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800">Live device dashboard</h1>
            {(orgName || wardName || profile?.role === 'personal') && (
              <p className="text-sm text-slate-500 mt-1">
                {orgName}{wardName ? ` · ${wardName}` : ''}
                {profile?.role === 'personal' && ' · Personal workspace'}
              </p>
            )}
          </div>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
            realtimeConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
          }`}>
            <span className={`h-2 w-2 rounded-full ${realtimeConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {realtimeConnected ? 'Live updates connected' : `Live updates ${realtimeStatus.toLowerCase()}`}
          </span>
        </div>
      </header>

      <main className="px-6 py-6">
        {dashboardError && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <p>{dashboardError}</p>
            {organizationId && (
              <button
                onClick={() => {
                  setLoading(true)
                  fetchAll()
                }}
                className="shrink-0 font-semibold underline"
              >
                Retry
              </button>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
          {summaryCards.map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{card.label}</p>
              <p className={`mt-2 text-3xl font-bold ${card.color}`}>{dashboardLoading ? '—' : card.value}</p>
              <p className="mt-1 text-xs text-slate-500">{card.detail}</p>
            </div>
          ))}
        </div>

        {dashboardLoading ? (
          <p className="text-slate-500">Loading...</p>
        ) : (
          <>
            <section className="mb-8">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-800">Device readings</h2>
                  <p className="text-sm text-slate-500">Latest voltage and movement received from each monitor</p>
                </div>
                <button
                  onClick={() => navigate('/devices')}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Manage devices
                </button>
              </div>
              {devices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <p className="font-semibold text-slate-800">No devices registered</p>
                  <p className="mt-1 text-sm text-slate-500">Register a monitor to start receiving live readings.</p>
                  <button onClick={() => navigate('/devices')} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                    Register a device
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {devices.map((device) => {
                    const connected = isDeviceConnected(device.last_seen_at, now)
                    const latestReading = latestReadingsByDevice[device.device_id]
                    const patient = patients.find((item) => item.id === device.patient_id)
                    const score = latestReading?.movement_score ?? 0

                    return (
                      <article key={device.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="font-bold text-slate-900">{device.label || device.device_id}</h3>
                            {device.label && <p className="text-xs text-slate-500">{device.device_id}</p>}
                            <p className="mt-1 text-sm text-slate-500">
                              {patient ? `${patient.name || 'Unnamed patient'} · Bed ${patient.bed_number}` : 'No patient assigned'}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                              {connected ? 'Connected' : 'Offline'}
                            </span>
                            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${device.monitoring_enabled ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                              {device.monitoring_enabled ? 'Monitoring on' : 'Monitoring paused'}
                            </span>
                          </div>
                        </div>

                        <div className="mt-5 grid grid-cols-2 gap-3">
                          <div className="rounded-lg bg-sky-50 p-4">
                            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">Voltage peak</p>
                            <p className="mt-2 text-2xl font-bold text-slate-900">
                              {latestReading?.voltage_peak == null ? '—' : `${Number(latestReading.voltage_peak).toFixed(1)} mV`}
                            </p>
                          </div>
                          <div className="rounded-lg bg-indigo-50 p-4">
                            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Movement score</p>
                            <p className="mt-2 text-2xl font-bold text-slate-900">
                              {latestReading ? `${Number(score).toFixed(1)} / 100` : '—'}
                            </p>
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100">
                              <div className="h-full rounded-full bg-indigo-600" style={{ width: `${Math.min(100, Math.max(0, Number(score)))}%` }} />
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                          <span>
                            {latestReading
                              ? `Reading: ${new Date(latestReading.recorded_at).toLocaleTimeString()}`
                              : 'No readings in the last 24 hours'}
                          </span>
                          <span>Last contact: {formatDeviceLastSeen(device.last_seen_at)}</span>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            <section>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-800">Patient overview</h2>
                  <p className="text-sm text-slate-500">{patients.length} {patients.length === 1 ? 'patient' : 'patients'} in this workspace</p>
                </div>
                <button
                  onClick={() => navigate('/manage')}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Manage patients
                </button>
              </div>
              {patients.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                  No patients added yet.
                </div>
              ) : (
          <div className="space-y-3">
            {patients.map((p) => {
              const isPending = p.pending || !p.name || p.name.trim() === ''
              const device = getDeviceForPatient(p.id)
              const deviceConnected = device && isDeviceConnected(device.last_seen_at, now)
              const stats = reposByPatient[p.id] || { major: 0, minor: 0 }
              const countdown = countdownText(p.id)
              const chartData = readingsByPatient[p.id] || []

              return (
                <div
                  key={p.id}
                  onClick={() => navigate(`/patient/${p.id}`)}
                  className={`bg-white rounded-lg shadow hover:shadow-md transition cursor-pointer p-4 grid grid-cols-1 lg:grid-cols-3 gap-4 items-center ${
                    isPending ? 'border-2 border-amber-300' : ''
                  }`}
                >
                  <div className="lg:col-span-2 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-bold text-lg text-slate-800">
                          {isPending ? 'Unnamed patient' : p.name}
                        </h3>
                        <p className="text-sm text-slate-500">
                          Bed {p.bed_number}
                          {p.hospital_id ? ` · ID ${p.hospital_id}` : ''}
                          {p.age ? ` · Age ${p.age}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className={`text-xs px-2 py-1 rounded-full font-medium ${statusColors[p.status]}`}>
                          {p.status}
                        </span>
                        {isPending && (
                          <span className="text-xs px-2 py-1 rounded-full font-medium bg-amber-100 text-amber-800">
                            Pending
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div className="bg-blue-50 rounded-lg p-2 text-center">
                        <p className="text-lg font-bold text-blue-700">{stats.major}</p>
                        <p className="text-[10px] text-slate-500 uppercase tracking-wide">Major (24h)</p>
                      </div>
                      <div className="bg-emerald-50 rounded-lg p-2 text-center">
                        <p className="text-lg font-bold text-emerald-700">{stats.minor}</p>
                        <p className="text-[10px] text-slate-500 uppercase tracking-wide">Minor (24h)</p>
                      </div>
                      <div className={`rounded-lg p-2 text-center ${
                        countdown.urgent ? 'bg-red-100 animate-pulse' : 'bg-slate-100'
                      }`}>
                        <p className={`text-lg font-bold ${
                          countdown.urgent ? 'text-red-700' : 'text-slate-700'
                        }`}>
                          {countdown.text}
                        </p>
                        <p className="text-[10px] text-slate-500 uppercase tracking-wide">To alert</p>
                      </div>
                    </div>

                    {device ? (
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                          <rect x="4" y="4" width="16" height="16" rx="2" />
                          <path d="M9 9h6M9 13h6M9 17h3" strokeLinecap="round" />
                          <circle cx="17" cy="17" r="2" fill="currentColor" stroke="none" />
                        </svg>
                        {device.device_id} ·{' '}
                        <span className={deviceConnected ? 'text-green-700' : 'text-red-600'}>
                          {deviceConnected ? 'Connected' : 'Offline'}
                        </span>
                        {' · threshold '}{device.immobility_threshold_minutes} min
                      </p>
                    ) : (
                      <p className="text-xs text-amber-500">⚠️ No device assigned</p>
                    )}
                  </div>

                  <div className="h-24 lg:h-28">
                    {chartData.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400 bg-slate-50 rounded">
                        No movement data
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <YAxis hide domain={[0, 'auto']} />
                          <Line type="monotone" dataKey="score" stroke="#2563eb" strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
              )}
            </section>
          </>
        )}
      </main>
    </PageShell>
  )
}