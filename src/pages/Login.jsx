import { useState, useEffect } from 'react'
import { supabase } from '../supabaseClient'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [accountType, setAccountType] = useState('hospital') // 'hospital' | 'personal'
  const [organizations, setOrganizations] = useState([])
  const [wards, setWards] = useState([])
  const [selectedOrg, setSelectedOrg] = useState('')
  const [selectedWard, setSelectedWard] = useState('')
  const [isSignUp, setIsSignUp] = useState(false)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  // Load organizations when entering signup
  useEffect(() => {
    if (!isSignUp) return
    async function loadOrgs() {
      const { data } = await supabase
        .from('organizations')
        .select('*')
        .order('name')
      setOrganizations(data || [])
    }
    loadOrgs()
  }, [isSignUp])

  // Load wards when an org is selected
  useEffect(() => {
    if (!selectedOrg) {
      setWards([])
      return
    }
    async function loadWards() {
      const { data } = await supabase
        .from('wards')
        .select('*')
        .eq('organization_id', selectedOrg)
        .order('name')
      setWards(data || [])
    }
    loadWards()
  }, [selectedOrg])

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setMessage('')

    if (isSignUp) {
      // Basic validation
      if (!fullName.trim()) {
        setMessage('❌ Please enter your full name.')
        setLoading(false)
        return
      }

      // Create the auth user
      const { data, error } = await supabase.auth.signUp({ email, password })

      if (error) {
        setMessage('❌ ' + error.message)
        setLoading(false)
        return
      }

      // Create their profile
      const userId = data?.user?.id
      if (userId) {
        let orgId = null
        let wardId = null

        if (accountType === 'personal') {
          // Find or create the "Personal Use" organization
          const personalOrg = organizations.find((o) => o.type === 'personal')
          orgId = personalOrg?.id || null
        } else {
          orgId = selectedOrg ? parseInt(selectedOrg) : null
          wardId = selectedWard ? parseInt(selectedWard) : null
        }

        const { error: profileError } = await supabase.from('user_profiles').insert([{
          id: userId,
          full_name: fullName.trim(),
          organization_id: orgId,
          ward_id: wardId,
          role: accountType === 'personal' ? 'personal' : 'nurse'
        }])

        if (profileError) {
          console.warn('Profile creation warning:', profileError.message)
          setMessage('⚠️ Account created, but profile setup failed. You can still use the app.')
          setLoading(false)
          return
        }
      }

      setMessage('✅ Account created! Welcome.')
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMessage('❌ ' + error.message)
      else setMessage('✅ Logged in!')
    }

    setLoading(false)
  }

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-lg w-full max-w-md">
        <h1 className="text-3xl font-bold text-slate-800 text-center">
          Immobility Monitoring
        </h1>
        <p className="text-slate-500 text-center mt-2">
          {isSignUp ? 'Create a new account' : 'Sign in to continue'}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {/* Signup-only fields */}
          {isSignUp && (
            <>
              <div>
                <label className="block text-slate-700 font-medium mb-1">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className="w-full border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Jane Doe"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-medium mb-1">Account Type</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAccountType('hospital')}
                    className={`flex-1 py-2 rounded text-sm font-medium transition ${
                      accountType === 'hospital'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    🏥 Health Facility
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccountType('personal')}
                    className={`flex-1 py-2 rounded text-sm font-medium transition ${
                      accountType === 'personal'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    🏠 Personal Use
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {accountType === 'personal'
                    ? 'For home caregivers monitoring a family member.'
                    : 'For nurses working in a hospital or clinic.'}
                </p>
              </div>

              {accountType === 'hospital' && (
                <>
                  <div>
                    <label className="block text-slate-700 font-medium mb-1">Health Facility</label>
                    <select
                      value={selectedOrg}
                      onChange={(e) => { setSelectedOrg(e.target.value); setSelectedWard('') }}
                      required
                      className="w-full border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">— Select facility —</option>
                      {organizations
                        .filter((o) => o.type !== 'personal')
                        .map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                    </select>
                  </div>

                  {selectedOrg && (
                    <div>
                      <label className="block text-slate-700 font-medium mb-1">Ward / Department</label>
                      <select
                        value={selectedWard}
                        onChange={(e) => setSelectedWard(e.target.value)}
                        className="w-full border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="">— Select ward (optional) —</option>
                        {wards.map((w) => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          <div>
            <label className="block text-slate-700 font-medium mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="nurse@hospital.com"
            />
          </div>

          <div>
            <label className="block text-slate-700 font-medium mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              className="w-full border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="At least 6 characters"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 rounded transition disabled:opacity-50"
          >
            {loading ? 'Please wait...' : isSignUp ? 'Sign Up' : 'Sign In'}
          </button>
        </form>

        {message && <p className="mt-4 text-center text-sm">{message}</p>}

        <button
          onClick={() => { setIsSignUp(!isSignUp); setMessage('') }}
          className="mt-4 w-full text-blue-600 hover:underline text-sm"
        >
          {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
        </button>
      </div>
    </div>
  )
}