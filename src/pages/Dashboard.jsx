import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useNavigate } from 'react-router-dom'

export default function Dashboard() {
  const navigate = useNavigate()
  const [patients, setPatients] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [formError, setFormError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
 const [formData, setFormData] = useState({
  name: '',
  bed_number: '',
  age: '',
  condition: '',
  status: 'stable',
  hospital_id: '',
  weight_kg: ''
   })
  const [profile, setProfile] = useState(null)
  const [orgName, setOrgName] = useState('')
  const [wardName, setWardName] = useState('')

  useEffect(() => {
    fetchPatients()
  }, [])

useEffect(() => {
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
  loadProfile()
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

  function resetForm() {
  setFormData({
    name: '',
    bed_number: '',
    age: '',
    condition: '',
    status: 'stable',
    hospital_id: '',
    weight_kg: ''
  })
  setEditingId(null)
  setFormError('')
}

  function startEdit(patient) {
  setFormData({
    name: patient.name || '',
    bed_number: patient.bed_number,
    age: patient.age?.toString() || '',
    condition: patient.condition || '',
    status: patient.status,
    hospital_id: patient.hospital_id || '',
    weight_kg: patient.weight_kg?.toString() || ''
  })
  setEditingId(patient.id)
  setShowForm(true)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
  async function handleSubmit(e) {
    e.preventDefault()
    setFormError('')

    const bedNumber = formData.bed_number.trim().toUpperCase()

    // Check if bed is taken by ANOTHER patient (not this one if editing)
    const { data: existing } = await supabase
      .from('patients')
      .select('id, name')
      .ilike('bed_number', bedNumber)
      .maybeSingle()

    if (existing && existing.id !== editingId) {
      setFormError(`Bed ${bedNumber} is already assigned to ${existing.name}. Please choose a different bed.`)
      return
    }

    const { data: { user } } = await supabase.auth.getUser()

    const patientData = {
      name: formData.name.trim() || null,
      bed_number: bedNumber,
      age: formData.age ? parseInt(formData.age) : null,
      condition: formData.condition.trim(),
      status: formData.status,
      hospital_id: formData.hospital_id.trim() || null,
      weight_kg: formData.weight_kg ? parseFloat(formData.weight_kg) : null,
      pending: !formData.name.trim() // Pending if no name
    }

    let error

    if (editingId) {
      // Update existing patient
      const result = await supabase
        .from('patients')
        .update(patientData)
        .eq('id', editingId)
      error = result.error
    } else {
      // Insert new patient
      const result = await supabase
        .from('patients')
        .insert([{ ...patientData, created_by: user.id }])
      error = result.error
    }

    if (error) {
      if (error.code === '23505') {
        setFormError(`Bed ${bedNumber} is already taken. Please choose a different bed.`)
      } else {
        setFormError('Error: ' + error.message)
      }
    } else {
      resetForm()
      setShowForm(false)
      fetchPatients()
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this patient? This will also remove all their tasks and notes.')) return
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

  const filteredPatients = patients.filter((p) => {
    if (!searchTerm.trim()) return true
    const term = searchTerm.toLowerCase()
    return (
      p.name.toLowerCase().includes(term) ||
      p.bed_number.toLowerCase().includes(term) ||
      (p.condition || '').toLowerCase().includes(term)
    )
  })

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-40 bg-white shadow-sm">
       <div className="max-w-6xl mx-auto px-4 py-4 flex justify-between items-center">
        <div>
  <h1 className="text-xl font-bold text-slate-800">🏥 Immobility Monitoring</h1>
  {(orgName || wardName) && (
    <p className="text-xs text-slate-500">
      {orgName}{wardName ? ` · ${wardName}` : ''}
      {profile?.role === 'personal' && ' · Home care'}
    </p>
  )}
</div>
       <div className="flex gap-2">
      <button
        onClick={() => navigate('/devices')}
        className="text-sm bg-blue-500 hover:bg-blue-600 text-white px-3 py-1.5 rounded"
      >
         Devices
         </button>
          <button
        onClick={handleLogout}
        className="text-sm bg-red-500 hover:bg-red-600 text-white px-3 py-1.5 rounded"
      >
        Logout
          </button>
        </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-28">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-slate-800">Patients</h2>
        </div>

        {/* Search bar */}
        {patients.length > 0 && (
          <div className="mb-4">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder=" Search by name, bed, or condition..."
              className="w-full bg-white border border-slate-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        )}

        {/* Add/Edit form */}
        {showForm && (
          <form onSubmit={handleSubmit} className="bg-white p-4 rounded-lg shadow mb-6 space-y-3">
            <h3 className="font-semibold text-slate-800">
              {editingId ? 'Edit Patient' : 'Add New Patient'}
            </h3>
           <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
  <input
    placeholder="Patient name"
    value={formData.name}
    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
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
    placeholder="Hospital ID (e.g. HSP-00123)"
    value={formData.hospital_id}
    onChange={(e) => setFormData({ ...formData, hospital_id: e.target.value })}
    className="border border-slate-300 rounded px-3 py-2"
  />
  <input
    type="number"
    placeholder="Age"
    value={formData.age}
    onChange={(e) => setFormData({ ...formData, age: e.target.value })}
    className="border border-slate-300 rounded px-3 py-2"
  />
  <input
    type="number"
    step="0.1"
    placeholder="Weight (kg)"
    value={formData.weight_kg}
    onChange={(e) => setFormData({ ...formData, weight_kg: e.target.value })}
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
                {editingId ? 'Update Patient' : 'Save Patient'}
              </button>
              <button
                type="button"
                onClick={() => { setShowForm(false); resetForm() }}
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
        ) : filteredPatients.length === 0 ? (
          <div className="bg-white p-8 rounded-lg shadow text-center text-slate-500">
            No patients match "{searchTerm}".
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPatients.map((p) => {
  const isPending = p.pending || !p.name || p.name.trim() === ''

  return (
    <div
      key={p.id}
      onClick={() => navigate(`/patient/${p.id}`)}
      className={`bg-white rounded-lg shadow p-4 cursor-pointer hover:shadow-md transition ${
        isPending ? 'border-2 border-amber-300' : ''
      }`}
    >
      <div className="flex justify-between items-start">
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

      {p.condition && (
        <p className="mt-3 text-sm text-slate-600">{p.condition}</p>
      )}

      {p.weight_kg && (
        <p className="mt-2 text-xs text-slate-500">⚖️ {p.weight_kg} kg</p>
      )}

      <div className="mt-4 flex justify-end gap-3">
        {isPending && (
          <button
            onClick={(e) => { e.stopPropagation(); startEdit(p) }}
            className="text-amber-600 hover:text-amber-800 text-sm font-medium"
          >
            Complete
          </button>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); startEdit(p) }}
          className="text-blue-600 hover:text-blue-800 text-sm font-medium"
        >
          Edit
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); handleDelete(p.id) }}
          className="text-red-500 hover:text-red-700 text-sm font-medium"
        >
          Delete
        </button>
      </div>
    </div>
  )
})}
          </div>
        )}
      </main>

      <button
        onClick={() => {
          if (showForm && !editingId) {
            setShowForm(false)
            resetForm()
          } else {
            resetForm()
            setShowForm(true)
          }
        }}
        className="fixed bottom-6 right-6 z-50 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-3 rounded-full shadow-lg flex items-center gap-2 transition"
      >
        {showForm && !editingId ? (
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