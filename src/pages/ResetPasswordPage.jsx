import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [ready, setReady] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    // Supabase fires an event when the reset token in the URL is validated
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setReady(true)
    })
    return () => subscription.unsubscribe()
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (password !== confirm) { setError("Passwords don't match"); return }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return }
    setError('')
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) { setError(error.message); setLoading(false); return }
    setMessage('Password updated! Redirecting...')
    setTimeout(() => navigate('/dashboard'), 2000)
  }

  if (!ready) return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.logo}>
          <div style={styles.logoIcon}>⚡</div>
          <span style={styles.logoText}>SplitEasy</span>
        </div>
        <p style={styles.subtitle}>Validating your reset link...</p>
      </div>
      <div style={styles.blob1} /><div style={styles.blob2} />
    </div>
  )

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.logo}>
          <div style={styles.logoIcon}>⚡</div>
          <span style={styles.logoText}>SplitEasy</span>
        </div>
        <h1 style={styles.title}>Set new password</h1>
        <p style={styles.subtitle}>Choose a strong password for your account</p>
        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={styles.field}>
            <label style={styles.label}>New Password</label>
            <input style={styles.input} type="password" placeholder="••••••••" value={password}
              onChange={e => setPassword(e.target.value)} required autoFocus />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Confirm Password</label>
            <input style={styles.input} type="password" placeholder="••••••••" value={confirm}
              onChange={e => setConfirm(e.target.value)} required />
          </div>
          {error && <div style={styles.error}>⚠️ {error}</div>}
          {message && <div style={styles.success}>✅ {message}</div>}
          <button style={styles.button} type="submit" disabled={loading}>
            {loading ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>
      <div style={styles.blob1} /><div style={styles.blob2} />
    </div>
  )
}

const styles = {
  page: { minHeight: '100vh', background: '#0f0f13', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Sans', sans-serif", position: 'relative', overflow: 'hidden' },
  card: { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '24px', padding: '48px', width: '100%', maxWidth: '420px', position: 'relative', zIndex: 10, backdropFilter: 'blur(20px)' },
  logo: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '32px' },
  logoIcon: { width: '40px', height: '40px', background: 'linear-gradient(135deg, #6ee7b7, #3b82f6)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' },
  logoText: { color: '#fff', fontSize: '22px', fontWeight: '700', letterSpacing: '-0.5px' },
  title: { color: '#fff', fontSize: '28px', fontWeight: '700', margin: '0 0 8px 0', letterSpacing: '-0.5px' },
  subtitle: { color: 'rgba(255,255,255,0.45)', fontSize: '15px', margin: '0 0 32px 0' },
  form: { display: 'flex', flexDirection: 'column', gap: '16px' },
  field: { display: 'flex', flexDirection: 'column', gap: '6px' },
  label: { color: 'rgba(255,255,255,0.6)', fontSize: '13px', fontWeight: '500' },
  input: { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '14px 16px', color: '#fff', fontSize: '15px', outline: 'none' },
  button: { background: 'linear-gradient(135deg, #6ee7b7, #3b82f6)', border: 'none', borderRadius: '12px', padding: '15px', color: '#0f0f13', fontSize: '15px', fontWeight: '700', cursor: 'pointer', marginTop: '8px' },
  error: { background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '10px', padding: '12px', color: '#fca5a5', fontSize: '14px' },
  success: { background: 'rgba(110,231,183,0.1)', border: '1px solid rgba(110,231,183,0.3)', borderRadius: '10px', padding: '12px', color: '#6ee7b7', fontSize: '14px' },
  blob1: { position: 'absolute', top: '-200px', right: '-200px', width: '500px', height: '500px', background: 'radial-gradient(circle, rgba(59,130,246,0.15), transparent 70%)', borderRadius: '50%' },
  blob2: { position: 'absolute', bottom: '-200px', left: '-200px', width: '500px', height: '500px', background: 'radial-gradient(circle, rgba(110,231,183,0.1), transparent 70%)', borderRadius: '50%' },
}
