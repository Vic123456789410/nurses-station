import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useNavigate } from 'react-router-dom'

export default function Dashboard() {
  const navigate = useNavigate()
  const [patients, setPatients] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formError, setFormError] = useState('')
  const [formData, setFormData] = useState({
    name: '',
    bed_number: '',
    age: '',
    condition: '',
    status: 'stable'
  })

  useEffect(() => {
    fetchPatients()
  }, [])

  async function fetchPatients() {
    setLoading(true)
    const { data, error } = await supabase
      .from('patients')
      .select('*')
      .order('bed_number', { ascending: true })
    if (error) console.error(error)
    else setPatients(data)
    setLoading(false)
  }

  async function handleAddPatient(e) {
    e.preventDefault()
    setFormError('')

    const bedNumber = formData.bed_number.trim().toUpperCase()

    const { data: existing } = await supabase
      .from('patients')
      .select('id, name')
      .ilike('bed_number', bedNumber)
      .maybeSingle()

    if (existing) {
      setFormError(`Bed ${bedNumber} is already assigned to ${existing.name}. Please choose a different bed.`)
      return
    }

    const { data: { user } } = await supabase.auth.getUser()

    const { error } = await supabase.from('patients').insert([{
      name: formData.name.trim(),
      bed_number: bedNumber,
      age: formData.age ? parseInt(formData.age) : null,
      condition: formData.condition.trim(),
      status: formData.status,
      created_by: user.id
    }])

    if (error) {
      if (error.code === '23505') {
        setFormError(`Bed ${bedNumber} is already taken. Please choose a different bed.`)
      } else {
        setFormError('Error: ' + error.message)
      }
    } else {
      setFormData({ name: '', bed_number: '', age: '', condition: '', status: 'stable' })
      setShowForm(false)
      setFormError('')
      fetchPatients()
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this patient?')) return
    await supabase.from('patients').delete().eq('id', id)
    fetchPatients()
  }

  async function handleLogout() {
    await supabase.auth.signOut()
    navigate('/')
  }

  const statusColors = {
    stable: 'bg-green-100 text-green-800',
    critical: 'bg-red-100 text-red-800',
    recovering: 'bg-yellow-100 text-yellow-800'
  }

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Sticky header */}
      <header className="sticky top-0 z-40 bg-white shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-4 flex justify-between items-center">
          <h1 className="text-xl font-bold text-slate-800 flex item-center gap-2"><img src="/favicon.png" alt="" className="w-6 h-6" />Immobility Monitoring</h1>
          <button
            onClick={handleLogout}
            className="text-sm bg-red-500 hover:bg-red-600 text-white px-3 py-1.5 rounded"
          >
            Logout
          </button>
        </div>
      </header>

      {/* Main content — extra bottom padding so floating button doesn't cover cards */}
      <main className="max-w-6xl mx-auto px-4 py-6 pb-28">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-slate-800">Patients</h2>
        </div>

        {/* Add form */}
        {showForm && (
          <form onSubmit={handleAddPatient} className="bg-white p-4 rounded-lg shadow mb-6 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                placeholder="Patient name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                className="border border-slate-300 rounded px-3 py-2"
              />
              <input
                placeholder="Bed number (e.g. A-12)"
                value={formData.bed_number}
                onChange={(e) => setFormData({ ...formData, bed_number: e.target.value })}
                required
                className="border border-slate-300 rounded px-3 py-2"
              />
              <input
                type="number"
                placeholder="Age"
                value={formData.age}
                onChange={(e) => setFormData({ ...formData, age: e.target.value })}
                className="border border-slate-300 rounded px-3 py-2"
              />
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="border border-slate-300 rounded px-3 py-2"
              >
                <option value="stable">Stable</option>
                <option value="recovering">Recovering</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <textarea
              placeholder="Condition / diagnosis notes"
              value={formData.condition}
              onChange={(e) => setFormData({ ...formData, condition: e.target.value })}
              className="w-full border border-slate-300 rounded px-3 py-2"
              rows={2}
            />

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">
                ⚠️ {formError}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded font-medium"
              >
                Save Patient
              </button>
              <button
                type="button"
                onClick={() => { setShowForm(false); setFormError('') }}
                className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded font-medium"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Patient list */}
        {loading ? (
          <p className="text-slate-500">Loading patients...</p>
        ) : patients.length === 0 ? (
          <div className="bg-white p-8 rounded-lg shadow text-center text-slate-500">
            No patients yet. Tap <span className="font-semibold">Add Patient</span> to get started.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {patients.map((p) => (
              <div
                key={p.id}
                onClick={() => navigate(`/patient/${p.id}`)}
                className="bg-white rounded-lg shadow p-4 cursor-pointer hover:shadow-md transition"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-bold text-lg text-slate-800">{p.name}</h3>
                    <p className="text-sm text-slate-500">Bed {p.bed_number} · Age {p.age || '—'}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium ${statusColors[p.status]}`}>
                    {p.status}
                  </span>
                </div>
                {p.condition && (
                  <p className="mt-3 text-sm text-slate-600">{p.condition}</p>
                )}
                <div className="mt-4 flex justify-end">
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(p.id) }}
                    className="text-red-500 hover:text-red-700 text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Floating labeled Add Patient button */}
      <button
        onClick={() => { setShowForm(!showForm); setFormError('') }}
        className="fixed bottom-6 right-6 z-50 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-3 rounded-full shadow-lg flex items-center gap-2 transition"
      >
        {showForm ? (
          <>
            <span className="text-xl leading-none">×</span>
            <span>Close</span>
          </>
        ) : (
          <>
            <span className="text-xl leading-none">+</span>
            <span>Add Patient</span>
          </>
        )}
      </button>
    </div>
  )
}