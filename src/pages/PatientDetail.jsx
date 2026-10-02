import { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'

export default function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [patient, setPatient] = useState(null)
  const [device, setDevice] = useState(null)
  const [tasks, setTasks] = useState([])
  const [notes, setNotes] = useState([])
  const [repos, setRepos] = useState([])
  const [alertStats, setAlertStats] = useState({
    total: 0,
    pending: 0,
    acknowledged: 0,
    bedsideAcks: 0,
    stationAcks: 0
  })
  const [latestReading, setLatestReading] = useState(null)
  const [readings24h, setReadings24h] = useState([])
  const [newTask, setNewTask] = useState('')
  const [newNote, setNewNote] = useState('')
  const [repositionNote, setRepositionNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [expandedRepos, setExpandedRepos] = useState(null) // 'major' | 'minor' | null

  useEffect(() => {
    fetchAll()
  }, [id])

  async function fetchAll() {
    setLoading(true)

    const { data: patientData } = await supabase
      .from('patients')
      .select('*')
      .eq('id', id)
      .single()
    setPatient(patientData)

    // Find linked device
    const { data: deviceData } = await supabase
      .from('devices')
      .select('*')
      .eq('patient_id', id)
      .maybeSingle()
    setDevice(deviceData)

    // Tasks
    const { data: taskData } = await supabase
      .from('tasks')
      .select('*')
      .eq('patient_id', id)
      .order('created_at', { ascending: false })
    setTasks(taskData || [])

    // Notes
    const { data: noteData } = await supabase
      .from('notes')
      .select('*')
      .eq('patient_id', id)
      .order('created_at', { ascending: false })
    setNotes(noteData || [])

    // Repositioning events
    const { data: repoData } = await supabase
      .from('repositioning_events')
      .select('*')
      .eq('patient_id', id)
      .order('created_at', { ascending: false })
      .limit(20)
    setRepos(repoData || [])

    // Alerts for this patient
    const { data: alertData } = await supabase
      .from('alerts')
      .select('*')
      .eq('patient_id', id)

    const alerts = alertData || []
    const acknowledged = alerts.filter((a) => a.acknowledged)
    setAlertStats({
      total: alerts.length,
      pending: alerts.filter((a) => !a.acknowledged).length,
      acknowledged: acknowledged.length,
      bedsideAcks: acknowledged.filter((a) => a.acknowledged_location === 'bedside').length,
      stationAcks: acknowledged.filter((a) => a.acknowledged_location === 'station').length
    })
        // Latest reading
    const { data: readingData } = await supabase
      .from('readings')
      .select('*')
      .eq('patient_id', id)
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    setLatestReading(readingData)

    // 24h readings for summary
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: recentReadings } = await supabase
      .from('readings')
      .select('*')
      .eq('patient_id', id)
      .gte('recorded_at', oneDayAgo)
      .order('recorded_at', { ascending: false })
    setReadings24h(recentReadings || [])

    setLoading(false)
  }

  async function addTask(e) {
    e.preventDefault()
    if (!newTask.trim()) return
    const { data: { user } } = await supabase.auth.getUser()

    await supabase.from('tasks').insert([{
      patient_id: id,
      description: newTask,
      assigned_to: user.id
    }])
    setNewTask('')
    fetchAll()
  }

  async function toggleTask(task) {
    await supabase.from('tasks').update({ completed: !task.completed }).eq('id', task.id)
    fetchAll()
  }

  async function addNote(e) {
    e.preventDefault()
    if (!newNote.trim()) return
    const { data: { user } } = await supabase.auth.getUser()

    await supabase.from('notes').insert([{
      patient_id: id,
      content: newNote,
      created_by: user.id
    }])
    setNewNote('')
    fetchAll()
  }

  async function logMajorRepositioning(e) {
    e.preventDefault()
    const { data: { user } } = await supabase.auth.getUser()

    await supabase.from('repositioning_events').insert([{
      patient_id: id,
      event_type: 'major',
      source: 'nurse',
      notes: repositionNote.trim() || 'Manual repositioning by nurse',
      created_by: user.id
    }])
    setRepositionNote('')
    fetchAll()
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500">Loading...</div>
  }

  if (!patient) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <p className="text-slate-500">Patient not found.</p>
        <Link to="/dashboard" className="text-blue-600 hover:underline">← Back to Dashboard</Link>
      </div>
    )
  }

  const statusColors = {
    stable: 'bg-green-100 text-green-800',
    critical: 'bg-red-100 text-red-800',
    recovering: 'bg-yellow-100 text-yellow-800'
  }

  // Repositioning stats — last 24h
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const recentRepos = repos.filter((r) => new Date(r.created_at) > oneDayAgo)
  const majorCount = recentRepos.filter((r) => r.event_type === 'major').length
  const minorCount = recentRepos.filter((r) => r.event_type === 'minor').length

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-white shadow-sm sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <button
            onClick={() => navigate('/dashboard')}
            className="text-slate-600 hover:text-slate-900"
          >
            ← Back
          </button>
          <h1 className="text-xl font-bold text-slate-800">{patient.name}</h1>
          <span className={`ml-auto text-xs px-2 py-1 rounded-full font-medium ${statusColors[patient.status]}`}>
            {patient.status}
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6 pb-24">
        {/* Patient info + Device info side by side */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Patient */}
          <div className="bg-white p-6 rounded-lg shadow">
            <h2 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
               Patient Info
            </h2>
            <div className="space-y-2 text-sm">
              <div><span className="text-slate-500">Name:</span> <span className="font-medium">{patient.name}</span></div>
              <div><span className="text-slate-500">Bed:</span> <span className="font-medium">{patient.bed_number}</span></div>
              <div><span className="text-slate-500">Age:</span> <span className="font-medium">{patient.age || '—'}</span></div>
              <div><span className="text-slate-500">Condition:</span> <span className="font-medium">{patient.condition || '—'}</span></div>
            </div>
          </div>

          {/* Device */}
          <div className="bg-white p-6 rounded-lg shadow">
            <h2 className="font-semibold text-slate-800 mb-3 flex items-center gap-2">
               Monitoring Device
            </h2>
            {device ? (
              <div className="space-y-2 text-sm">
                <div><span className="text-slate-500">Device ID:</span> <span className="font-medium">{device.device_id}</span></div>
                {device.label && (
                  <div><span className="text-slate-500">Label:</span> <span className="font-medium">{device.label}</span></div>
                )}
                <div>
                  <span className="text-slate-500">Status:</span>{' '}
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                    device.monitoring_enabled ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'
                  }`}>
                    {device.monitoring_enabled ? 'Active' : 'Paused'}
                  </span>
                </div>
                <div className="pt-2 mt-2 border-t space-y-1 text-xs text-slate-500">
                  <div>⏱ First alert: {device.immobility_threshold_minutes} min</div>
                  <div>⚠️ Urgent: {device.urgent_threshold_minutes} min</div>
                  <div>🚨 Emergency: {device.emergency_threshold_minutes} min</div>
                </div>
                <button
                  onClick={() => navigate('/devices')}
                  className="mt-3 text-xs text-blue-600 hover:underline"
                >
                  Manage devices →
                </button>
              </div>
            ) : (
              <div className="text-sm text-slate-500">
                <p className="mb-3">No device assigned to this patient.</p>
                <button
                  onClick={() => navigate('/devices')}
                  className="text-blue-600 hover:underline text-sm"
                >
                  + Register a device →
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Alerts summary */}
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="font-semibold text-slate-800 mb-4">🔔 Alerts Summary</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-slate-800">{alertStats.total}</p>
              <p className="text-xs text-slate-500 mt-1">Total</p>
            </div>
            <div className="bg-amber-50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-amber-700">{alertStats.pending}</p>
              <p className="text-xs text-slate-500 mt-1">Pending</p>
            </div>
            <div className="bg-emerald-50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-emerald-700">{alertStats.acknowledged}</p>
              <p className="text-xs text-slate-500 mt-1">Acknowledged</p>
            </div>
            <div className="bg-blue-50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-blue-700">
                {alertStats.bedsideAcks} / {alertStats.stationAcks}
              </p>
              <p className="text-xs text-slate-500 mt-1">Bedside / Station</p>
            </div>
          </div>
        </div>
              {/* Latest reading + 24h summary */}
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="font-semibold text-slate-800 mb-4">📈 Movement Data</h2>

          {latestReading ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">
                    {latestReading.movement_score?.toFixed(2) ?? '—'}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Movement score</p>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">
                    {latestReading.voltage_peak?.toFixed(0) ?? '—'} mV
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Peak voltage</p>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">
                    {readings24h.filter((r) => r.event_type === 'major').length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Major (24h)</p>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">
                    {readings24h.filter((r) => r.event_type === 'minor').length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Minor (24h)</p>
                </div>
              </div>
              <p className="text-xs text-slate-400 text-center">
                Last reading: {new Date(latestReading.recorded_at).toLocaleString()}
              </p>
            </>
          ) : (
            <p className="text-slate-400 text-sm">
              No readings received yet. Data will appear once the device is active.
            </p>
          )}
        </div>
        
        {/* Repositioning summary */}
<div className="bg-white p-6 rounded-lg shadow">
  <div className="flex justify-between items-center mb-3">
    <h2 className="font-semibold text-slate-800">🔄 Repositioning — Last 24h</h2>
    <span className="text-xs text-slate-400">Click a card to view details</span>
  </div>

  <div className="grid grid-cols-2 gap-4 mb-4">
    <button
      onClick={() => setExpandedRepos(expandedRepos === 'major' ? null : 'major')}
      className={`rounded-lg p-3 text-center transition border-2 ${
        expandedRepos === 'major'
          ? 'bg-blue-100 border-blue-500'
          : 'bg-blue-50 border-transparent hover:border-blue-300'
      }`}
    >
      <p className="text-3xl font-bold text-blue-700">{majorCount}</p>
      <p className="text-xs text-slate-600 mt-1">Major repositionings</p>
      <p className="text-xs text-blue-600 mt-1 font-medium">
        {expandedRepos === 'major' ? '▲ Hide details' : '▼ View details'}
      </p>
    </button>

    <button
      onClick={() => setExpandedRepos(expandedRepos === 'minor' ? null : 'minor')}
      className={`rounded-lg p-3 text-center transition border-2 ${
        expandedRepos === 'minor'
          ? 'bg-emerald-100 border-emerald-500'
          : 'bg-emerald-50 border-transparent hover:border-emerald-300'
      }`}
    >
      <p className="text-3xl font-bold text-emerald-700">{minorCount}</p>
      <p className="text-xs text-slate-600 mt-1">Minor movements</p>
      <p className="text-xs text-emerald-600 mt-1 font-medium">
        {expandedRepos === 'minor' ? '▲ Hide details' : '▼ View details'}
      </p>
    </button>
  </div>

  {/* Expanded event list — only shows when a card is clicked */}
  {expandedRepos && (
    <div className="mb-4 border rounded-lg overflow-hidden">
      <div className={`px-3 py-2 text-xs font-semibold ${
        expandedRepos === 'major'
          ? 'bg-blue-100 text-blue-800'
          : 'bg-emerald-100 text-emerald-800'
      }`}>
        {expandedRepos === 'major' ? 'Major Repositionings' : 'Minor Movements'} — last 24 hours
      </div>

      {(() => {
        const filtered = recentRepos.filter((r) => r.event_type === expandedRepos)
        if (filtered.length === 0) {
          return (
            <p className="p-3 text-sm text-slate-400">
              No {expandedRepos} events in the last 24 hours.
            </p>
          )
        }
        return (
          <ul className="divide-y">
            {filtered.map((r) => (
              <li key={r.id} className="flex items-start justify-between p-3 text-sm">
                <div className="flex-1">
                  <p className="text-slate-700 font-medium capitalize">
                    {r.event_type}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {r.source === 'device' ? '· detected by device' : '· logged by nurse'}
                    </span>
                  </p>
                  {r.notes && (
                    <p className="text-xs text-slate-500 mt-0.5">{r.notes}</p>
                  )}
                </div>
                <span className="text-xs text-slate-400 whitespace-nowrap ml-3">
                  {new Date(r.created_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )
      })()}
    </div>
  )}

  <form onSubmit={logMajorRepositioning} className="flex gap-2">
    <input
      value={repositionNote}
      onChange={(e) => setRepositionNote(e.target.value)}
      placeholder="Optional note (e.g. turned to left side)"
      className="flex-1 border border-slate-300 rounded px-3 py-2 text-sm"
    />
    <button className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium whitespace-nowrap">
      Log Major Reposition
    </button>
  </form>
</div>
        {/* Tasks */}
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="font-semibold text-slate-800 mb-3">Tasks</h2>
          <form onSubmit={addTask} className="flex gap-2 mb-4">
            <input
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              placeholder="e.g. Reposition patient at 14:00"
              className="flex-1 border border-slate-300 rounded px-3 py-2 text-sm"
            />
            <button className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium">
              Add
            </button>
          </form>

          {tasks.length === 0 ? (
            <p className="text-slate-400 text-sm">No tasks yet.</p>
          ) : (
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={t.completed}
                    onChange={() => toggleTask(t)}
                    className="w-4 h-4"
                  />
                  <span className={t.completed ? 'line-through text-slate-400' : 'text-slate-700'}>
                    {t.description}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Notes */}
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="font-semibold text-slate-800 mb-3">Shift Notes</h2>
          <form onSubmit={addNote} className="mb-4">
            <textarea
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="e.g. Patient stable, ate lunch, no complaints."
              rows={2}
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            />
            <button className="mt-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium">
              Add Note
            </button>
          </form>

          {notes.length === 0 ? (
            <p className="text-slate-400 text-sm">No notes yet.</p>
          ) : (
            <ul className="space-y-3">
              {notes.map((n) => (
                <li key={n.id} className="border-l-4 border-blue-400 pl-3">
                  <p className="text-slate-700 text-sm">{n.content}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  )
}