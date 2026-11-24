import { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import PageShell from '../components/PageShell'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { formatDeviceLastSeen, isDeviceConnected } from '../deviceStatus'

export default function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { organizationId, loading: userLoading } = useCurrentUser()
  const [patient, setPatient] = useState(null)
  const [device, setDevice] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [tasks, setTasks] = useState([])
  const [notes, setNotes] = useState([])
  const [repos, setRepos] = useState([])
  const [alertStats, setAlertStats] = useState({
    total: 0, pending: 0, acknowledged: 0, bedsideAcks: 0, stationAcks: 0
  })
  const [latestReading, setLatestReading] = useState(null)
  const [readings24h, setReadings24h] = useState([])
  const [newTask, setNewTask] = useState('')
  const [newNote, setNewNote] = useState('')
  const [repositionNote, setRepositionNote] = useState('')
  const [expandedRepos, setExpandedRepos] = useState(null)
  const [loading, setLoading] = useState(true)

  // Edit mode state
  const [showEditForm, setShowEditForm] = useState(false)
  const [editData, setEditData] = useState({
    name: '', bed_number: '', age: '', condition: '',
    status: 'stable', hospital_id: '', weight_kg: ''
  })
  const [editError, setEditError] = useState('')
  const [saving, setSaving] = useState(false)

   useEffect(() => {
    if (organizationId && id) {
      fetchAll()
    }
  }, [id, organizationId])

   useEffect(() => {
     const interval = setInterval(() => setNow(Date.now()), 5000)
     return () => clearInterval(interval)
   }, [])

   useEffect(() => {
     if (!device?.id || !organizationId) return

     const channel = supabase
       .channel(`patient-device-${device.id}`)
       .on(
         'postgres_changes',
         { event: 'UPDATE', schema: 'public', table: 'devices', filter: `id=eq.${device.id}` },
         ({ new: updatedDevice }) => {
           setDevice(updatedDevice)
           setNow(Date.now())
         }
       )
       .subscribe()

     return () => {
       supabase.removeChannel(channel)
     }
   }, [device?.id, organizationId])

  async function fetchAll() {
    setLoading(true)

      async function fetchAll() {
    if (!organizationId) return
    setLoading(true)

    const { data: patientData } = await supabase
      .from('patients')
      .select('*')
      .eq('id', id)
      .eq('organization_id', organizationId)
      .maybeSingle()
    setPatient(patientData)

    if (!patientData) {
      setLoading(false)
      return
    }

    const { data: deviceData } = await supabase
      .from('devices')
      .select('*')
      .eq('patient_id', id)
      .eq('organization_id', organizationId)
      .maybeSingle()
    setDevice(deviceData)

    const { data: taskData } = await supabase
      .from('tasks')
      .select('*')
      .eq('patient_id', id)
      .order('created_at', { ascending: false })
    setTasks(taskData || [])

    const { data: noteData } = await supabase
      .from('notes')
      .select('*')
      .eq('patient_id', id)
      .order('created_at', { ascending: false })
    setNotes(noteData || [])

    const { data: repoData } = await supabase
      .from('repositioning_events')
      .select('*')
      .eq('patient_id', id)
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(20)
    setRepos(repoData || [])

    const { data: alertData } = await supabase
      .from('alerts')
      .select('*')
      .eq('patient_id', id)
      .eq('organization_id', organizationId)

    const alerts = alertData || []
    const acknowledged = alerts.filter((a) => a.acknowledged)
    setAlertStats({
      total: alerts.length,
      pending: alerts.filter((a) => !a.acknowledged).length,
      acknowledged: acknowledged.length,
      bedsideAcks: acknowledged.filter((a) => a.acknowledged_location === 'bedside').length,
      stationAcks: acknowledged.filter((a) => a.acknowledged_location === 'station').length
    })

    const { data: readingData } = await supabase
      .from('readings')
      .select('*')
      .eq('patient_id', id)
      .eq('organization_id', organizationId)
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    setLatestReading(readingData)

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: recentReadings } = await supabase
      .from('readings')
      .select('*')
      .eq('patient_id', id)
      .eq('organization_id', organizationId)
      .gte('recorded_at', oneDayAgo)
      .order('recorded_at', { ascending: false })
    setReadings24h(recentReadings || [])

    setLoading(false)
  }

  function openEditForm() {
    setEditData({
      name: patient.name || '',
      bed_number: patient.bed_number || '',
      age: patient.age?.toString() || '',
      condition: patient.condition || '',
      status: patient.status || 'stable',
      hospital_id: patient.hospital_id || '',
      weight_kg: patient.weight_kg?.toString() || ''
    })
    setEditError('')
    setShowEditForm(true)
  }

  async function handleSavePatient(e) {
    e.preventDefault()
    setSaving(true)
    setEditError('')

    const bedNumber = editData.bed_number.trim().toUpperCase()

    // Check bed uniqueness (excluding this patient)
    const { data: existing } = await supabase
      .from('patients')
      .select('id, name')
      .ilike('bed_number', bedNumber)
      .maybeSingle()

    if (existing && existing.id !== parseInt(id)) {
      setEditError(`Bed ${bedNumber} is already assigned to ${existing.name || 'another patient'}.`)
      setSaving(false)
      return
    }

    const patientUpdate = {
      name: editData.name.trim() || null,
      bed_number: bedNumber,
      age: editData.age ? parseInt(editData.age) : null,
      condition: editData.condition.trim(),
      status: editData.status,
      hospital_id: editData.hospital_id.trim() || null,
      weight_kg: editData.weight_kg ? parseFloat(editData.weight_kg) : null,
      pending: !editData.name.trim()
    }

    const { error } = await supabase
      .from('patients')
      .update(patientUpdate)
      .eq('id', id)

    if (error) {
      if (error.code === '23505') setEditError(`Bed ${bedNumber} is already taken.`)
      else setEditError('Error: ' + error.message)
    } else {
      setShowEditForm(false)
      fetchAll()
    }
    setSaving(false)
  }

  async function addTask(e) {
    e.preventDefault()
    if (!newTask.trim()) return
    const { data: { user } } = await supabase.auth.getUser()
    await supabase.from('tasks').insert([{ patient_id: id, description: newTask, assigned_to: user.id }])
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
    await supabase.from('notes').insert([{ patient_id: id, content: newNote, created_by: user.id }])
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
      created_by: user.id,
      organization_id: organizationId
    }])
      
    setRepositionNote('')
    fetchAll()
  }

  if (loading||userLoading) {
    return (
      <PageShell>
        <div className="flex items-center justify-center min-h-screen">
          <p className="text-slate-500">Loading...</p>
        </div>
      </PageShell>
    )
  }

  if (!patient) {
    return (
      <PageShell>
        <div className="flex flex-col items-center justify-center min-h-screen gap-4">
          <p className="text-slate-500">Patient not found.</p>
          <Link to="/dashboard" className="text-blue-600 hover:underline">← Back to Dashboard</Link>
        </div>
      </PageShell>
    )
  }

  const statusColors = {
    stable: 'bg-green-100 text-green-800',
    critical: 'bg-red-100 text-red-800',
    recovering: 'bg-yellow-100 text-yellow-800'
  }

  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const recentRepos = repos.filter((r) => new Date(r.created_at) > oneDayAgo)
  const majorCount = recentRepos.filter((r) => r.event_type === 'major').length
  const minorCount = recentRepos.filter((r) => r.event_type === 'minor').length

  return (
    <PageShell>
      <header className="bg-white shadow-sm sticky top-0 z-30">
        <div className="px-6 py-4 flex items-center gap-4 flex-wrap">
          <h1 className="text-2xl font-bold text-slate-800">
            {patient.name || 'Unnamed patient'}
          </h1>
          <span className={`text-xs px-2 py-1 rounded-full font-medium ${statusColors[patient.status]}`}>
            {patient.status}
          </span>
          <button
            onClick={openEditForm}
            className="ml-auto text-sm bg-slate-600 hover:bg-slate-700 text-white px-4 py-2 rounded flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Edit Patient
          </button>
        </div>
      </header>

      <main className="px-6 py-6 space-y-6 pb-24">

        {/* EDIT FORM (shown when Edit Patient clicked) */}
        {showEditForm && (
          <div className="bg-white p-6 rounded-lg shadow border-2 border-blue-200">
            <h2 className="font-semibold text-slate-800 mb-4">Edit Patient Information</h2>
            <form onSubmit={handleSavePatient} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  placeholder="Patient name"
                  value={editData.name}
                  onChange={(e) => setEditData({ ...editData, name: e.target.value })}
                  className="border border-slate-300 rounded px-3 py-2"
                />
                <input
                  placeholder="Bed number (e.g. A-12)"
                  value={editData.bed_number}
                  onChange={(e) => setEditData({ ...editData, bed_number: e.target.value })}
                  required
                  className="border border-slate-300 rounded px-3 py-2"
                />
                <input
                  placeholder="Hospital ID (e.g. HSP-00123)"
                  value={editData.hospital_id}
                  onChange={(e) => setEditData({ ...editData, hospital_id: e.target.value })}
                  className="border border-slate-300 rounded px-3 py-2"
                />
                <input
                  type="number"
                  placeholder="Age"
                  value={editData.age}
                  onChange={(e) => setEditData({ ...editData, age: e.target.value })}
                  className="border border-slate-300 rounded px-3 py-2"
                />
                <input
                  type="number"
                  step="0.1"
                  placeholder="Weight (kg)"
                  value={editData.weight_kg}
                  onChange={(e) => setEditData({ ...editData, weight_kg: e.target.value })}
                  className="border border-slate-300 rounded px-3 py-2"
                />
                <select
                  value={editData.status}
                  onChange={(e) => setEditData({ ...editData, status: e.target.value })}
                  className="border border-slate-300 rounded px-3 py-2"
                >
                  <option value="stable">Stable</option>
                  <option value="recovering">Recovering</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <textarea
                placeholder="Condition / diagnosis notes"
                value={editData.condition}
                onChange={(e) => setEditData({ ...editData, condition: e.target.value })}
                className="w-full border border-slate-300 rounded px-3 py-2"
                rows={2}
              />

              {editError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">
                  ⚠️ {editError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded font-medium disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => { setShowEditForm(false); setEditError('') }}
                  className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded font-medium"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Patient + Device */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white p-6 rounded-lg shadow">
            <h2 className="font-semibold text-slate-800 mb-3">👤 Patient Info</h2>
            <div className="space-y-2 text-sm">
              <div><span className="text-slate-500">Name:</span> <span className="font-medium">{patient.name || '—'}</span></div>
              <div><span className="text-slate-500">Bed:</span> <span className="font-medium">{patient.bed_number}</span></div>
              <div><span className="text-slate-500">Hospital ID:</span> <span className="font-medium">{patient.hospital_id || '—'}</span></div>
              <div><span className="text-slate-500">Age:</span> <span className="font-medium">{patient.age || '—'}</span></div>
              <div><span className="text-slate-500">Weight:</span> <span className="font-medium">{patient.weight_kg ? `${patient.weight_kg} kg` : '—'}</span></div>
              <div><span className="text-slate-500">Condition:</span> <span className="font-medium">{patient.condition || '—'}</span></div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow">
            <h2 className="font-semibold text-slate-800 mb-3">📡 Monitoring Device</h2>
            {device ? (
              <div className="space-y-2 text-sm">
                <div><span className="text-slate-500">Device ID:</span> <span className="font-medium">{device.device_id}</span></div>
                {device.label && <div><span className="text-slate-500">Label:</span> <span className="font-medium">{device.label}</span></div>}
                <div>
                  <span className="text-slate-500">Status:</span>{' '}
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${device.monitoring_enabled ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'}`}>
                    {device.monitoring_enabled ? 'Active' : 'Paused'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Connection:</span>{' '}
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${isDeviceConnected(device.last_seen_at, now) ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>
                    {isDeviceConnected(device.last_seen_at, now) ? 'Connected' : 'Offline'}
                  </span>
                </div>
                <div><span className="text-slate-500">Last seen:</span> <span className="font-medium">{formatDeviceLastSeen(device.last_seen_at)}</span></div>
                <div className="pt-2 mt-2 border-t space-y-1 text-xs text-slate-500">
                  <div>⏱ First alert: {device.immobility_threshold_minutes} min</div>
                  <div>⚠️ Urgent: {device.urgent_threshold_minutes} min</div>
                  <div>🚨 Emergency: {device.emergency_threshold_minutes} min</div>
                </div>
              </div>
            ) : (
              <div className="text-sm text-slate-500">
                <p className="mb-3">No device assigned.</p>
                <button onClick={() => navigate('/devices')} className="text-blue-600 hover:underline text-sm">+ Register a device →</button>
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
              <p className="text-2xl font-bold text-blue-700">{alertStats.bedsideAcks} / {alertStats.stationAcks}</p>
              <p className="text-xs text-slate-500 mt-1">Bedside / Station</p>
            </div>
          </div>
        </div>

        {/* Movement Data */}
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="font-semibold text-slate-800 mb-4">📈 Movement Data</h2>
          {latestReading ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">{latestReading.movement_score?.toFixed(2) ?? '—'}</p>
                  <p className="text-xs text-slate-500 mt-1">Movement score</p>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">{latestReading.voltage_peak?.toFixed(0) ?? '—'} mV</p>
                  <p className="text-xs text-slate-500 mt-1">Peak voltage</p>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">{readings24h.filter((r) => r.event_type === 'major').length}</p>
                  <p className="text-xs text-slate-500 mt-1">Major (24h)</p>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-slate-800">{readings24h.filter((r) => r.event_type === 'minor').length}</p>
                  <p className="text-xs text-slate-500 mt-1">Minor (24h)</p>
                </div>
              </div>
              <p className="text-xs text-slate-400 text-center">
                Last reading: {new Date(latestReading.recorded_at).toLocaleString()}
              </p>
            </>
          ) : (
            <p className="text-slate-400 text-sm">No readings received yet.</p>
          )}
        </div>

        {/* Repositioning */}
        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex justify-between items-center mb-3">
            <h2 className="font-semibold text-slate-800">🔄 Repositioning — Last 24h</h2>
            <span className="text-xs text-slate-400">Click a card to view details</span>
          </div>

          <div className="grid grid-cols-2 gap-4 mb-4">
            <button
              onClick={() => setExpandedRepos(expandedRepos === 'major' ? null : 'major')}
              className={`rounded-lg p-3 text-center transition border-2 ${
                expandedRepos === 'major' ? 'bg-blue-100 border-blue-500' : 'bg-blue-50 border-transparent hover:border-blue-300'
              }`}
            >
              <p className="text-3xl font-bold text-blue-700">{majorCount}</p>
              <p className="text-xs text-slate-600 mt-1">Major repositionings</p>
              <p className="text-xs text-blue-600 mt-1 font-medium">{expandedRepos === 'major' ? '▲ Hide details' : '▼ View details'}</p>
            </button>

            <button
              onClick={() => setExpandedRepos(expandedRepos === 'minor' ? null : 'minor')}
              className={`rounded-lg p-3 text-center transition border-2 ${
                expandedRepos === 'minor' ? 'bg-emerald-100 border-emerald-500' : 'bg-emerald-50 border-transparent hover:border-emerald-300'
              }`}
            >
              <p className="text-3xl font-bold text-emerald-700">{minorCount}</p>
              <p className="text-xs text-slate-600 mt-1">Minor movements</p>
              <p className="text-xs text-emerald-600 mt-1 font-medium">{expandedRepos === 'minor' ? '▲ Hide details' : '▼ View details'}</p>
            </button>
          </div>

          {expandedRepos && (
            <div className="mb-4 border rounded-lg overflow-hidden">
              <div className={`px-3 py-2 text-xs font-semibold ${expandedRepos === 'major' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'}`}>
                {expandedRepos === 'major' ? 'Major Repositionings' : 'Minor Movements'} — last 24 hours
              </div>
              {(() => {
                const filtered = recentRepos.filter((r) => r.event_type === expandedRepos)
                if (filtered.length === 0) {
                  return <p className="p-3 text-sm text-slate-400">No {expandedRepos} events in the last 24 hours.</p>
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
                          {r.notes && <p className="text-xs text-slate-500 mt-0.5">{r.notes}</p>}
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
            <button className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium">Add</button>
          </form>
          {tasks.length === 0 ? (
            <p className="text-slate-400 text-sm">No tasks yet.</p>
          ) : (
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-3">
                  <input type="checkbox" checked={t.completed} onChange={() => toggleTask(t)} className="w-4 h-4" />
                  <span className={t.completed ? 'line-through text-slate-400' : 'text-slate-700'}>{t.description}</span>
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
            <button className="mt-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium">Add Note</button>
          </form>
          {notes.length === 0 ? (
            <p className="text-slate-400 text-sm">No notes yet.</p>
          ) : (
            <ul className="space-y-3">
              {notes.map((n) => (
                <li key={n.id} className="border-l-4 border-blue-400 pl-3">
                  <p className="text-slate-700 text-sm">{n.content}</p>
                  <p className="text-xs text-slate-400 mt-1">{new Date(n.created_at).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </PageShell>
  )
}}