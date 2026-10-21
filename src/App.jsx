import Devices from './pages/Devices'
import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { supabase } from './supabaseClient'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import PatientDetail from './pages/PatientDetail'
import Manage from './pages/Manage'
import Reports from './pages/Reports'
import AlertBanner from './components/AlertBanner'

function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
    })

    return () => subscription.unsubscribe()
  }, [])

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-500">Loading...</p>
      </div>
    )
  }

  return (
    <BrowserRouter>
      {session && <AlertBanner />}
        <Routes>
        <Route path="/" element={session ? <Navigate to="/dashboard" /> : <Login />} />
        <Route path="/dashboard" element={session ? <Dashboard /> : <Navigate to="/" />} />
        <Route path="/patient/:id" element={session ? <PatientDetail /> : <Navigate to="/" />} />
        <Route path="/devices" element={session ? <Devices /> : <Navigate to="/" />} />
        <Route path="/manage" element={session ? <Manage /> : <Navigate to="/" />} />
        <Route path="/reports" element={session ? <Reports /> : <Navigate to="/" />} /> 
      </Routes>
    </BrowserRouter>
  )
}

export default App