import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useCurrentUser } from '../hooks/useCurrentUser'

export default function AlertBanner() {
  const { organizationId, loading: userLoading } = useCurrentUser()
  const [alerts, setAlerts] = useState([])
  const audioRef = useRef(null)

  // Unlock audio on first user interaction
  useEffect(() => {
    const unlock = () => {
      if (!audioRef.current) {
        audioRef.current = new Audio('/alert.wav')
        audioRef.current.volume = 0.6
        audioRef.current.load()
      }
      document.removeEventListener('click', unlock)
      document.removeEventListener('keydown', unlock)
    }
    document.addEventListener('click', unlock)
    document.addEventListener('keydown', unlock)
    return () => {
      document.removeEventListener('click', unlock)
      document.removeEventListener('keydown', unlock)
    }
  }, [])

  // Load and subscribe to alerts for THIS organization only
  useEffect(() => {
    if (!organizationId) return

    loadAlerts()

    const channel = supabase
      .channel('alerts-realtime')
      .on(
        'postgres_changes',
        { 
          event: '*', 
          schema: 'public', 
          table: 'alerts',
          filter: `organization_id=eq.${organizationId}` // <--- ONLY THIS ORG
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setAlerts((prev) => [payload.new, ...prev])
            if (audioRef.current) {
              audioRef.current.currentTime = 0
              audioRef.current.play().catch(() => {})
            }
          } else if (payload.eventType === 'UPDATE') {
            if (payload.new.acknowledged) {
              setAlerts((prev) => prev.filter((a) => a.id !== payload.new.id))
            } else {
              setAlerts((prev) =>
                prev.map((a) => (a.id === payload.new.id ? payload.new : a))
              )
            }
          } else if (payload.eventType === 'DELETE') {
            setAlerts((prev) => prev.filter((a) => a.id !== payload.old.id))
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  async function loadAlerts() {
    if (!organizationId) return
    const { data } = await supabase
      .from('alerts')
      .select('*')
      .eq('organization_id', organizationId) // <--- ONLY THIS ORG
      .eq('acknowledged', false)
      .order('created_at', { ascending: false })
      .limit(5)
    setAlerts(data || [])
  }

  async function acknowledge(id) {
    await supabase
      .from('alerts')
      .update({
        acknowledged: true,
        acknowledged_at: new Date().toISOString(),
        acknowledged_location: 'station'
      })
      .eq('id', id)

    setAlerts((prev) => prev.filter((a) => a.id !== id))
  }

  function timeSince(dateString) {
    const seconds = Math.floor((Date.now() - new Date(dateString)) / 1000)
    if (seconds < 60) return `${seconds}s ago`
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    return `${hours}h ago`
  }

  // Don't render while loading or if no alerts
  if (userLoading || alerts.length === 0) return null

  const severityStyles = {
    info: 'bg-blue-100 border-blue-400 text-blue-800',
    urgent: 'bg-yellow-100 border-yellow-400 text-yellow-800',
    emergency: 'bg-red-100 border-red-500 text-red-800 animate-pulse'
  }

  return (
    <div className="fixed top-0 left-0 right-0 z-50 p-2 space-y-2">
      {alerts.map((a) => (
        <div
          key={a.id}
          className={`border-l-4 rounded shadow-lg p-3 flex justify-between items-center ${severityStyles[a.severity] || severityStyles.info}`}
        >
          <div className="flex-1">
            <p className="font-semibold text-sm">
              {a.severity === 'emergency' && '🚨 '}
              {a.severity === 'urgent' && '⚠️ '}
              {a.severity === 'info' && 'ℹ️ '}
              {a.message}
            </p>
            <p className="text-xs opacity-75 mt-0.5">
              {new Date(a.created_at).toLocaleTimeString()} · {timeSince(a.created_at)}
            </p>
          </div>
          <button
            onClick={() => acknowledge(a.id)}
            className="text-xs font-medium underline hover:no-underline ml-4 whitespace-nowrap"
          >
            Acknowledge
          </button>
        </div>
      ))}
    </div>
  )
}