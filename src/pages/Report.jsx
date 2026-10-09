import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer
} from 'recharts'
import { supabase } from '../supabaseClient'

export default function Reports() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [patients, setPatients] = useState([])
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [movementData, setMovementData] = useState([])
  const [repositioningData, setRepositioningData] = useState([])
  const [stats, setStats] = useState({
    totalPatients: 0,
    majorRepos: 0,
    minorRepos: 0,
    totalAlerts: 0,
    acknowledged: 0,
    pending: 0,
    avgResponseSeconds: null,
    bedsideAcks: 0,
    stationAcks: 0,
    bySeverity: { info: 0, urgent: 0, emergency: 0 }
  })
  const [recentAlerts, setRecentAlerts] = useState([])
  const [range, setRange] = useState('24h')

  useEffect(() => {
    fetchStats()
  }, [range])

  useEffect(() => {
    if (selectedPatientId) {
      fetchMovementChart(selectedPatientId)
    }
  }, [selectedPatientId])

  function getRangeCutoff() {
    if (range === '24h') return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    if (range === '7d') return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    return null
  }

  async function fetchStats() {
    setLoading(true)
    const cutoff = getRangeCutoff()

    // Patients list (for the chart dropdown)
    const { data: patientList } = await supabase
      .from('patients')
      .select('id, name, bed_number')
      .order('bed_number', { ascending: true })
    setPatients(patientList || [])

    // Auto-select first patient if none selected
    if (!selectedPatientId && patientList && patientList.length > 0) {
      setSelectedPatientId(patientList[0].id.toString())
    }

    // Patients count
    const { count: totalPatients } = await supabase
      .from('patients')
      .select('*', { count: 'exact', head: true })

    // Repositioning events in range
    let repoQuery = supabase.from('repositioning_events').select('*')
    if (cutoff) repoQuery = repoQuery.gte('created_at', cutoff)
    const { data: repos } = await repoQuery

    const majorRepos = (repos || []).filter((r) => r.event_type === 'major').length
    const minorRepos = (repos || []).filter((r) => r.event_type === 'minor').length

    // Repositioning chart data — last 7 days, grouped by day
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const { data: weekRepos } = await supabase
      .from('repositioning_events')
      .select('*')
      .gte('created_at', sevenDaysAgo.toISOString())

    const dayBuckets = {}
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
      const key = d.toISOString().slice(0, 10)
      dayBuckets[key] = { day: key.slice(5), major: 0, minor: 0 }
    }
    ;(weekRepos || []).forEach((r) => {
      const key = r.created_at.slice(0, 10)
      if (dayBuckets[key]) {
        if (r.event_type === 'major') dayBuckets[key].major++
        else if (r.event_type === 'minor') dayBuckets[key].minor++
      }
    })
    setRepositioningData(Object.values(dayBuckets))

    // Alerts
    let alertQuery = supabase
      .from('alerts')
      .select('*')
      .order('created_at', { ascending: false })
    if (cutoff) alertQuery = alertQuery.gte('created_at', cutoff)
    const { data: alerts } = await alertQuery

    const allAlerts = alerts || []
    const acknowledgedAlerts = allAlerts.filter((a) => a.acknowledged)
    const pendingAlerts = allAlerts.filter((a) => !a.acknowledged)

    const responseTimes = acknowledgedAlerts
      .filter((a) => a.acknowledged_at)
      .map((a) => (new Date(a.acknowledged_at) - new Date(a.created_at)) / 1000)

    const avgResponseSeconds =
      responseTimes.length > 0
        ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
        : null

    const bedsideAcks = acknowledgedAlerts.filter(
      (a) => a.acknowledged_location === 'bedside'
    ).length
    const stationAcks = acknowledgedAlerts.filter(
      (a) => a.acknowledged_location === 'station'
    ).length

    const bySeverity = { info: 0, urgent: 0, emergency: 0 }
    allAlerts.forEach((a) => {
      if (bySeverity[a.severity] !== undefined) bySeverity[a.severity]++
    })

    setStats({
      totalPatients: totalPatients || 0,
      majorRepos,
      minorRepos,
      totalAlerts: allAlerts.length,
      acknowledged: acknowledgedAlerts.length,
      pending: pendingAlerts.length,
      avgResponseSeconds,
      bedsideAcks,
      stationAcks,
      bySeverity
    })

    setRecentAlerts(allAlerts.slice(0, 10))
    setLoading(false)
  }

  async function fetchMovementChart(patientId) {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data } = await supabase
      .from('readings')
      .select('recorded_at, movement_score, event_type')
      .eq('patient_id', patientId)
      .gte('recorded_at', oneDayAgo)
      .order('recorded_at', { ascending: true })

    const formatted = (data || []).map((r) => ({
      time: new Date(r.recorded_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      }),
      score: r.movement_score ?? 0
    }))
    setMovementData(formatted)
  }

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined) return '—'
    if (seconds < 60) return `${seconds}s`
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    if (m < 60) return `${m}m ${s}s`
    const h = Math.floor(m / 60)
    return `${h}h ${m % 60}m`
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-40 bg-white shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center gap-4">
          <button
            onClick={() => navigate('/dashboard')}
            className="text-slate-600 hover:text-slate-900"
          >
            ← Back
          </button>
          <h1 className="text-xl font-bold text-slate-800">📊 Reports</h1>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {/* Range selector */}
        <div className="bg-white p-2 rounded-lg shadow inline-flex gap-1">
          {[
            { key: '24h', label: 'Last 24 hours' },
            { key: '7d', label: 'Last 7 days' },
            { key: 'all', label: 'All time' }
          ].map((opt) => (
            <button
              key={opt.key}
              onClick={() => setRange(opt.key)}
              className={`px-4 py-1.5 rounded text-sm font-medium transition ${
                range === opt.key
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-slate-500">Loading reports...</p>
        ) : (
          <>
            {/* Top stat cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard icon="👤" label="Total patients" value={stats.totalPatients} color="bg-slate-100 text-slate-800" />
              <StatCard
                icon="🔄"
                label="Repositionings"
                value={stats.majorRepos + stats.minorRepos}
                sub={`${stats.majorRepos} major · ${stats.minorRepos} minor`}
                color="bg-blue-50 text-blue-800"
              />
              <StatCard
                icon="🔔"
                label="Alerts"
                value={stats.totalAlerts}
                sub={`${stats.pending} pending`}
                color="bg-amber-50 text-amber-800"
              />
              <StatCard
                icon="⏱️"
                label="Avg response time"
                value={formatDuration(stats.avgResponseSeconds)}
                sub={`${stats.acknowledged} acknowledged`}
                color="bg-emerald-50 text-emerald-800"
              />
            </div>

            {/* Movement line chart */}
            <div className="bg-white p-6 rounded-lg shadow">
              <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
                <h2 className="font-semibold text-slate-800">📈 Movement Score — Last 24h</h2>
                <select
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(e.target.value)}
                  className="border border-slate-300 rounded px-3 py-1.5 text-sm"
                >
                  {patients.length === 0 && <option value="">No patients</option>}
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name || `Unnamed (Bed ${p.bed_number})`}
                    </option>
                  ))}
                </select>
              </div>

              {movementData.length === 0 ? (
                <p className="text-slate-400 text-sm text-center py-12">
                  No movement data for this patient in the last 24 hours.
                </p>
              ) : (
                <div className="w-full h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={movementData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line
                        type="monotone"
                        dataKey="score"
                        stroke="#2563eb"
                        strokeWidth={2}
                        dot={false}
                        name="Movement score"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Repositioning bar chart */}
            <div className="bg-white p-6 rounded-lg shadow">
              <h2 className="font-semibold text-slate-800 mb-4">
                📊 Repositionings — Last 7 Days
              </h2>
              {repositioningData.length === 0 ? (
                <p className="text-slate-400 text-sm text-center py-12">
                  No repositioning events in the last 7 days.
                </p>
              ) : (
                <div className="w-full h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={repositioningData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="major" fill="#3b82f6" name="Major" />
                      <Bar dataKey="minor" fill="#10b981" name="Minor" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Second row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white p-6 rounded-lg shadow">
                <h2 className="font-semibold text-slate-800 mb-4">Acknowledgment Location</h2>
                <div className="space-y-3">
                  <BarRow
                    label="🛏️ Bedside"
                    value={stats.bedsideAcks}
                    total={stats.bedsideAcks + stats.stationAcks}
                    color="bg-blue-500"
                  />
                  <BarRow
                    label="🖥️ Nurse station"
                    value={stats.stationAcks}
                    total={stats.bedsideAcks + stats.stationAcks}
                    color="bg-emerald-500"
                  />
                </div>
              </div>

              <div className="bg-white p-6 rounded-lg shadow">
                <h2 className="font-semibold text-slate-800 mb-4">Alerts by Severity</h2>
                <div className="space-y-3">
                  <BarRow label="ℹ️ Info" value={stats.bySeverity.info} total={stats.totalAlerts} color="bg-blue-500" />
                  <BarRow label="⚠️ Urgent" value={stats.bySeverity.urgent} total={stats.totalAlerts} color="bg-amber-500" />
                  <BarRow label="🚨 Emergency" value={stats.bySeverity.emergency} total={stats.totalAlerts} color="bg-red-500" />
                </div>
              </div>
            </div>

            {/* Recent alerts table */}
            <div className="bg-white p-6 rounded-lg shadow">
              <h2 className="font-semibold text-slate-800 mb-4">Recent Alerts</h2>
              {recentAlerts.length === 0 ? (
                <p className="text-slate-400 text-sm">No alerts in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="text-left text-slate-500 border-b">
                        <th className="py-2 pr-4 font-medium">Time</th>
                        <th className="py-2 pr-4 font-medium">Severity</th>
                        <th className="py-2 pr-4 font-medium">Message</th>
                        <th className="py-2 pr-4 font-medium">Status</th>
                        <th className="py-2 pr-4 font-medium">Response</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentAlerts.map((a) => {
                        const responseTime = a.acknowledged_at
                          ? Math.round(
                              (new Date(a.acknowledged_at) - new Date(a.created_at)) / 1000
                            )
                          : null
                        return (
                          <tr key={a.id} className="border-b last:border-0">
                            <td className="py-2 pr-4 text-slate-600 whitespace-nowrap">
                              {new Date(a.created_at).toLocaleString()}
                            </td>
                            <td className="py-2 pr-4">
                              <span
                                className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                                  a.severity === 'emergency'
                                    ? 'bg-red-100 text-red-800'
                                    : a.severity === 'urgent'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-blue-100 text-blue-800'
                                }`}
                              >
                                {a.severity}
                              </span>
                            </td>
                            <td className="py-2 pr-4 text-slate-700 max-w-xs truncate">
                              {a.message}
                            </td>
                            <td className="py-2 pr-4">
                              {a.acknowledged ? (
                                <span className="text-emerald-600 font-medium">
                                  ✅ {a.acknowledged_location || 'ack'}
                                </span>
                              ) : (
                                <span className="text-amber-600 font-medium">⏳ pending</span>
                              )}
                            </td>
                            <td className="py-2 pr-4 text-slate-600">
                              {responseTime !== null ? formatDuration(responseTime) : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  )
}

function StatCard({ icon, label, value, sub, color }) {
  return (
    <div className={`rounded-lg shadow p-5 ${color}`}>
      <div className="flex items-center gap-2 mb-1">
        <span className="text-xl">{icon}</span>
        <span className="text-xs font-medium uppercase tracking-wide opacity-75">{label}</span>
      </div>
      <p className="text-3xl font-bold">{value}</p>
      {sub && <p className="text-xs mt-1 opacity-75">{sub}</p>}
    </div>
  )
}

function BarRow({ label, value, total, color }) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-slate-700">{label}</span>
        <span className="text-slate-500">{value} ({percent}%)</span>
      </div>
      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
        <div className={`h-full ${color} transition-all`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}