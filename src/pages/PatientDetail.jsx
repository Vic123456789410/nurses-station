import { useEffect, useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'

export default function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [patient, setPatient] = useState(null)
  const [tasks, setTasks] = useState([])
  const [notes, setNotes] = useState([])
  const [repos, setRepos] = useState([])
  const [newTask, setNewTask] = useState('')
  const [newNote, setNewNote] = useState('')
  const [repositionNote, setRepositionNote] = useState('')
  const [loading, setLoading] = useState(true)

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
      .order('created_at', { ascending: false })
      .limit(20)
    setRepos(repoData || [])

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

  // Repositioning stats — last 24 hours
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
        {/* Patient info */}
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="font-semibold text-slate-800 mb-3">Patient Info</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><span className="text-slate-500">Bed:</span> <span className="font-medium">{patient.bed_number}</span></div>
            <div><span className="text-slate-500">Age:</span> <span className="font-medium">{patient.age || '—'}</span></div>
            <div className="col-span-2"><span className="text-slate-500">Condition:</span> <span className="font-medium">{patient.condition || '—'}</span></div>
          </div>
        </div>

        {/* Repositioning summary */}
        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex justify-between items-start mb-3">
            <h2 className="font-semibold text-slate-800">🔄 Repositioning — Last 24h</h2>
          </div>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div className="bg-blue-50 rounded-lg p-3 text-center">
              <p className="text-3xl font-bold text-blue-700">{majorCount}</p>
              <p className="text-xs text-slate-600 mt-1">Major repositionings</p>
            </div>
            <div className="bg-emerald-50 rounded-lg p-3 text-center">
              <p className="text-3xl font-bold text-emerald-700">{minorCount}</p>
              <p className="text-xs text-slate-600 mt-1">Minor movements</p>
            </div>
          </div>

          <form onSubmit={logMajorRepositioning} className="flex gap-2 mb-4">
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

          {repos.length === 0 ? (
            <p className="text-slate-400 text-sm">No repositioning events yet.</p>
          ) : (
            <ul className="space-y-2 max-h-60 overflow-y-auto">
              {repos.map((r) => (
                <li key={r.id} className="flex items-start gap-3 text-sm border-l-4 pl-3 py-1
                  ${r.event_type === 'major' ? 'border-blue-400' : 'border-emerald-400'}">
                  <span className="text-lg leading-none">
                    {r.event_type === 'major' ? '🛏️' : '💤'}
                  </span>
                  <div className="flex-1">
                    <p className="text-slate-700">
                      <span className="font-medium capitalize">{r.event_type}</span>
                      {' '}
                      <span className="text-xs text-slate-500">
                        ({r.source === 'device' ? 'device detected' : 'logged by nurse'})
                      </span>
                    </p>
                    {r.notes && <p className="text-xs text-slate-500">{r.notes}</p>}
                  </div>
                  <span className="text-xs text-slate-400 whitespace-nowrap">
                    {new Date(r.created_at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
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