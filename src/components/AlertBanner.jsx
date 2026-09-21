import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

export default function AlertBanner() {
  const [alerts, setAlerts] = useState([])

  useEffect(() => {
    // Load existing unacknowledged alerts
    loadAlerts()

    // Subscribe to real-time inserts
    const channel = supabase
      .channel('alerts-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'alerts' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setAlerts((prev) => [payload.new, ...prev])
          } else if (payload.eventType === 'UPDATE') {
            setAlerts((prev) =>
              prev.map((a) => (a.id === payload.new.id ? payload.new : a))
            )
          } else if (payload.eventType === 'DELETE') {
            setAlerts((prev) => prev.filter((a) => a.id !== payload.old.id))
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  async function loadAlerts() {
    const { data } = await supabase
      .from('alerts')
      .select('*')
      .eq('acknowledged', false)
      .order('created_at', { ascending: false })
      .limit(5)
    setAlerts(data || [])
  }

  async function acknowledge(id) {
    await supabase.from('alerts').update({ acknowledged: true }).eq('id', id)
    setAlerts((prev) => prev.filter((a) => a.id !== id))
  }

  if (alerts.length === 0) return null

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
          <div>
            <p className="font-semibold text-sm">
              {a.severity === 'emergency' && '🚨 '}
              {a.severity === 'urgent' && '⚠️ '}
              {a.severity === 'info' && 'ℹ️ '}
              {a.message}
            </p>
            <p className="text-xs opacity-75 mt-0.5">
              {new Date(a.created_at).toLocaleTimeString()}
            </p>
          </div>
          <button
            onClick={() => acknowledge(a.id)}
            className="text-xs font-medium underline hover:no-underline ml-4"
          >
            Acknowledge
          </button>
        </div>
      ))}
    </div>
  )
}