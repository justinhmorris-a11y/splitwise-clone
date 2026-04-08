import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

const GREEN = '#5bc5a7'

export default function AuthPage() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const { signIn, signUp } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setMessage('')
    setLoading(true)
    if (mode === 'login') {
      const { error } = await signIn(email, password)
      if (error) setError(error.message)
      else navigate('/dashboard')
    } else if (mode === 'signup') {
      const { error } = await signUp(email, password, name)
      if (error) setError(error.message)
      else setMessage('Check your email to confirm your account!')
    } else if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`
      })
      if (error) setError(error.message)
      else setMessage('Password reset link sent! Check your email.')
    }
    setLoading(false)
  }

  const switchMode = (m) => { setMode(m); setError(''); setMessage('') }

  return (
    <div style={styles.page}>
      <div style={styles.left}>
        <div style={styles.brand}>
          <div style={styles.logoIcon}>⚡</div>
          <span style={styles.logoText}>SplitEasy</span>
        </div>
        <h1 style={styles.heroHeading}>Split expenses,<br />not friendships.</h1>
        <p style={styles.heroSub}>Track shared costs effortlessly with friends, family, and roommates.</p>
        <div style={styles.heroFeatures}>
          <div style={styles.feature}>✓ Multi-currency support</div>
          <div style={styles.feature}>✓ Instant balance tracking</div>
          <div style={styles.feature}>✓ Invite anyone by email</div>
        </div>
      </div>

      <div style={styles.right}>
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>
            {mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Reset password'}
          </h2>
          <p style={styles.cardSub}>
            {mode === 'login' ? 'Welcome back!' : mode === 'signup' ? 'Start splitting in seconds.' : "We'll send you a reset link."}
          </p>

          <form onSubmit={handleSubmit} style={styles.form}>
            {mode === 'signup' && (
              <div style={styles.field}>
                <label style={styles.label}>Full Name</label>
                <input style={styles.input} type="text" placeholder="Jane Smith" value={name}
                  onChange={e => setName(e.target.value)} required />
              </div>
            )}
            <div style={styles.field}>
              <label style={styles.label}>Email</label>
              <input style={styles.input} type="email" placeholder="you@example.com" value={email}
                onChange={e => setEmail(e.target.value)} required />
            </div>
            {mode !== 'forgot' && (
              <div style={styles.field}>
                <div style={styles.labelRow}>
                  <label style={styles.label}>Password</label>
                  {mode === 'login' && (
                    <span style={styles.forgotLink} onClick={() => switchMode('forgot')}>Forgot?</span>
                  )}
                </div>
                <input style={styles.input} type="password" placeholder="••••••••" value={password}
                  onChange={e => setPassword(e.target.value)} required />
              </div>
            )}
            {error && <div style={styles.error}>{error}</div>}
            {message && <div style={styles.success}>{message}</div>}
            <button style={styles.button} type="submit" disabled={loading}>
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Link'}
            </button>
          </form>

          {mode === 'forgot' ? (
            <p style={styles.toggle}>
              <span style={styles.link} onClick={() => switchMode('login')}>Back to sign in</span>
            </p>
          ) : (
            <p style={styles.toggle}>
              {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
              <span style={styles.link} onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}>
                {mode === 'login' ? 'Sign up free' : 'Sign in'}
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

const styles = {
  page: { display: 'flex', minHeight: '100vh', fontFamily: "'DM Sans', -apple-system, sans-serif" },

  // Left panel
  left: { flex: 1, background: 'linear-gradient(135deg, #3d9e82 0%, #2d7a63 100%)', padding: '60px', display: 'flex', flexDirection: 'column', justifyContent: 'center', color: '#fff' },
  brand: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '60px' },
  logoIcon: { width: '36px', height: '36px', background: 'rgba(255,255,255,0.2)', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px' },
  logoText: { fontSize: '20px', fontWeight: '700', letterSpacing: '-0.3px' },
  heroHeading: { fontSize: '42px', fontWeight: '800', lineHeight: 1.15, margin: '0 0 16px', letterSpacing: '-1px' },
  heroSub: { fontSize: '16px', color: 'rgba(255,255,255,0.75)', margin: '0 0 40px', lineHeight: 1.6, maxWidth: '360px' },
  heroFeatures: { display: 'flex', flexDirection: 'column', gap: '10px' },
  feature: { fontSize: '15px', color: 'rgba(255,255,255,0.85)', fontWeight: '500' },

  // Right panel
  right: { width: '460px', background: '#f3ede3', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px' },
  card: { background: '#fff', borderRadius: '16px', padding: '36px', width: '100%', boxShadow: '0 4px 24px rgba(0,0,0,0.08)' },
  cardTitle: { fontSize: '24px', fontWeight: '700', color: '#2d2d2d', margin: '0 0 6px', letterSpacing: '-0.3px' },
  cardSub: { fontSize: '14px', color: '#aaa', margin: '0 0 28px' },

  form: { display: 'flex', flexDirection: 'column', gap: '16px' },
  field: { display: 'flex', flexDirection: 'column', gap: '6px' },
  labelRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  label: { color: '#555', fontSize: '13px', fontWeight: '500' },
  forgotLink: { color: GREEN, fontSize: '13px', cursor: 'pointer', fontWeight: '500' },
  input: { background: '#f8f5f1', border: '1px solid #e0d9d0', borderRadius: '10px', padding: '12px 14px', color: '#2d2d2d', fontSize: '14px', outline: 'none' },
  button: { background: GREEN, border: 'none', borderRadius: '10px', padding: '14px', color: '#fff', fontSize: '15px', fontWeight: '700', cursor: 'pointer', marginTop: '4px' },
  error: { background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 12px', color: '#dc2626', fontSize: '13px' },
  success: { background: '#eef9f5', border: '1px solid #6ee7b7', borderRadius: '8px', padding: '10px 12px', color: '#065f46', fontSize: '13px' },
  toggle: { color: '#aaa', fontSize: '13px', textAlign: 'center', marginTop: '20px' },
  link: { color: GREEN, cursor: 'pointer', fontWeight: '600' },
}
