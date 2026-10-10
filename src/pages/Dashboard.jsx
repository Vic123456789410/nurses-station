import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useNavigate } from 'react-router-dom'
import { LineChart, Line, ResponsiveContainer, YAxis } from 'recharts'
import PageShell from '../components/PageShell'

export default function Dashboard() {
  const navigate = useNavigate()
  const [patients, setPatients] = useState([])
  const [devices, setDevices] = useState([])
  const [readingsByPatient, setReadingsByPatient] = useState({})
  const [reposByPatient, setReposByPatient] = useState({})
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState(null)
  const [orgName, setOrgName] = useState('')
  const [wardName, setWardName] = useState('')
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    fetchAll()
    loadProfile()

    const channel = supabase
      .channel('dashboard-readings')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'readings' }, () => fetchAll())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'repositioning_events' }, () => fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'alerts' }, () => fetchAll())
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  async function loadProfile() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const { data: profileData } = await supabase
      .from('user_profiles')
      .select('*, organizations(name, type), wards(name)')
      .eq('id', user.id)
      .maybeSingle()

    if (profileData) {
      setProfile(profileData)
      setOrgName(profileData.organizations?.name || '')
      setWardName(profileData.wards?.name || '')
    }
  }

  async function fetchAll() {
    const { data: patientsData } = await supabase
      .from('patients')
      .select('*')
      .order('bed_number', { ascending: true })
    setPatients(patientsData || [])

    const { data: devicesData } = await supabase.from('devices').select('*')
    setDevices(devicesData || [])

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: readingsData } = await supabase
      .from('readings')
      .select('patient_id, movement_score, recorded_at')
      .gte('recorded_at', oneDayAgo)
      .order('recorded_at', { ascending: true })

    const grouped = {}
    ;(readingsData || []).forEach((r) => {
      if (!grouped[r.patient_id]) grouped[r.patient_id] = []
      grouped[r.patient_id].push({
        score: r.movement_score ?? 0,
        time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      })
    })
    setReadingsByPatient(grouped)

    const { data: reposData } = await supabase
      .from('repositioning_events')
      .select('patient_id, event_type, created_at')
      .gte('created_at', oneDayAgo)

    const repoGrouped = {}
    ;(reposData || []).forEach((r) => {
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

    setLoading(false)
  }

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

  return (
    <PageShell>
      <header className="sticky top-0 z-30 bg-white shadow-sm">
        <div className="px-6 py-4 text-center">
          <h1 className="text-3xl md:text-4xl font-bold text-slate-800">
            Immobility Monitoring
          </h1>
          {(orgName || wardName) && (
            <p className="text-sm text-slate-500 mt-1">
              {orgName}{wardName ? ` · ${wardName}` : ''}
              {profile?.role === 'personal' && ' · Home care'}
            </p>
          )}
        </div>
      </header>

      <main className="px-6 py-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-slate-800">Live Monitoring</h2>
          <span className="text-xs text-slate-500">
            {patients.length} {patients.length === 1 ? 'patient' : 'patients'}
          </span>
        </div>

        {loading ? (
          <p className="text-slate-500">Loading...</p>
        ) : patients.length === 0 ? (
          <div className="bg-white p-8 rounded-lg shadow text-center text-slate-500">
            No patients yet. Go to <button onClick={() => navigate('/manage')} className="text-blue-600 underline">Manage</button> to add patients.
          </div>
        ) : (
          <div className="space-y-3">
            {patients.map((p) => {
              const isPending = p.pending || !p.name || p.name.trim() === ''
              const device = getDeviceForPatient(p.id)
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
                      <p className="text-xs text-slate-400 flex items-center gap-1">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                          <rect x="4" y="4" width="16" height="16" rx="2" />
                          <path d="M9 9h6M9 13h6M9 17h3" strokeLinecap="round" />
                          <circle cx="17" cy="17" r="2" fill="currentColor" stroke="none" />
                        </svg>
                        {device.device_id} · threshold {device.immobility_threshold_minutes} min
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
      </main>
    </PageShell>
  )
}