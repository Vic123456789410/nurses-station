import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

export function useCurrentUser() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [organizationId, setOrganizationId] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true

    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!mounted) return
      setUser(user)

      if (user) {
        const { data: profileData } = await supabase
          .from('user_profiles')
          .select('*, organizations(name, type), wards(name)')
          .eq('id', user.id)
          .maybeSingle()

        if (!mounted) return
        setProfile(profileData)
        setOrganizationId(profileData?.organization_id || null)
      }

      setLoading(false)
    }

    load()
    return () => { mounted = false }
  }, [])

  return { user, profile, organizationId, loading }
}