import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

export default function Dashboard() {
  const { user, signOut } = useAuth()
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [showNewGroup, setShowNewGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [baseCurrency, setBaseCurrency] = useState('GBP')
  const [groupImage, setGroupImage] = useState(null)
  const [editingGroup, setEditingGroup] = useState(null)
  const [editGroupName, setEditGroupName] = useState('')
  const [editGroupCurrency, setEditGroupCurrency] = useState('GBP')
  const [editGroupImage, setEditGroupImage] = useState(null)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [activeNav, setActiveNav] = useState('dashboard')
  const [activity, setActivity] = useState([])
  const [groupBalances, setGroupBalances] = useState({})
  const [groupMemberNames, setGroupMemberNames] = useState({})
  const navigate = useNavigate()

  const RATES = { GBP: 1, USD: 0.79, EUR: 0.86, JPY: 0.0053, AUD: 0.52, CAD: 0.59, CHF: 0.90, INR: 0.0095 }

  const currencies = ['GBP', 'USD', 'EUR', 'JPY', 'AUD', 'CAD', 'CHF', 'INR']
  const currencySymbols = { GBP: '£', USD: '$', EUR: '€', JPY: '¥', AUD: 'A$', CAD: 'C$', CHF: '₣', INR: '₹' }

  useEffect(() => { fetchGroups() }, [user])

  const fetchGroups = async () => {
    if (!user) return
    const { data: memberData } = await supabase
      .from('group_members').select('group_id').eq('user_id', user.id)
    if (!memberData || memberData.length === 0) { setLoading(false); return }
    const groupIds = memberData.map(m => m.group_id)

    const [{ data: groupsData }, { data: acts }, { data: allMembers }, { data: allGhosts }, { data: allExpenses }] = await Promise.all([
      supabase.from('groups').select('*').in('id', groupIds).order('created_at', { ascending: false }),
      supabase.from('expenses').select('id, description, amount, currency, created_at, group_id, groups(name)').in('group_id', groupIds).order('created_at', { ascending: false }).limit(50),
      supabase.from('group_members').select('group_id, user_id, profiles(name, email)').in('group_id', groupIds),
      supabase.from('invitations').select('id, group_id, name, email').in('group_id', groupIds).is('accepted_at', null),
      supabase.from('expenses').select('id, group_id, amount, currency, paid_by, paid_by_invitation_id').in('group_id', groupIds),
    ])

    setGroups(groupsData || [])
    setActivity(acts || [])

    // Compute per-group balances
    if (groupsData && allExpenses && allExpenses.length > 0) {
      const expenseIds = allExpenses.map(e => e.id)
      const { data: allParticipants } = await supabase
        .from('expense_participants').select('expense_id, user_id, invitation_id, share_amount').in('expense_id', expenseIds)

      const balances = {}
      const names = {}
      groupsData.forEach(g => {
        balances[g.id] = {}
        names[g.id] = {}
        ;(allMembers || []).filter(m => m.group_id === g.id).forEach(m => {
          balances[g.id][`user:${m.user_id}`] = 0
          names[g.id][`user:${m.user_id}`] = m.profiles?.name || m.profiles?.email || 'Unknown'
        })
        ;(allGhosts || []).filter(inv => inv.group_id === g.id).forEach(inv => {
          balances[g.id][`inv:${inv.id}`] = 0
          names[g.id][`inv:${inv.id}`] = inv.name || inv.email
        })
      })

      allExpenses.forEach(exp => {
        const g = groupsData.find(g => g.id === exp.group_id)
        if (!g || !balances[g.id]) return
        const rate = RATES[exp.currency] / RATES[g.base_currency]
        const payerKey = exp.paid_by_invitation_id ? `inv:${exp.paid_by_invitation_id}` : `user:${exp.paid_by}`
        // Credit payer per-participant-share so balances net to zero
        ;(allParticipants || []).filter(p => p.expense_id === exp.id).forEach(p => {
          const share = p.share_amount * rate
          const key = p.invitation_id ? `inv:${p.invitation_id}` : `user:${p.user_id}`
          balances[g.id][key] = (balances[g.id][key] || 0) - share
          balances[g.id][payerKey] = (balances[g.id][payerKey] || 0) + share
        })
      })

      setGroupBalances(balances)
      setGroupMemberNames(names)
    }

    setLoading(false)
  }

  const uploadGroupImage = async (file) => {
    const ext = file.name.split('.').pop()
    const path = `${user.id}/${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('group-images').upload(path, file)
    if (error) throw error
    const { data } = supabase.storage.from('group-images').getPublicUrl(path)
    return data.publicUrl
  }

  const createGroup = async (e) => {
    e.preventDefault()
    setUploadingImage(true)
    let image_url = null
    try {
      if (groupImage) image_url = await uploadGroupImage(groupImage)
    } catch (err) {
      alert('Image upload failed: ' + err.message)
      setUploadingImage(false)
      return
    }
    setUploadingImage(false)
    const { data, error } = await supabase
      .from('groups')
      .insert([{ name: groupName, base_currency: baseCurrency, created_by: user.id, image_url }])
      .select().single()
    if (error) { alert(error.message); return }
    if (data) {
      await supabase.from('group_members').insert([{ group_id: data.id, user_id: user.id }])
      setGroupName('')
      setGroupImage(null)
      setShowNewGroup(false)
      fetchGroups()
    }
  }

  const openEditGroup = (e, group) => {
    e.stopPropagation()
    setEditingGroup(group)
    setEditGroupName(group.name)
    setEditGroupCurrency(group.base_currency)
    setEditGroupImage(null)
  }

  const updateGroup = async (e) => {
    e.preventDefault()
    setUploadingImage(true)
    let image_url = editingGroup.image_url || null
    try {
      if (editGroupImage) image_url = await uploadGroupImage(editGroupImage)
    } catch (err) {
      alert('Image upload failed: ' + err.message)
      setUploadingImage(false)
      return
    }
    setUploadingImage(false)
    const { error } = await supabase
      .from('groups')
      .update({ name: editGroupName, base_currency: editGroupCurrency, image_url })
      .eq('id', editingGroup.id)
    if (error) { alert(error.message); return }
    setEditingGroup(null)
    setEditGroupImage(null)
    fetchGroups()
  }

  const handleSignOut = async () => {
    await signOut()
    navigate('/')
  }

  const userName = user?.user_metadata?.name || user?.email?.split('@')[0] || 'User'

  return (
    <div style={styles.page}>
      {/* Sidebar */}
      <aside style={styles.sidebar} className="dash-sidebar">
        <div style={styles.sidebarLogo} className="dash-sidebar-logo">
          <div style={styles.logoIcon}>⚡</div>
          <span style={styles.logoText}>SplitEasy</span>
        </div>

        <nav style={styles.nav} className="dash-nav">
          <div className="dash-nav-item" style={{ ...styles.navItem, ...(activeNav === 'dashboard' ? styles.navActive : {}) }}
            onClick={() => setActiveNav('dashboard')}>
            <span className="dash-nav-icon" style={styles.navIcon}>🏠</span> Dashboard
          </div>
          <div className="dash-nav-item" style={{ ...styles.navItem, ...(activeNav === 'activity' ? styles.navActive : {}) }}
            onClick={() => setActiveNav('activity')}>
            <span className="dash-nav-icon" style={styles.navIcon}>📋</span> Activity
          </div>
          <div className="dash-nav-item" style={{ ...styles.navItem, ...(activeNav === 'account' ? styles.navActive : {}) }}
            onClick={() => setActiveNav('account')}>
            <span className="dash-nav-icon" style={styles.navIcon}>⚙️</span> Account
          </div>
        </nav>

        <div style={styles.userSection} className="dash-user-section">
          <div style={styles.userCard}>
            <div style={styles.avatar}>{userName[0].toUpperCase()}</div>
            <div style={styles.userText}>
              <div style={styles.userName}>{userName}</div>
              <div style={styles.userEmail}>{user?.email}</div>
            </div>
          </div>
          <button style={styles.signOutBtn} onClick={handleSignOut}>Sign out</button>
        </div>
      </aside>

      {/* Main Content */}
      <main style={styles.main} className="dash-main">
        {activeNav === 'dashboard' && <>
          <div style={styles.topBar}>
            <h1 style={styles.pageTitle}>Your Groups</h1>
            <button style={styles.newGroupBtn} onClick={() => setShowNewGroup(true)}>+ New Group</button>
          </div>
          {loading ? (
            <div style={styles.empty}>Loading...</div>
          ) : groups.length === 0 ? (
            <div style={styles.emptyState}>
              <div style={styles.emptyIcon}>👥</div>
              <h3 style={styles.emptyTitle}>No groups yet</h3>
              <p style={styles.emptyText}>Create your first group to start splitting expenses</p>
              <button style={styles.newGroupBtn} onClick={() => setShowNewGroup(true)}>+ Create Group</button>
            </div>
          ) : (
            <div style={styles.grid}>
              {groups.map(group => {
                const sym = currencySymbols[group.base_currency] || '£'
                const bals = groupBalances[group.id] || {}
                const mnames = groupMemberNames[group.id] || {}
                const balEntries = Object.entries(bals).filter(([, v]) => Math.abs(v) >= 0.01)
                return (
                  <div key={group.id} style={styles.groupCard} onClick={() => navigate(`/group/${group.id}`)}>
                    <div style={styles.groupCardHeader}>
                      <div style={styles.groupThumb}>
                        {group.image_url
                          ? <img src={group.image_url} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '10px' }} alt="" />
                          : <span style={styles.groupCardInitial}>{group.name[0].toUpperCase()}</span>
                        }
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h3 style={styles.groupName}>{group.name}</h3>
                        <span style={styles.groupCurrency}>{sym} {group.base_currency}</span>
                      </div>
                      <button style={styles.groupCardEditBtn} onClick={e => openEditGroup(e, group)}>✏️</button>
                    </div>
                    {balEntries.length > 0 && (
                      <div style={styles.groupBalances}>
                        {balEntries.map(([key, bal]) => (
                          <div key={key} style={styles.groupBalRow}>
                            <span style={styles.groupBalName}>{mnames[key] || key}</span>
                            <span style={{ ...styles.groupBalAmt, color: bal > 0 ? GREEN : '#e05252' }}>
                              {bal > 0 ? '+' : ''}{sym}{Math.abs(bal).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>}

        {activeNav === 'activity' && <>
          <div style={styles.topBar}>
            <h1 style={styles.pageTitle}>Recent Activity</h1>
          </div>
          {activity.length === 0 ? (
            <div style={styles.emptyState}>
              <div style={styles.emptyIcon}>📋</div>
              <h3 style={styles.emptyTitle}>No activity yet</h3>
              <p style={styles.emptyText}>Expenses you add will appear here</p>
            </div>
          ) : (
            <div style={styles.activityList}>
              {activity.map(exp => {
                const isDeleted = !!exp.deleted_at
                const date = new Date(exp.created_at)
                const label = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
                return (
                  <div key={exp.id} style={{ ...styles.activityRow, background: isDeleted ? '#fef6f6' : '#fff', opacity: isDeleted ? 0.75 : 1 }}
                    onClick={() => navigate(`/group/${exp.group_id}`)}>
                    <div style={{ ...styles.activityIcon, background: isDeleted ? '#f5e0e0' : '#f3ede3' }}>
                      {isDeleted ? '🗑️' : '💳'}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ ...styles.activityDesc, textDecoration: isDeleted ? 'line-through' : 'none', color: isDeleted ? '#aaa' : '#2d2d2d' }}>{exp.description}</div>
                      <div style={styles.activityMeta}>
                        {exp.groups?.name} · {label}
                        {isDeleted && <span style={{ color: '#e05252', fontWeight: 600 }}> · Deleted</span>}
                      </div>
                    </div>
                    <div style={{ ...styles.activityAmt, color: isDeleted ? '#ccc' : '#2d2d2d', textDecoration: isDeleted ? 'line-through' : 'none' }}>
                      {currencySymbols[exp.currency] || exp.currency}{parseFloat(exp.amount).toFixed(2)}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>}

        {activeNav === 'account' && <>
          <div style={styles.topBar}>
            <h1 style={styles.pageTitle}>Account</h1>
          </div>
          <div style={styles.accountCard}>
            <div style={styles.accountAvatar}>{userName[0].toUpperCase()}</div>
            <div style={styles.accountName}>{userName}</div>
            <div style={styles.accountEmail}>{user?.email}</div>
            <button style={{ ...styles.newGroupBtn, marginTop: 24, background: '#e05252' }} onClick={handleSignOut}>
              Sign Out
            </button>
          </div>
        </>}
      </main>

      {/* New Group Modal */}
      {showNewGroup && (
        <div style={styles.overlay}>
          <div style={styles.modal}>
            <h2 style={styles.modalTitle}>Create a Group</h2>
            <form onSubmit={createGroup} style={styles.form}>
              <div style={styles.field}>
                <label style={styles.label}>Group Photo (optional)</label>
                <div style={styles.imageUploadArea} onClick={() => document.getElementById('new-group-img').click()}>
                  {groupImage
                    ? <img src={URL.createObjectURL(groupImage)} style={styles.imagePreview} alt="preview" />
                    : <div style={styles.imageUploadInner}><span style={styles.imageUploadIcon}>📷</span><span style={styles.imageUploadHint}>Click to upload</span></div>
                  }
                </div>
                <input id="new-group-img" type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={e => setGroupImage(e.target.files[0] || null)} />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Group Name</label>
                <input style={styles.input} placeholder="e.g. Barcelona Trip, Flat Share..." value={groupName}
                  onChange={e => setGroupName(e.target.value)} required autoFocus />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Base Currency</label>
                <select style={styles.input} value={baseCurrency} onChange={e => setBaseCurrency(e.target.value)}>
                  {currencies.map(c => <option key={c} value={c}>{currencySymbols[c]} {c}</option>)}
                </select>
              </div>
              <div style={styles.modalButtons}>
                <button type="button" style={styles.cancelBtn} onClick={() => { setShowNewGroup(false); setGroupImage(null) }}>Cancel</button>
                <button type="submit" style={styles.createBtn} disabled={uploadingImage}>
                  {uploadingImage ? 'Uploading...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Group Modal */}
      {editingGroup && (
        <div style={styles.overlay}>
          <div style={styles.modal}>
            <h2 style={styles.modalTitle}>Edit Group</h2>
            <form onSubmit={updateGroup} style={styles.form}>
              <div style={styles.field}>
                <label style={styles.label}>Group Photo</label>
                <div style={styles.imageUploadArea} onClick={() => document.getElementById('edit-group-img').click()}>
                  {editGroupImage
                    ? <img src={URL.createObjectURL(editGroupImage)} style={styles.imagePreview} alt="preview" />
                    : editingGroup.image_url
                      ? <img src={editingGroup.image_url} style={styles.imagePreview} alt="current" />
                      : <div style={styles.imageUploadInner}><span style={styles.imageUploadIcon}>📷</span><span style={styles.imageUploadHint}>Click to upload</span></div>
                  }
                </div>
                <input id="edit-group-img" type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={e => setEditGroupImage(e.target.files[0] || null)} />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Group Name</label>
                <input style={styles.input} value={editGroupName} onChange={e => setEditGroupName(e.target.value)} required autoFocus />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Base Currency</label>
                <select style={styles.input} value={editGroupCurrency} onChange={e => setEditGroupCurrency(e.target.value)}>
                  {currencies.map(c => <option key={c} value={c}>{currencySymbols[c]} {c}</option>)}
                </select>
              </div>
              <div style={styles.modalButtons}>
                <button type="button" style={styles.cancelBtn} onClick={() => { setEditingGroup(null); setEditGroupImage(null) }}>Cancel</button>
                <button type="submit" style={styles.createBtn} disabled={uploadingImage}>
                  {uploadingImage ? 'Uploading...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

const GREEN = '#5bc5a7'

const styles = {
  page: { display: 'flex', minHeight: '100vh', background: '#f3ede3', fontFamily: "'DM Sans', -apple-system, sans-serif" },

  // Sidebar
  sidebar: { width: '250px', background: '#fff', borderRight: '1px solid #e8e0d8', display: 'flex', flexDirection: 'column', padding: '0', flexShrink: 0, position: 'sticky', top: 0, height: '100vh' },
  sidebarLogo: { display: 'flex', alignItems: 'center', gap: '10px', padding: '24px 20px 20px', borderBottom: '1px solid #f0ebe4' },
  logoIcon: { width: '34px', height: '34px', background: GREEN, borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', color: '#fff' },
  logoText: { fontSize: '18px', fontWeight: '700', color: '#2d2d2d', letterSpacing: '-0.3px' },
  nav: { flex: 1, padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: '2px' },
  navItem: { display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '8px', fontSize: '14px', color: '#666', cursor: 'pointer', fontWeight: '500' },
  navActive: { background: '#eef9f5', color: GREEN, fontWeight: '600' },
  navIcon: { fontSize: '16px' },
  userSection: { padding: '16px', borderTop: '1px solid #f0ebe4' },
  userCard: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' },
  avatar: { width: '36px', height: '36px', borderRadius: '50%', background: GREEN, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '14px', color: '#fff', flexShrink: 0 },
  userText: { flex: 1, minWidth: 0 },
  userName: { fontSize: '13px', fontWeight: '600', color: '#2d2d2d' },
  userEmail: { fontSize: '11px', color: '#999', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  signOutBtn: { width: '100%', background: 'none', border: '1px solid #e0d9d0', borderRadius: '8px', padding: '8px', color: '#888', fontSize: '13px', cursor: 'pointer' },

  // Main
  main: { flex: 1, padding: '32px 40px', overflowY: 'auto' },
  topBar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px' },
  pageTitle: { fontSize: '26px', fontWeight: '700', color: '#2d2d2d', letterSpacing: '-0.3px' },
  newGroupBtn: { background: GREEN, border: 'none', borderRadius: '10px', padding: '11px 20px', color: '#fff', fontSize: '14px', fontWeight: '600', cursor: 'pointer' },

  // Group grid
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '16px' },
  groupCard: { background: '#fff', border: '1px solid #e8e0d8', borderRadius: '12px', overflow: 'hidden', cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' },
  groupCardHeader: { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 14px 10px' },
  groupThumb: { width: '44px', height: '44px', borderRadius: '10px', background: 'linear-gradient(135deg, #eef9f5, #d4f0e8)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' },
  groupCardInitial: { fontSize: '22px', fontWeight: '800', color: GREEN },
  groupCardEditBtn: { background: 'none', border: '1px solid #e8e0d8', borderRadius: '6px', padding: '4px 7px', cursor: 'pointer', fontSize: '13px', flexShrink: 0 },
  groupName: { fontSize: '15px', fontWeight: '600', color: '#2d2d2d', margin: '0 0 2px 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  groupCurrency: { fontSize: '12px', color: '#999' },
  groupBalances: { borderTop: '1px solid #f0ebe4', padding: '8px 14px 12px', display: 'flex', flexDirection: 'column', gap: '4px' },
  groupBalRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  groupBalName: { fontSize: '12px', color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '60%' },
  groupBalAmt: { fontSize: '12px', fontWeight: '600', flexShrink: 0 },

  // Activity
  activityList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  activityRow: { background: '#fff', border: '1px solid #e8e0d8', borderRadius: '12px', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' },
  activityIcon: { width: '36px', height: '36px', borderRadius: '10px', background: '#f3ede3', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', flexShrink: 0 },
  activityDesc: { fontSize: '14px', fontWeight: '600', color: '#2d2d2d', marginBottom: '2px' },
  activityMeta: { fontSize: '12px', color: '#aaa' },
  activityAmt: { fontSize: '15px', fontWeight: '700', color: '#2d2d2d', flexShrink: 0 },

  // Account
  accountCard: { background: '#fff', border: '1px solid #e8e0d8', borderRadius: '16px', padding: '40px', display: 'flex', flexDirection: 'column', alignItems: 'center', maxWidth: '360px' },
  accountAvatar: { width: '72px', height: '72px', borderRadius: '50%', background: GREEN, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '28px', fontWeight: '700', color: '#fff', marginBottom: '16px' },
  accountName: { fontSize: '20px', fontWeight: '700', color: '#2d2d2d', marginBottom: '4px' },
  accountEmail: { fontSize: '14px', color: '#aaa' },

  // Empty states
  emptyState: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px 20px', gap: '12px' },
  emptyIcon: { fontSize: '52px', marginBottom: '8px' },
  emptyTitle: { fontSize: '20px', fontWeight: '700', color: '#2d2d2d', margin: 0 },
  emptyText: { color: '#999', fontSize: '14px', margin: '0 0 16px 0' },
  empty: { color: '#999', textAlign: 'center', padding: '60px' },

  // Modals
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  modal: { background: '#fff', borderRadius: '16px', padding: '32px', width: '100%', maxWidth: '420px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.15)' },
  modalTitle: { fontSize: '20px', fontWeight: '700', color: '#2d2d2d', margin: '0 0 24px 0' },
  form: { display: 'flex', flexDirection: 'column', gap: '16px' },
  field: { display: 'flex', flexDirection: 'column', gap: '6px' },
  label: { color: '#555', fontSize: '13px', fontWeight: '500' },
  input: { background: '#f8f5f1', border: '1px solid #e0d9d0', borderRadius: '10px', padding: '12px 14px', color: '#2d2d2d', fontSize: '14px', outline: 'none' },
  imageUploadArea: { border: '2px dashed #d0c9c0', borderRadius: '10px', height: '100px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', overflow: 'hidden', background: '#faf8f5' },
  imageUploadInner: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' },
  imageUploadIcon: { fontSize: '24px' },
  imageUploadHint: { color: '#aaa', fontSize: '12px' },
  imagePreview: { width: '100%', height: '100%', objectFit: 'cover' },
  modalButtons: { display: 'flex', gap: '10px', marginTop: '4px' },
  cancelBtn: { flex: 1, background: '#f0ebe4', border: 'none', borderRadius: '10px', padding: '12px', color: '#666', fontSize: '14px', cursor: 'pointer' },
  createBtn: { flex: 1, background: GREEN, border: 'none', borderRadius: '10px', padding: '12px', color: '#fff', fontSize: '14px', fontWeight: '600', cursor: 'pointer' },
}
