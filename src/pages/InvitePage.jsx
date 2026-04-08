import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

const GREEN = '#5bc5a7'

export default function InvitePage() {
  const { token } = useParams()
  const { user, signIn, signUp, loading: authLoading } = useAuth()
  const navigate = useNavigate()

  const [invite, setInvite] = useState(undefined)
  const [group, setGroup] = useState(null)
  const [inviter, setInviter] = useState(null)
  const [mode, setMode] = useState('signup')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [joining, setJoining] = useState(false)
  const [joined, setJoined] = useState(false)

  useEffect(() => { fetchInvite() }, [token])

  useEffect(() => {
    if (user && invite && !invite.accepted_at && !joined) handleJoin()
  }, [user, invite])

  const fetchInvite = async () => {
    const { data: inv } = await supabase.from('invitations').select('*').eq('id', token).single()
    if (!inv) { setInvite(null); return }
    setInvite(inv)
    const { data: grp } = await supabase.from('groups').select('*').eq('id', inv.group_id).single()
    setGroup(grp)
    const { data: prof } = await supabase.from('profiles').select('name, email').eq('id', inv.invited_by).single()
    setInviter(prof)
  }

  const handleJoin = async () => {
    if (joining) return
    setJoining(true)
    setError('')
    const { data: profile } = await supabase.from('profiles').select('email').eq('id', user.id).single()
    if (profile?.email !== invite.email) {
      setError(`This invite was sent to ${invite.email}. You are signed in as ${profile?.email}.`)
      setJoining(false)
      return
    }
    await supabase.rpc('migrate_ghost_participants', { p_invitation_id: invite.id, p_user_id: user.id })
    const { error: joinError } = await supabase.from('group_members').insert([{ group_id: invite.group_id, user_id: user.id }])
    if (joinError && !joinError.message.includes('duplicate')) {
      setError(joinError.message)
      setJoining(false)
      return
    }
    await supabase.from('invitations').update({ accepted_at: new Date().toISOString() }).eq('id', invite.id)
    setJoined(true)
    setTimeout(() => navigate(`/group/${invite.group_id}`), 1500)
  }

  const handleAuth = async (e) => {
    e.preventDefault()
    setError('')
    setJoining(true)
    let authError
    if (mode === 'signup') {
      const result = await signUp(invite.email, password, name)
      authError = result?.error
    } else {
      const result = await signIn(invite.email, password)
      authError = result?.error
    }
    if (authError) { setError(authError.message); setJoining(false) }
  }

  if (authLoading || invite === undefined) return <div style={styles.center}>Loading invite...</div>
  if (invite === null) return <div style={styles.center}>Invite not found or has expired.</div>
  if (invite.accepted_at) return <div style={styles.center}>This invite has already been accepted.</div>

  if (joined) {
    return (
      <div style={styles.center}>
        <div style={{ fontSize: 52, marginBottom: 12 }}>🎉</div>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: '#2d2d2d', margin: '0 0 8px' }}>You're in!</h2>
        <p style={{ color: '#aaa', fontSize: 14 }}>Redirecting to {group?.name}...</p>
      </div>
    )
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.brand}>
          <div style={styles.logoIcon}>⚡</div>
          <span style={styles.logoText}>SplitEasy</span>
        </div>

        <div style={styles.groupBadge}>
          {group?.image_url
            ? <img src={group.image_url} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} alt="" />
            : <span style={{ fontSize: 28, fontWeight: 800, color: GREEN }}>{group?.name?.[0]?.toUpperCase()}</span>
          }
        </div>

        <h2 style={styles.heading}>Join <strong>{group?.name}</strong></h2>
        <p style={styles.sub}>{inviter?.name || inviter?.email} invited you to split expenses together.</p>

        {user ? (
          <div style={{ width: '100%' }}>
            <p style={styles.loggedInNote}>Signed in as <strong>{user.email}</strong></p>
            {error && <div style={styles.errorBox}>{error}</div>}
            <button style={styles.primaryBtn} onClick={handleJoin} disabled={joining}>
              {joining ? 'Joining...' : `Join ${group?.name}`}
            </button>
          </div>
        ) : (
          <form onSubmit={handleAuth} style={styles.form}>
            <div style={styles.emailDisplay}>
              <span style={styles.emailLabel}>Invited email</span>
              <span style={styles.emailValue}>{invite.email}</span>
            </div>

            {mode === 'signup' && (
              <div style={styles.field}>
                <label style={styles.label}>Your name</label>
                <input style={styles.input} placeholder="Full name" value={name}
                  onChange={e => setName(e.target.value)} required autoFocus />
              </div>
            )}

            <div style={styles.field}>
              <label style={styles.label}>Password</label>
              <input style={styles.input} type="password"
                placeholder={mode === 'signup' ? 'Choose a password' : 'Your password'}
                value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />
            </div>

            {error && <div style={styles.errorBox}>{error}</div>}

            <button type="submit" style={styles.primaryBtn} disabled={joining}>
              {joining
                ? (mode === 'signup' ? 'Creating account...' : 'Signing in...')
                : (mode === 'signup' ? 'Create account & join' : 'Sign in & join')}
            </button>

            <button type="button" style={styles.toggleBtn}
              onClick={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setError('') }}>
              {mode === 'signup' ? 'Already have an account? Sign in' : 'No account yet? Sign up'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

const styles = {
  page: { minHeight: '100vh', background: '#f3ede3', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Sans', sans-serif", padding: '20px' },
  center: { minHeight: '100vh', background: '#f3ede3', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Sans', sans-serif", color: '#aaa', gap: 12 },
  card: { background: '#fff', border: '1px solid #e8e0d8', borderRadius: '20px', padding: '40px', width: '100%', maxWidth: '400px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' },
  brand: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' },
  logoIcon: { width: '30px', height: '30px', background: GREEN, borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '15px' },
  logoText: { fontSize: '16px', fontWeight: '700', color: '#2d2d2d' },
  groupBadge: { width: '64px', height: '64px', borderRadius: '50%', background: '#eef9f5', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  heading: { fontSize: '20px', fontWeight: '700', margin: 0, textAlign: 'center', color: '#2d2d2d' },
  sub: { color: '#aaa', fontSize: '13px', textAlign: 'center', margin: 0 },
  loggedInNote: { color: '#888', fontSize: '13px', textAlign: 'center', marginBottom: '12px' },
  form: { display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' },
  emailDisplay: { background: '#f8f5f1', border: '1px solid #e0d9d0', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '2px' },
  emailLabel: { fontSize: '10px', color: '#aaa', textTransform: 'uppercase', letterSpacing: '0.5px' },
  emailValue: { fontSize: '14px', color: GREEN, fontWeight: '600' },
  field: { display: 'flex', flexDirection: 'column', gap: '5px' },
  label: { color: '#555', fontSize: '12px', fontWeight: '500' },
  input: { background: '#f8f5f1', border: '1px solid #e0d9d0', borderRadius: '10px', padding: '11px 12px', color: '#2d2d2d', fontSize: '14px', outline: 'none', width: '100%', boxSizing: 'border-box' },
  primaryBtn: { background: GREEN, border: 'none', borderRadius: '10px', padding: '13px', color: '#fff', fontSize: '14px', fontWeight: '700', cursor: 'pointer', width: '100%' },
  toggleBtn: { background: 'none', border: 'none', color: '#aaa', fontSize: '12px', cursor: 'pointer', textAlign: 'center', padding: '4px' },
  errorBox: { background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 12px', color: '#dc2626', fontSize: '13px', width: '100%', boxSizing: 'border-box' },
}
