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
        supabase.from('patients').select('*').eq('organization_id', organizationId).order('bed_number', { ascending: true }),
        supabase.from('devices').select('*').eq('organization_id', organizationId),
        supabase.from('readings').select('device_id, patient_id, movement_score, voltage_peak, event_type, recorded_at').eq('organization_id', organizationId).gte('recorded_at', oneDayAgo).order('recorded_at', { ascending: false }).limit(1000),
        supabase.from('repositioning_events').select('patient_id, event_type, created_at').eq('organization_id', organizationId).gte('created_at', oneDayAgo)
      ])

      const failedResult = [patientsResult, devicesResult, readingsResult, reposResult].find((result) => result.error)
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
        if (!repoGrouped[r.patient_id]) repoGrouped[r.patient_id] = { major: 0, minor: 0, lastAt: null }
        if (r.event_type === 'major') repoGrouped[r.patient_id].major++
        if (r.event_type === 'minor') repoGrouped[r.patient_id].minor++
        const t = new Date(r.created_at).getTime()
        if (!repoGrouped[r.patient_id].lastAt || t > repoGrouped[r.patient_id].lastAt) repoGrouped[r.patient_id].lastAt = t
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
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `organization_id=eq.${organizationId}` }, fetchAll)
    })
    channel.subscribe((status) => setRealtimeStatus(status))

    const refreshInterval = setInterval(fetchAll, 30000)
    const refreshOnFocus = () => { if (document.visibilityState === 'visible') fetchAll() }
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
    if (!device || !device.monitoring_enabled) return { text: '—', urgent: false, isAlert: false }
    const stats = reposByPatient[patientId] || { lastAt: null }
    if (!stats.lastAt) return { text: 'waiting', urgent: false, isAlert: false }

    const thresholdMs = device.immobility_threshold_minutes * 60 * 1000
    const remaining = thresholdMs - (now - stats.lastAt)

    if (remaining <= 0) return { text: 'ALERT', urgent: true, isAlert: true }

    const mins = Math.floor(remaining / 60000)
    const secs = Math.floor((remaining % 60000) / 1000)
    return { text: `${mins}m ${secs}s`, urgent: remaining < 5 * 60 * 1000, isAlert: false }
  }

  const statusColors = {
    stable: 'bg-emerald-100 text-emerald-800',
    critical: 'bg-red-100 text-red-800',
    recovering: 'bg-amber-100 text-amber-800'
  }
  
  const connectedDevices = devices.filter((device) => isDeviceConnected(device.last_seen_at, now)).length
  const activeMonitors = devices.filter((device) => device.monitoring_enabled).length
  const summaryCards = [
    { label: 'Registered devices', value: devices.length, detail: 'In this workspace', color: 'text-slate-900' },
    { label: 'Connected now', value: connectedDevices, detail: '', color: 'text-emerald-700' },
    { label: 'Offline', value: devices.length - connectedDevices, detail: '', color: 'text-rose-700' },
    { label: 'Monitoring active', value: activeMonitors, detail: '', color: 'text-blue-700' }
  ]
  const realtimeConnected = realtimeStatus === 'SUBSCRIBED'

  return (
    <PageShell>
      <header className="sticky top-0 z-30 bg-white shadow-sm relative">
        <div className="px-6 py-4 flex items-center justify-between gap-3">
          <div className="w-1/4 hidden md:block"></div>
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">Nurses Station</p>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800">Live Monitoring Dashboard</h1>
            {(orgName || wardName || profile?.role === 'personal') && (
              <p className="text-sm text-slate-500 mt-1">
                {orgName}{wardName ? ` · ${wardName}` : ''}
                {profile?.role === 'personal' && ' · Personal workspace'}
              </p>
            )}
          </div>
          <div className="w-1/4 flex justify-end">
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
              realtimeConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
            }`}>
              <span className={`h-2 w-2 rounded-full ${realtimeConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {realtimeConnected ? 'Live updates connected' : `Live updates ${realtimeStatus.toLowerCase()}`}
            </span>
          </div>
        </div>
      </header>

      <main className="px-6 py-6">
        {dashboardError && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <p>{dashboardError}</p>
            {organizationId && (
              <button onClick={() => { setLoading(true); fetchAll() }} className="shrink-0 font-semibold underline">Retry</button>
            )}
          </div>
        )}
        
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-8 text-center">
          {summaryCards.map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col items-center justify-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{card.label}</p>
              <p className={`mt-2 text-3xl font-bold ${card.color}`}>{dashboardLoading ? '—' : card.value}</p>
              {card.detail && <p className="mt-1 text-xs text-slate-500">{card.detail}</p>}
            </div>
          ))}
        </div>

        {dashboardLoading ? (
          <p className="text-slate-500">Loading...</p>
        ) : (
          <section className="mb-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-800">Patient overview</h2>
                <p className="text-sm text-slate-500">{patients.length} {patients.length === 1 ? 'patient' : 'patients'} in this workspace</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => navigate('/manage')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Manage patients</button>
                <button onClick={() => navigate('/devices')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Manage devices</button>
              </div>
            </div>

            {patients.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No patients added yet.</div>
            ) : (
              <div className="space-y-4">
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
                      className={`bg-white rounded-xl shadow-sm border border-slate-200 hover:shadow-md transition cursor-pointer p-6 flex flex-col gap-6 ${
                        isPending ? 'border-2 border-amber-300' : ''
                      }`}
                    >
                      {/* Top Section: Info & Stats */}
                      <div className="space-y-6 w-full">
                        
                        {/* Header */}
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-bold text-2xl text-slate-800">
                              {isPending ? 'Unnamed patient' : p.name}
                            </h3>
                            
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500 mt-2">
                              <span className="flex items-center gap-1.5 font-medium">
                                {/* Standard Hospital Bed Icon */}
                                <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 20v-4m18 4v-4M3 16h18M3 16v-4a2 2 0 012-2h14a2 2 0 012 2v4M6 10V6a2 2 0 012-2h8a2 2 0 012 2v4" />
                                </svg>
                                Bed {p.bed_number}
                              </span>
                              {p.hospital_id && <span className="text-slate-300">|</span>}
                              {p.hospital_id && <span className="font-medium">ID: {p.hospital_id}</span>}
                              {p.age && <span className="text-slate-300">|</span>}
                              {p.age && <span className="font-medium">Age: {p.age}</span>}
                            </div>
                          </div>
                          
                          <span className={`text-xs px-3 py-1 rounded-full font-bold uppercase tracking-wider ${statusColors[p.status] || 'bg-slate-100 text-slate-800'}`}>
                            {p.status}
                          </span>
                        </div>

                        {/* Diagnosis Box */}
                        {(p.condition || p.weight_kg) && (
                          <div className="flex flex-wrap gap-6 bg-slate-50 border border-slate-100 p-4 rounded-lg text-sm w-full">
                            {p.condition && (
                              <div>
                                <span className="text-slate-400 block text-xs uppercase font-bold tracking-wide mb-0.5">Diagnosis</span>
                                <span className="font-semibold text-slate-800">{p.condition}</span>
                              </div>
                            )}
                            {p.weight_kg && (
                              <div className="border-l border-slate-200 pl-6">
                                <span className="text-slate-400 block text-xs uppercase font-bold tracking-wide mb-0.5">Weight</span>
                                <span className="font-semibold text-slate-800">{p.weight_kg} kg</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Stats Grid */}
                        <div className="grid grid-cols-3 gap-4">
                          <div className="bg-blue-50 rounded-lg p-4 flex flex-col items-center justify-center border border-blue-100">
                            <p className="text-3xl font-bold text-blue-700">{stats.major}</p>
                            <p className="text-xs text-blue-600 font-bold uppercase tracking-wider mt-1">Major (24h)</p>
                          </div>
                          
                          <div className="bg-emerald-50 rounded-lg p-4 flex flex-col items-center justify-center border border-emerald-100">
                            <p className="text-3xl font-bold text-emerald-700">{stats.minor}</p>
                            <p className="text-xs text-emerald-600 font-bold uppercase tracking-wider mt-1">Minor (24h)</p>
                          </div>
                          
                          <div className={`rounded-lg p-4 flex flex-col items-center justify-center border ${
                            countdown.isAlert ? 'bg-red-50 border-red-300 animate-pulse' : countdown.urgent ? 'bg-orange-50 border-orange-200' : 'bg-slate-50 border-slate-200'
                          }`}>
                            {countdown.isAlert ? (
                              <div className="flex flex-col items-center">
                                <img src="/alert-bell.png" alt="Alert" className="w-6 h-6 mb-1" />
                                <p className="text-sm font-black text-red-600 tracking-wider">ALERT</p>
                              </div>
                            ) : (
                              <p className={`text-3xl font-bold ${countdown.urgent ? 'text-orange-700' : 'text-slate-700'}`}>
                                {countdown.text}
                              </p>
                            )}
                            <p className={`text-xs font-bold uppercase tracking-wider mt-1 ${countdown.isAlert ? 'text-red-700' : 'text-slate-500'}`}>
                              {countdown.isAlert ? 'Action Needed' : 'To Alert'}
                            </p>
                          </div>
                        </div>

                        {/* Device Bar */}
                        <div className="pt-4 border-t border-slate-100 flex items-center gap-3 w-full">
                          {device ? (
                            <>
                              <span className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-700 text-sm font-semibold px-3 py-1.5 rounded-md border border-slate-200">
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                  <rect x="4" y="4" width="16" height="16" rx="2" />
                                  <path d="M9 9h6M9 13h6M9 17h3" strokeLinecap="round" />
                                </svg>
                                {device.device_id}
                              </span>
                              <span className={`text-sm font-bold ${deviceConnected ? 'text-green-600' : 'text-red-500'}`}>
                                {deviceConnected ? '● Connected' : '○ Offline'}
                              </span>
                              <span className="text-sm text-slate-400 ml-auto">
                                Alert threshold: {device.immobility_threshold_minutes} min
                              </span>
                            </>
                          ) : (
                            <p className="text-sm font-medium text-amber-500 flex items-center gap-1">
                              ⚠️ No device assigned to this bed
                            </p>
                          )}
                        </div>
                      </div>

                      {/* BOTTOM SECTION: Full Width Chart */}
                      <div className="w-full bg-slate-50 rounded-xl p-5 border border-slate-100 flex flex-col h-56 mt-2">
                        <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mb-3">Movement Trend (24h)</p>
                        <div className="flex-1">
                          {chartData.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-sm text-slate-400">
                              No movement data available
                            </div>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={chartData}>
                                <YAxis hide domain={[0, 'auto']} />
                                <Line type="monotone" dataKey="score" stroke="#3b82f6" strokeWidth={3} dot={false} />
                              </LineChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>
                      
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </PageShell>
  )
}