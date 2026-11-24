import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useNavigate } from 'react-router-dom'
import PageShell from '../components/PageShell'
import { useCurrentUser } from '../hooks/useCurrentUser'

export default function Manage() {
  const navigate = useNavigate()
  const { organizationId, loading: userLoading } = useCurrentUser()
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

  useEffect(() => {
    if (organizationId) {
      fetchPatients()
    }
  }, [organizationId])

  async function fetchPatients() {
    if (!organizationId) return
    setLoading(true)
    const { data } = await supabase
      .from('patients')
      .select('*')
      .eq('organization_id', organizationId)
      .order('bed_number', { ascending: true })
    setPatients(data || [])
    setLoading(false)
  }

  function resetForm() {
    setFormData({
      name: '', bed_number: '', age: '', condition: '',
      status: 'stable', hospital_id: '', weight_kg: ''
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

    const { data: existing } = await supabase
      .from('patients')
      .select('id, name')
      .ilike('bed_number', bedNumber)
      .maybeSingle()

    if (existing && existing.id !== editingId) {
      setFormError(`Bed ${bedNumber} is already assigned to ${existing.name || 'another patient'}.`)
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
      pending: !formData.name.trim(),
      organization_id: organizationId
    }

    let error
    if (editingId) {
      const result = await supabase.from('patients').update(patientData).eq('id', editingId)
      error = result.error
    } else {
      const result = await supabase.from('patients').insert([{ ...patientData, created_by: user.id }])
      error = result.error
    }

    if (error) {
      if (error.code === '23505') setFormError(`Bed ${bedNumber} is already taken.`)
      else setFormError('Error: ' + error.message)
    } else {
      resetForm()
      setShowForm(false)
      fetchPatients()
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this patient? This will also remove their tasks and notes.')) return
    await supabase.from('patients').delete().eq('id', id)
    fetchPatients()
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
      (p.name || '').toLowerCase().includes(term) ||
      (p.condition || '').toLowerCase().includes(term) ||
      (p.hospital_id || '').toLowerCase().includes(term)
    )
  })

  return (
    <PageShell>
      <header className="sticky top-0 z-30 bg-white shadow-sm">
        <div className="px-6 py-4">
          <h1 className="text-2xl font-bold text-slate-800">Manage Patients</h1>
          <p className="text-xs text-slate-500 mt-0.5">Add, edit, or remove patient records</p>
        </div>
      </header>

      <main className="px-6 py-6 pb-28">
        <div className="mb-6 relative">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 pointer-events-none"
            fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, hospital ID, or condition..."
            className="w-full bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {showForm && (
          <form onSubmit={handleSubmit} className="bg-white p-6 rounded-lg shadow-md mb-6 border border-slate-200">
            <h3 className="font-bold text-lg text-slate-800 border-b pb-2 mb-4">
              {editingId ? 'Edit Patient' : 'Add New Patient'}
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Patient Name</label>
                <input placeholder="e.g. John Doe" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Bed Number</label>
                <input placeholder="e.g. 01" value={formData.bed_number} onChange={(e) => setFormData({ ...formData, bed_number: e.target.value })} required className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Hospital ID</label>
                <input placeholder="e.g. HSP-001" value={formData.hospital_id} onChange={(e) => setFormData({ ...formData, hospital_id: e.target.value })} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Age</label>
                <input type="number" placeholder="e.g. 22" value={formData.age} onChange={(e) => setFormData({ ...formData, age: e.target.value })} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Weight (kg)</label>
                <input type="number" step="0.1" placeholder="e.g. 55" value={formData.weight_kg} onChange={(e) => setFormData({ ...formData, weight_kg: e.target.value })} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Status</label>
                <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                  <option value="stable">Stable</option>
                  <option value="recovering">Recovering</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-semibold text-slate-700 mb-1">Condition / Diagnosis</label>
              <textarea placeholder="e.g. Cholera" value={formData.condition} onChange={(e) => setFormData({ ...formData, condition: e.target.value })} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 outline-none" rows={2} />
            </div>

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mb-4">⚠️ {formError}</div>
            )}

            <div className="flex gap-3">
              <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-semibold transition">
                {editingId ? 'Update Patient' : 'Save Patient'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); resetForm() }} className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-2.5 rounded-lg font-semibold transition">
                Cancel
              </button>
            </div>
          </form>
        )}

        {(loading || userLoading) ? (
          <p className="text-slate-500">Loading patients...</p>
        ) : filteredPatients.length === 0 ? (
          <div className="bg-white p-8 rounded-lg shadow text-center text-slate-500">
            {patients.length === 0 ? 'No patients yet. Click "Add Patient".' : `No patients match "${searchTerm}".`}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPatients.map((p) => {
              const isPending = p.pending || !p.name || p.name.trim() === ''
              return (
                <div key={p.id} onClick={() => navigate(`/patient/${p.id}`)} className={`bg-white rounded-lg shadow p-4 cursor-pointer hover:shadow-md transition ${isPending ? 'border-2 border-amber-300' : ''}`}>
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-bold text-lg text-slate-800">{isPending ? 'Unnamed patient' : p.name}</h3>
                      <p className="text-sm text-slate-500">
                        Bed {p.bed_number}
                        {p.hospital_id ? ` · ID ${p.hospital_id}` : ''}
                        {p.age ? ` · Age ${p.age}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-xs px-2 py-1 rounded-full font-medium ${statusColors[p.status]}`}>{p.status}</span>
                      {isPending && <span className="text-xs px-2 py-1 rounded-full font-medium bg-amber-100 text-amber-800">Pending</span>}
                    </div>
                  </div>
                  {p.condition && <p className="mt-3 text-sm text-slate-600">{p.condition}</p>}
                  {p.weight_kg && <p className="mt-2 text-xs text-slate-500">⚖️ {p.weight_kg} kg</p>}
                  <div className="mt-4 flex justify-end gap-3">
                    {isPending && (
                      <button onClick={(e) => { e.stopPropagation(); startEdit(p) }} className="text-amber-600 hover:text-amber-800 text-sm font-medium">Complete</button>
                    )}
                    <button onClick={(e) => { e.stopPropagation(); startEdit(p) }} className="text-blue-600 hover:text-blue-800 text-sm font-medium">Edit</button>
                    <button onClick={(e) => { e.stopPropagation(); handleDelete(p.id) }} className="text-red-500 hover:text-red-700 text-sm font-medium">Delete</button>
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
    </PageShell>
  )
}