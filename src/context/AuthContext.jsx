import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext({})

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Get current session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      setLoading(false)
    })

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      if (session?.user) autoJoinInvitedGroups(session.user)
    })

    return () => subscription.unsubscribe()
  }, [])

  const autoJoinInvitedGroups = async (user) => {
    const { data: invitations } = await supabase
      .from('invitations')
      .select('id, group_id')
      .eq('email', user.email)
      .is('accepted_at', null)

    if (!invitations || invitations.length === 0) return

    for (const inv of invitations) {
      // Migrate any ghost expense_participants to the real user account
      await supabase.rpc('migrate_ghost_participants', {
        p_invitation_id: inv.id,
        p_user_id: user.id,
      })
      await supabase
        .from('group_members')
        .insert([{ group_id: inv.group_id, user_id: user.id }])
      // Mark accepted (preserve row — it's the ghost identity anchor)
      await supabase
        .from('invitations')
        .update({ accepted_at: new Date().toISOString() })
        .eq('id', inv.id)
    }
  }

  const signUp = async (email, password, name) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } }
    })
    return { data, error }
  }

  const signIn = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    return { data, error }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  return (
    <AuthContext.Provider value={{ user, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
