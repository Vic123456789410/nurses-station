import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

export function useCurrentUser() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [organizationId, setOrganizationId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState('')

  useEffect(() => {
    let mounted = true

    async function fetchProfile(userId) {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*, organizations(name, type), wards(name)')
        .eq('id', userId)
        .maybeSingle()

      if (error) throw error
      return data
    }

    async function load() {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser()
        if (userError) throw userError
        if (!mounted) return
        setUser(user)

        if (user) {
          let profileData = await fetchProfile(user.id)
          if (!profileData?.organization_id) {
            const { error: provisionError } = await supabase.rpc('ensure_current_user_profile')
            if (provisionError) throw provisionError
            profileData = await fetchProfile(user.id)
          }

          if (!profileData?.organization_id) {
            throw new Error('No organization is assigned to this account.')
          }

          if (!mounted) return
          setProfileError('')
          setProfile(profileData)
          setOrganizationId(profileData.organization_id)
        }
      } catch (error) {
        if (mounted) setProfileError(error.message)
      } finally {
        if (mounted) setLoading(false)
      }
    }

    load()
    return () => { mounted = false }
  }, [])

  return { user, profile, organizationId, loading, profileError }
}