import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useNavigate } from 'react-router-dom'
import PageShell from '../components/PageShell'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { formatDeviceLastSeen, isDeviceConnected } from '../deviceStatus'

export default function Devices() {
  const navigate = useNavigate()
  const { organizationId, loading: userLoading } = useCurrentUser()
  const [devices, setDevices] = useState([])
  const [patients, setPatients] = useState([])
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const [showForm, setShowForm] = useState(false)
  const [formError, setFormError] = useState('')
  
  const [formData, setFormData] = useState({
    device_id: '',
    label: '',
    patient_id: '',
    immobility_threshold_minutes: 120
  })

  useEffect(() => {
    if (!organizationId) return

    fetchAll()

    const channel = supabase
      .channel(`devices-${organizationId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'devices', filter: `organization_id=eq.${organizationId}` },
        () => {
          setNow(Date.now())
          fetchAll()
        }
      )
      .subscribe()

    const refreshInterval = setInterval(() => {
      setNow(Date.now())
      fetchAll()
    }, 15000)

    return () => {
      clearInterval(refreshInterval)
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  async function fetchAll() {
    if (!organizationId) return
    setLoading(true)

    const { data: devs } = await supabase
      .from('devices')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
    setDevices(devs || [])

    const { data: pats } = await supabase
      .from('patients')
      .select('id, name, bed_number')
      .eq('organization_id', organizationId)
      .order('bed_number', { ascending: true })
    setPatients(pats || [])

    setLoading(false)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setFormError('')

    const deviceId = formData.device_id.trim()
    if (!deviceId) {
      setFormError('Device ID is required')
      return
    }

    const firstThreshold = parseInt(formData.immobility_threshold_minutes)
    if (isNaN(firstThreshold) || firstThreshold <= 0) {
      setFormError('Threshold must be a valid number greater than 0.')
      return
    }

    if (firstThreshold > 240) {
      setFormError('First alert threshold cannot exceed 240 minutes (4 hours).')
      return
    }

    // Note: We are NOT parsing patient_id as an int anymore because they are UUIDs
    const { error } = await supabase.from('devices').insert([{
      device_id: deviceId,
      label: formData.label.trim() || null,
      patient_id: formData.patient_id ? formData.patient_id : null,
      immobility_threshold_minutes: firstThreshold,
      organization_id: organizationId
    }])

    if (error) {
      if (error.code === '23505') {
        setFormError(`Device ID "${deviceId}" already exists.`)
      } else {
        setFormError('Error: ' + error.message)
      }
    } else {
      setFormData({
        device_id: '',
        label: '',
        patient_id: '',
        immobility_threshold_minutes: 120
      })
      setShowForm(false)
      fetchAll()
    }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this device?')) return
    await supabase.from('devices').delete().eq('id', id)
    fetchAll()
  }

  async function toggleMonitoring(device) {
    await supabase.from('devices').update({
      monitoring_enabled: !device.monitoring_enabled
    }).eq('id', device.id)
    fetchAll()
  }

  return (
    <PageShell>
      <header className="sticky top-0 z-30 bg-white shadow-sm">
        <div className="px-6 py-4">
          <h1 className="text-2xl font-bold text-slate-800">Devices</h1>
          <p className="text-xs text-slate-500 mt-0.5">Manage bedside monitoring units</p>
        </div>
      </header>

      <main className="px-6 py-6 pb-28">
        {showForm && (
          <form onSubmit={handleSubmit} className="bg-white p-4 rounded-lg shadow mb-6 space-y-3">
            <h3 className="font-semibold text-slate-800">Register New Device</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input placeholder="Device ID (e.g. BED_01)" value={formData.device_id} onChange={(e) => setFormData({ ...formData, device_id: e.target.value })} required className="border border-slate-300 rounded px-3 py-2" />
              <input placeholder="Label (optional)" value={formData.label} onChange={(e) => setFormData({ ...formData, label: e.target.value })} className="border border-slate-300 rounded px-3 py-2" />
            </div>

            <div>
              <label className="block text-sm text-slate-600 mb-1">Assign to Patient</label>
              <select value={formData.patient_id} onChange={(e) => setFormData({ ...formData, patient_id: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-2">
                <option value="">— Unassigned —</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.name || `Unnamed`} (Bed {p.bed_number})</option>
                ))}
              </select>
            </div>

            <div className="border-t pt-3">
              <p className="text-sm text-slate-600 mb-2">Alert threshold (minutes without movement)</p>
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">First alert (max 240)</label>
                  <input type="number" min="1" max="240" value={formData.immobility_threshold_minutes} onChange={(e) => setFormData({ ...formData, immobility_threshold_minutes: e.target.value })} className="w-full border border-slate-300 rounded px-3 py-2" />
                </div>
              </div>
            </div>

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">⚠️ {formError}</div>
            )}

            <div className="flex gap-2">
              <button type="submit" className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded font-medium">Register Device</button>
              <button type="button" onClick={() => { setShowForm(false); setFormError('') }} className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded font-medium">Cancel</button>
            </div>
          </form>
        )}
        
        {(loading || userLoading) ? (
          <p className="text-slate-500">Loading devices...</p>
        ) : devices.length === 0 ? (
          <div className="bg-white p-8 rounded-lg shadow text-center text-slate-500">
            No devices registered yet. Tap <span className="font-semibold">Register Device</span> to add one.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {devices.map((d) => {
              const patient = patients.find((p) => p.id === d.patient_id)
              const connected = isDeviceConnected(d.last_seen_at, now)
              return (
                <div key={d.id} className="bg-white rounded-lg shadow p-4">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h3 className="font-bold text-slate-800">{d.device_id}</h3>
                      {d.label && <p className="text-xs text-slate-500">{d.label}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-xs px-2 py-1 rounded-full font-medium ${connected ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>
                        {connected ? 'Connected' : 'Offline'}
                      </span>
                      <span className={`text-xs px-2 py-1 rounded-full font-medium ${d.monitoring_enabled ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-600'}`}>
                        {d.monitoring_enabled ? 'Monitoring active' : 'Monitoring paused'}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-slate-600">
                    {patient ? <>👤 {patient.name || 'Unnamed'} (Bed {patient.bed_number})</> : <span className="text-slate-400">Not assigned</span>}
                  </p>
                  <div className="mt-3 pt-3 border-t text-xs text-slate-500 space-y-1">
                    <p>Last seen: {formatDeviceLastSeen(d.last_seen_at)}</p>
                    <p>⏱ Alert threshold: {d.immobility_threshold_minutes} min</p>
                  </div>
                  <div className="mt-3 flex justify-end gap-3">
                    <button onClick={() => toggleMonitoring(d)} className="text-xs text-amber-600 hover:text-amber-800 font-medium">
                      {d.monitoring_enabled ? 'Pause' : 'Resume'}
                    </button>
                    <button onClick={() => handleDelete(d.id)} className="text-xs text-red-500 hover:text-red-700 font-medium">Delete</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>

      <button
        onClick={() => setShowForm(!showForm)}
        className="fixed bottom-6 right-6 z-50 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-3 rounded-full shadow-lg flex items-center gap-2 transition"
      >
        {showForm ? (
          <><span className="text-xl leading-none">×</span><span>Close</span></>
        ) : (
          <><span className="text-xl leading-none">+</span><span>Register Device</span></>
        )}
      </button>
    </PageShell>
  )
}