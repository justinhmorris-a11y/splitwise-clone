import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

const CURRENCIES = ['GBP', 'USD', 'EUR', 'JPY', 'AUD', 'CAD', 'CHF', 'INR']
const SYMBOLS = { GBP: '£', USD: '$', EUR: '€', JPY: '¥', AUD: 'A$', CAD: 'C$', CHF: '₣', INR: '₹' }
const RATES_TO_GBP = { GBP: 1, USD: 0.79, EUR: 0.86, JPY: 0.0053, AUD: 0.52, CAD: 0.59, CHF: 0.90, INR: 0.0095 }

const GREEN = '#5bc5a7'
const ORANGE = '#e56b40'
const RED = '#e05252'

export default function GroupPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()

  const [group, setGroup] = useState(null)
  const [members, setMembers] = useState([])
  const [ghostMembers, setGhostMembers] = useState([])
  const [expenses, setExpenses] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAddExpense, setShowAddExpense] = useState(false)
  const [showAddMember, setShowAddMember] = useState(false)
  const [activeTab, setActiveTab] = useState('expenses')

  const [expDesc, setExpDesc] = useState('')
  const [expAmount, setExpAmount] = useState('')
  const [expCurrency, setExpCurrency] = useState('GBP')
  const [expPaidBy, setExpPaidBy] = useState('')
  const [expParticipants, setExpParticipants] = useState([])
  const [memberEmail, setMemberEmail] = useState('')
  const [memberName, setMemberName] = useState('')
  const [memberError, setMemberError] = useState('')

  const [editingExpense, setEditingExpense] = useState(null)
  const [editDesc, setEditDesc] = useState('')
  const [editAmount, setEditAmount] = useState('')
  const [editCurrency, setEditCurrency] = useState('GBP')
  const [editPaidBy, setEditPaidBy] = useState('')
  const [editParticipants, setEditParticipants] = useState([])

  const [showSettle, setShowSettle] = useState(false)
  const [settleFrom, setSettleFrom] = useState('')
  const [settleTo, setSettleTo] = useState('')
  const [settleAmount, setSettleAmount] = useState('')
  const [settleCurrency, setSettleCurrency] = useState('GBP')

  const allMembers = [
    ...members.map(m => ({
      type: 'user', key: `user:${m.user_id}`, id: m.user_id,
      name: m.profiles?.name || m.profiles?.email || 'Unknown', email: m.profiles?.email,
      avatar_url: m.profiles?.avatar_url || null,
    })),
    ...ghostMembers.map(inv => ({
      type: 'ghost', key: `inv:${inv.id}`, id: inv.id,
      name: inv.name || inv.email, email: inv.email,
      avatar_url: inv.avatar_url || null,
    })),
  ]

  const uploadMemberPhoto = async (member, file) => {
    const ext = file.name.split('.').pop()
    const path = `avatars/${member.key.replace(':', '-')}/${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('group-images').upload(path, file)
    if (error) { alert('Photo upload failed: ' + error.message); return }
    const { data } = supabase.storage.from('group-images').getPublicUrl(path)
    if (member.type === 'ghost') {
      await supabase.from('invitations').update({ avatar_url: data.publicUrl }).eq('id', member.id)
    } else {
      await supabase.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', member.id)
    }
    fetchAll()
  }

  useEffect(() => { fetchAll() }, [id])

  const fetchAll = async () => {
    const [{ data: grp }, { data: mem, error: memErr }, invResult] = await Promise.all([
      supabase.from('groups').select('*').eq('id', id).single(),
      supabase.from('group_members').select('user_id, profiles(id, name, email, avatar_url)').eq('group_id', id),
      supabase.from('invitations').select('id, email, name, avatar_url').eq('group_id', id).is('accepted_at', null),
    ])

    setGroup(grp)
    if (grp) setExpCurrency(grp.base_currency)
    if (memErr) console.error('members error:', memErr)
    setMembers(mem || [])

    let inv = invResult.data
    if (invResult.error) {
      console.error('invitations error:', invResult.error)
      const fb = await supabase.from('invitations').select('id, email, name, avatar_url').eq('group_id', id)
      inv = fb.data
    }
    setGhostMembers(inv || [])

    // Default paid-by and participants — ALL members including ghosts
    if ((mem || []).find(m => m.user_id === user.id)) setExpPaidBy(`user:${user.id}`)
    setExpParticipants([
      ...(mem || []).map(m => `user:${m.user_id}`),
      ...(inv || []).map(i => `inv:${i.id}`),
    ])

    // Fetch expenses and participants separately to avoid PostgREST schema cache issues with invitation_id
    let { data: exp, error: expError } = await supabase
      .from('expenses')
      .select('*, profiles(name)')
      .eq('group_id', id).order('created_at', { ascending: false })
    if (expError) console.error('Expenses fetch error:', expError)
    exp = exp || []

    // Direct table fetch of participants — always returns invitation_id correctly
    const expIds = exp.map(e => e.id)
    let partRows = []
    if (expIds.length > 0) {
      const { data: parts } = await supabase
        .from('expense_participants')
        .select('expense_id, user_id, invitation_id, share_amount')
        .in('expense_id', expIds)
      partRows = parts || []
    }
    const partsMap = {}
    partRows.forEach(p => {
      if (!partsMap[p.expense_id]) partsMap[p.expense_id] = []
      partsMap[p.expense_id].push(p)
    })
    const merged = exp.map(e => ({ ...e, expense_participants: partsMap[e.id] || [] }))
    setExpenses(merged.filter(e => !e.deleted_at))
    setLoading(false)
  }

  const toggleParticipant = (key) => {
    setExpParticipants(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])
  }

  const deleteExpense = async (expenseId) => {
    if (!window.confirm('Delete this expense?')) return
    const { error } = await supabase.from('expenses')
      .update({ deleted_at: new Date().toISOString() }).eq('id', expenseId)
    if (error) {
      // deleted_at column not yet created — fall back to hard delete
      await supabase.from('expense_participants').delete().eq('expense_id', expenseId)
      await supabase.from('expenses').delete().eq('id', expenseId)
    }
    fetchAll()
  }

  const openEditExpense = (exp) => {
    setEditingExpense(exp)
    setEditDesc(exp.description)
    setEditAmount(String(exp.amount))
    setEditCurrency(exp.currency)
    setEditPaidBy(exp.paid_by_invitation_id ? `inv:${exp.paid_by_invitation_id}` : `user:${exp.paid_by}`)
    setEditParticipants(exp.expense_participants.map(p =>
      p.invitation_id ? `inv:${p.invitation_id}` : `user:${p.user_id}`
    ))
  }

  const updateExpense = async (e) => {
    e.preventDefault()
    if (editParticipants.length === 0) return alert('Select at least one participant')
    const amount = parseFloat(editAmount)
    const shareAmount = amount / editParticipants.length
    const isGhostPayer = editPaidBy.startsWith('inv:')
    const updateData = { description: editDesc, amount, currency: editCurrency }
    if (isGhostPayer) { updateData.paid_by_invitation_id = editPaidBy.replace('inv:', ''); updateData.paid_by = null }
    else { updateData.paid_by = editPaidBy.replace('user:', ''); updateData.paid_by_invitation_id = null }
    const { error } = await supabase.from('expenses').update(updateData).eq('id', editingExpense.id)
    if (error) return alert(error.message)
    await supabase.from('expense_participants').delete().eq('expense_id', editingExpense.id)
    await supabase.from('expense_participants').insert(
      editParticipants.map(key => {
        const isGhost = key.startsWith('inv:')
        const row = { expense_id: editingExpense.id, share_amount: shareAmount }
        if (isGhost) row.invitation_id = key.replace('inv:', '')
        else row.user_id = key.replace('user:', '')
        return row
      })
    )
    setEditingExpense(null)
    fetchAll()
  }

  const addExpense = async (e) => {
    e.preventDefault()
    if (expParticipants.length === 0) return alert('Select at least one participant')
    const amount = parseFloat(expAmount)
    const shareAmount = amount / expParticipants.length
    const isGhostPayer = expPaidBy.startsWith('inv:')
    const expenseRow = { group_id: id, description: expDesc, amount, currency: expCurrency }
    if (isGhostPayer) expenseRow.paid_by_invitation_id = expPaidBy.replace('inv:', '')
    else expenseRow.paid_by = expPaidBy.replace('user:', '')
    const { data: expense, error } = await supabase.from('expenses').insert([expenseRow]).select().single()
    if (error) return alert(error.message)
    const participantRows = expParticipants.map(key => {
      const isGhost = key.startsWith('inv:')
      const row = { expense_id: expense.id, share_amount: shareAmount }
      if (isGhost) row.invitation_id = key.replace('inv:', '')
      else row.user_id = key.replace('user:', '')
      return row
    })
    const { error: partErr } = await supabase.from('expense_participants').insert(participantRows)
    if (partErr) { alert('Failed to save splits: ' + partErr.message); return }
    setExpDesc('')
    setExpAmount('')
    setShowAddExpense(false)
    fetchAll()
  }

  const removeMember = async (userId) => {
    if (!window.confirm('Remove this member?')) return
    await supabase.from('group_members').delete().eq('group_id', id).eq('user_id', userId)
    fetchAll()
  }

  const removeGhost = async (invitationId) => {
    if (!window.confirm('Remove this invited member?')) return
    await supabase.from('invitations').delete().eq('id', invitationId)
    fetchAll()
  }

  const recordSettlement = async (e) => {
    e.preventDefault()
    const amount = parseFloat(settleAmount)
    const isGhostPayer = settleFrom.startsWith('inv:')
    const isGhostRecipient = settleTo.startsWith('inv:')
    const expenseRow = { group_id: id, description: '💸 Payment', amount, currency: settleCurrency }
    if (isGhostPayer) expenseRow.paid_by_invitation_id = settleFrom.replace('inv:', '')
    else expenseRow.paid_by = settleFrom.replace('user:', '')
    const { data: expense, error } = await supabase.from('expenses').insert([expenseRow]).select().single()
    if (error) return alert(error.message)
    const participantRow = { expense_id: expense.id, share_amount: amount }
    if (isGhostRecipient) participantRow.invitation_id = settleTo.replace('inv:', '')
    else participantRow.user_id = settleTo.replace('user:', '')
    const { error: partErr } = await supabase.from('expense_participants').insert([participantRow])
    if (partErr) { alert('Failed to record settlement: ' + partErr.message); return }
    setShowSettle(false)
    fetchAll()
  }

  const addMember = async (e) => {
    e.preventDefault()
    setMemberError('')
    const { data: profile } = await supabase.from('profiles').select('id').eq('email', memberEmail).single()
    if (profile) {
      const { error } = await supabase.from('group_members').insert([{ group_id: id, user_id: profile.id }])
      if (error) { setMemberError('Could not add — they may already be in this group.'); return }
    } else {
      let { error } = await supabase.from('invitations')
        .insert([{ group_id: id, email: memberEmail, name: memberName.trim() || null, invited_by: user.id }])
      if (error && (error.message?.includes('name') || error.message?.includes('column'))) {
        const fb = await supabase.from('invitations')
          .insert([{ group_id: id, email: memberEmail, invited_by: user.id }])
        error = fb.error
      }
      if (error) {
        const msg = error.code === '23505' ? 'Already invited.' : error.message
        setMemberError(msg)
        return
      }
    }
    setMemberEmail('')
    setMemberName('')
    setShowAddMember(false)
    fetchAll()
  }

  const calculateBalances = () => {
    const balances = {}
    allMembers.forEach(m => { balances[m.key] = 0 })
    expenses.forEach(exp => {
      const rate = RATES_TO_GBP[exp.currency] / RATES_TO_GBP[group?.base_currency || 'GBP']
      const payerKey = exp.paid_by_invitation_id ? `inv:${exp.paid_by_invitation_id}` : `user:${exp.paid_by}`
      // Credit payer per-participant-share (not raw amount) so balances always net to zero
      exp.expense_participants?.forEach(p => {
        const share = p.share_amount * rate
        const key = p.invitation_id ? `inv:${p.invitation_id}` : `user:${p.user_id}`
        balances[key] = (balances[key] || 0) - share
        balances[payerKey] = (balances[payerKey] || 0) + share
      })
    })
    return balances
  }

  const getMemberName = (exp) => {
    if (exp.paid_by_invitation_id) {
      const ghost = ghostMembers.find(g => g.id === exp.paid_by_invitation_id)
      return ghost?.name || ghost?.email || 'Unknown'
    }
    return allMembers.find(m => m.id === exp.paid_by)?.name || 'Unknown'
  }

  const getMyShareInfo = (exp) => {
    const mine = exp.expense_participants?.find(p => p.user_id === user.id)
    if (exp.paid_by === user.id) {
      const lent = exp.amount - (mine?.share_amount || 0)
      return { type: 'lent', amount: lent, currency: exp.currency }
    }
    if (mine) return { type: 'borrowed', amount: mine.share_amount, currency: exp.currency }
    return null
  }

  const rateLabel = (currency) => {
    const base = group?.base_currency || 'GBP'
    const rate = RATES_TO_GBP[currency] / RATES_TO_GBP[base]
    return `1 ${currency} = ${SYMBOLS[base]}${rate.toFixed(4).replace(/\.?0+$/, '')}`
  }

  const getExpenseIcon = (desc) => {
    const d = (desc || '').toLowerCase()
    if (/flight|plane|airline|airport|airways/.test(d)) return { icon: '✈️', bg: '#e8f0fe' }
    if (/hotel|hostel|airbnb|accommodation|motel|resort|stay/.test(d)) return { icon: '🏨', bg: '#f0e8fe' }
    if (/train|rail|tram|metro|tube|underground|subway/.test(d)) return { icon: '🚆', bg: '#e8f4fe' }
    if (/taxi|uber|lyft|cab|car|drive|parking|petrol|gas|fuel/.test(d)) return { icon: '🚗', bg: '#fff3e0' }
    if (/bus|coach|ferry|boat|ship/.test(d)) return { icon: '🚌', bg: '#e8f4fe' }
    if (/coffee|café|cafe|latte|cappuccino|espresso|tea|drink/.test(d)) return { icon: '☕', bg: '#fdf3e3' }
    if (/dinner|restaurant|meal|supper|bistro|grill|steak|sushi|pizza|burger|food|lunch|brunch|breakfast|takeaway|takeout/.test(d)) return { icon: '🍽️', bg: '#fde8e8' }
    if (/bar|pub|beer|wine|cocktail|drinks|alcohol/.test(d)) return { icon: '🍺', bg: '#fef9e0' }
    if (/grocery|supermarket|food shop|market|shopping/.test(d)) return { icon: '🛒', bg: '#e8fdf0' }
    if (/cinema|movie|film|theatre|theater|concert|show|ticket|event|museum|attraction/.test(d)) return { icon: '🎟️', bg: '#fde8f5' }
    if (/sport|gym|pool|swimming|ski|surf|bike|cycle|hike|walk/.test(d)) return { icon: '⚽', bg: '#e8fde8' }
    if (/gift|present|souvenir/.test(d)) return { icon: '🎁', bg: '#fde8f5' }
    if (/phone|sim|data|internet|wifi/.test(d)) return { icon: '📱', bg: '#e8f0fe' }
    if (/laundry|clean|wash/.test(d)) return { icon: '🧺', bg: '#f0f0f0' }
    if (/rent|flat|house|apartment|utilities|electric|water|gas bill/.test(d)) return { icon: '🏠', bg: '#e8fdf0' }
    return { icon: '💳', bg: '#f3ede3' }
  }

  const computeSettlements = (bals) => {
    const debtors = Object.entries(bals).filter(([, v]) => v < -0.01).map(([k, v]) => ({ key: k, bal: v })).sort((a, b) => a.bal - b.bal)
    const creditors = Object.entries(bals).filter(([, v]) => v > 0.01).map(([k, v]) => ({ key: k, bal: v })).sort((a, b) => b.bal - a.bal)
    const settlements = []
    let di = 0, ci = 0
    while (di < debtors.length && ci < creditors.length) {
      const amount = Math.min(-debtors[di].bal, creditors[ci].bal)
      if (amount > 0.01) settlements.push({ from: debtors[di].key, to: creditors[ci].key, amount })
      debtors[di].bal += amount
      creditors[ci].bal -= amount
      if (Math.abs(debtors[di].bal) < 0.01) di++
      if (Math.abs(creditors[ci].bal) < 0.01) ci++
    }
    return settlements
  }

  const balances = group ? calculateBalances() : {}
  const sym = SYMBOLS[group?.base_currency] || '£'
  const usedCurrencies = [...new Set(expenses.map(e => e.currency))].filter(c => c !== group?.base_currency)
  const myBal = balances[`user:${user.id}`] || 0

  if (loading) return <div style={styles.loading}>Loading...</div>
  if (!group) return <div style={styles.loading}>Group not found</div>

  return (
    <div style={styles.page}>
      {/* Header */}
      <div style={{
        ...styles.hero,
        backgroundImage: group.image_url
          ? `linear-gradient(to bottom, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.55) 100%), url(${group.image_url})`
          : undefined,
        background: group.image_url ? undefined : 'linear-gradient(135deg, #3d9e82 0%, #2d7a63 100%)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}>
        <div style={styles.heroTop}>
          <button style={styles.backBtn} onClick={() => navigate('/dashboard')}>← Back</button>
          <span style={styles.heroCurrencyBadge}>{sym} {group.base_currency}</span>
        </div>
        <div style={styles.heroBottom}>
          <div style={styles.heroTitleRow}>
            <div style={styles.heroThumb}>
              {group.image_url
                ? <img src={group.image_url} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} alt="" />
                : <span style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>{group.name[0].toUpperCase()}</span>
              }
            </div>
            <div>
              <h1 style={styles.heroTitle}>{group.name}</h1>
              <div style={styles.heroMeta}>{allMembers.length} {allMembers.length === 1 ? 'person' : 'people'}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Balance bar */}
      <div style={{
        ...styles.balanceBar,
        background: Math.abs(myBal) < 0.01 ? '#f8f4ef' : myBal > 0 ? '#eef9f5' : '#fef2f2',
        borderBottom: `3px solid ${Math.abs(myBal) < 0.01 ? '#e0d9d0' : myBal > 0 ? GREEN : RED}`,
      }}>
        {Math.abs(myBal) < 0.01
          ? <span style={styles.balanceSettled}>✓ You are all settled up</span>
          : myBal > 0
            ? <><span style={styles.balanceLabel}>You are owed </span><span style={{ ...styles.balanceAmt, color: GREEN }}>{sym}{myBal.toFixed(2)}</span></>
            : <><span style={styles.balanceLabel}>You owe </span><span style={{ ...styles.balanceAmt, color: RED }}>{sym}{Math.abs(myBal).toFixed(2)}</span></>
        }
      </div>

      {/* Action bar */}
      <div style={styles.actionBar} className="group-action-bar">
        <button style={styles.actionBtnPrimary} onClick={() => setShowAddExpense(true)}>+ Add Expense</button>
        <button style={styles.actionBtnSecondary} onClick={() => setShowAddMember(true)}>+ Add Member</button>
      </div>

      {/* Tabs */}
      <div style={styles.tabBar} className="group-tab-bar">
        {['expenses', 'balances', 'members'].map(tab => (
          <button key={tab} style={{ ...styles.tab, ...(activeTab === tab ? styles.tabActive : {}) }}
            onClick={() => setActiveTab(tab)}>
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {/* Expenses tab */}
      {activeTab === 'expenses' && (
        <div style={styles.content} className="group-content">
          {expenses.length === 0 ? (
            <div style={styles.emptyState}>
              <div style={styles.emptyIcon}>🧾</div>
              <p style={styles.emptyText}>No expenses yet. Add one!</p>
            </div>
          ) : expenses.map(exp => {
            const share = getMyShareInfo(exp)
            const date = new Date(exp.created_at)
            const month = date.toLocaleString('en-GB', { month: 'short' })
            const day = date.getDate()
            const { icon, bg } = getExpenseIcon(exp.description)
            return (
              <div key={exp.id} style={styles.expenseRow}>
                <div style={styles.expDate}>
                  <span style={styles.expDateMon}>{month}</span>
                  <span style={styles.expDateDay}>{day}</span>
                </div>
                <div style={{ ...styles.expIconWrap, background: bg }}>{icon}</div>
                <div style={styles.expMid}>
                  <div style={styles.expTitle}>{exp.description}</div>
                  <div style={styles.expMeta}>
                    {exp.paid_by === user.id ? 'You' : getMemberName(exp)} paid {SYMBOLS[exp.currency]}{parseFloat(exp.amount).toFixed(2)}
                    {exp.currency !== group.base_currency && (
                      <span style={styles.expConverted}> ≈ {sym}{(exp.amount * RATES_TO_GBP[exp.currency] / RATES_TO_GBP[group.base_currency]).toFixed(2)}</span>
                    )}
                  </div>
                </div>
                <div style={styles.expRight}>
                  {share ? (
                    <>
                      <div style={{ ...styles.expShareLabel, color: share.type === 'lent' ? GREEN : ORANGE }}>
                        {share.type === 'lent' ? 'you lent' : 'you borrowed'}
                      </div>
                      <div style={{ ...styles.expShareAmt, color: share.type === 'lent' ? GREEN : ORANGE }}>
                        {SYMBOLS[share.currency]}{parseFloat(share.amount).toFixed(2)}
                      </div>
                    </>
                  ) : (
                    <div style={styles.expShareLabel}>not involved</div>
                  )}
                  <div style={styles.expActions}>
                    <button style={styles.iconBtn} onClick={() => openEditExpense(exp)}>✏️</button>
                    <button style={styles.iconBtn} onClick={() => deleteExpense(exp.id)}>🗑️</button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Balances tab */}
      {activeTab === 'balances' && (() => {
        const settlements = computeSettlements({ ...balances })
        const memberByKey = Object.fromEntries(allMembers.map(m => [m.key, m]))
        return (
        <div style={styles.content} className="group-content">
          {usedCurrencies.length > 0 && (
            <div style={{ ...styles.balancesHeader, paddingTop: 16 }}>
              <div style={styles.ratesRow}>
                {usedCurrencies.map(c => <span key={c} style={styles.rateChip}>{rateLabel(c)}</span>)}
              </div>
            </div>
          )}

          {/* Who owes whom */}
          {settlements.length > 0 ? (
            <div style={{ marginBottom: 24 }}>
              <div style={styles.balancesTitle}>💸 Suggested settlements</div>
              {settlements.map((s, i) => {
                const from = memberByKey[s.from]
                const to = memberByKey[s.to]
                return (
                  <div key={i} style={styles.settlementRow}>
                    <div style={{ ...styles.balAvatar, background: from?.type === 'ghost' ? '#f0ebe4' : RED, overflow: 'hidden', flexShrink: 0 }}>
                      {from?.avatar_url
                        ? <img src={from.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                        : <span style={{ color: '#fff', fontWeight: 700, fontSize: 14 }}>{(from?.name || '?')[0].toUpperCase()}</span>
                      }
                    </div>
                    <div style={styles.settlementMid}>
                      <span style={styles.settlementName}>{from?.id === user.id ? 'You' : from?.name}</span>
                      <span style={styles.settlementArrow}> owes </span>
                      <span style={styles.settlementName}>{to?.id === user.id ? 'you' : to?.name}</span>
                    </div>
                    <div style={{ ...styles.balAvatar, background: to?.type === 'ghost' ? '#f0ebe4' : GREEN, overflow: 'hidden', flexShrink: 0 }}>
                      {to?.avatar_url
                        ? <img src={to.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                        : <span style={{ color: '#fff', fontWeight: 700, fontSize: 14 }}>{(to?.name || '?')[0].toUpperCase()}</span>
                      }
                    </div>
                    <div style={{ ...styles.balAmt, color: RED, minWidth: 70, textAlign: 'right' }}>
                      {sym}{s.amount.toFixed(2)}
                    </div>
                    <button style={styles.settleBtn} onClick={() => {
                      setSettleFrom(s.from)
                      setSettleTo(s.to)
                      setSettleAmount(s.amount.toFixed(2))
                      setSettleCurrency(group.base_currency)
                      setShowSettle(true)
                    }}>Settle</button>
                  </div>
                )
              })}
            </div>
          ) : (
            <div style={{ ...styles.emptyState, padding: '24px 0' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
              <p style={styles.emptyText}>Everyone is settled up!</p>
            </div>
          )}

          {/* Per-member net balances */}
          <div style={styles.balancesTitle}>Net balances (all in {sym} {group.base_currency})</div>
          {allMembers.map(m => {
            const bal = balances[m.key] || 0
            const isYou = m.type === 'user' && m.id === user.id
            return (
              <div key={m.key} style={styles.balanceCard}>
                <div style={{ ...styles.balAvatar, background: m.type === 'ghost' ? '#f0ebe4' : GREEN, overflow: 'hidden' }}>
                  {m.avatar_url
                    ? <img src={m.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                    : <span style={{ color: m.type === 'ghost' ? '#aaa' : '#fff', fontWeight: 700, fontSize: 15 }}>
                        {(m.name || '?')[0].toUpperCase()}
                      </span>
                  }
                </div>
                <div style={styles.balName}>
                  {m.name}
                  {isYou && <span style={styles.youBadge}>you</span>}
                  {m.type === 'ghost' && <span style={styles.invitedBadge}>invited</span>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ ...styles.balAmt, color: bal > 0.01 ? GREEN : bal < -0.01 ? RED : '#aaa' }}>
                    {bal >= 0 ? '+' : ''}{sym}{Math.abs(bal).toFixed(2)}
                  </div>
                  <div style={{ ...styles.balStatus, color: bal > 0.01 ? GREEN : bal < -0.01 ? RED : '#aaa' }}>
                    {bal > 0.01 ? 'gets back' : bal < -0.01 ? 'owes' : 'settled'}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        )
      })()}

      {/* Members tab */}
      {activeTab === 'members' && (
        <div style={styles.content} className="group-content">
          {(() => {
            const isAdmin = group.created_by === user.id
            return allMembers.map(m => {
              const canPhoto = isAdmin || (m.type === 'user' && m.id === user.id)
              const isYou = m.type === 'user' && m.id === user.id
              return (
                <div key={m.key} style={styles.memberCard}>
                  <div style={{ ...styles.balAvatar, background: m.type === 'ghost' ? '#f0ebe4' : GREEN, position: 'relative', overflow: 'hidden' }}>
                    {m.avatar_url
                      ? <img src={m.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                      : <span style={{ color: m.type === 'ghost' ? '#aaa' : '#fff', fontWeight: 700, fontSize: 15 }}>
                          {m.type === 'ghost' ? '?' : (m.name || '?')[0].toUpperCase()}
                        </span>
                    }
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={styles.memberName}>{m.name}</div>
                    <div style={styles.memberEmail}>{m.email}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {isYou && <span style={styles.youBadge}>you</span>}
                    {m.type === 'ghost' && <span style={styles.invitedBadge}>invited</span>}
                    {canPhoto && (
                      <>
                        <input id={`avatar-${m.key}`} type="file" accept="image/*" style={{ display: 'none' }}
                          onChange={e => { if (e.target.files[0]) uploadMemberPhoto(m, e.target.files[0]) }} />
                        <button style={styles.removeBtn} onClick={() => document.getElementById(`avatar-${m.key}`).click()}>📷</button>
                      </>
                    )}
                    {m.type === 'ghost'
                      ? <button style={styles.removeBtn} onClick={() => removeGhost(m.id)}>Remove</button>
                      : !isYou && <button style={styles.removeBtn} onClick={() => removeMember(m.id)}>Remove</button>
                    }
                  </div>
                </div>
              )
            })
          })()}
        </div>
      )}

      {/* Add Expense Modal */}
      {showAddExpense && (
        <div style={styles.overlay}>
          <div style={styles.modal} className="group-modal">
            <h2 style={styles.modalTitle}>Add Expense</h2>
            <form onSubmit={addExpense} style={styles.form}>
              <div style={styles.field}>
                <label style={styles.label}>Description</label>
                <input style={styles.input} placeholder="e.g. Dinner, Taxi, Hotel..." value={expDesc}
                  onChange={e => setExpDesc(e.target.value)} required autoFocus />
              </div>
              <div style={styles.row}>
                <div style={{ ...styles.field, flex: 2 }}>
                  <label style={styles.label}>Amount</label>
                  <input style={styles.input} type="number" step="0.01" min="0" placeholder="0.00"
                    value={expAmount} onChange={e => setExpAmount(e.target.value)} required />
                </div>
                <div style={{ ...styles.field, flex: 1 }}>
                  <label style={styles.label}>Currency</label>
                  <select style={styles.input} value={expCurrency} onChange={e => setExpCurrency(e.target.value)}>
                    {CURRENCIES.map(c => <option key={c} value={c}>{SYMBOLS[c]} {c}</option>)}
                  </select>
                </div>
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Paid by</label>
                <select style={styles.input} value={expPaidBy} onChange={e => setExpPaidBy(e.target.value)}>
                  {allMembers.map(m => (
                    <option key={m.key} value={m.key}>
                      {m.type === 'user' && m.id === user.id ? 'You' : m.name}{m.type === 'ghost' ? ' (invited)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Split between</label>
                <div style={styles.chipGrid}>
                  <div
                    style={{ ...styles.chip, ...(expParticipants.length === allMembers.length ? styles.chipOn : {}) }}
                    onClick={() => setExpParticipants(expParticipants.length === allMembers.length ? [] : allMembers.map(m => m.key))}>
                    All
                  </div>
                  {allMembers.map(m => (
                    <div key={m.key}
                      style={{ ...styles.chip, ...(expParticipants.includes(m.key) ? styles.chipOn : {}), ...(m.type === 'ghost' ? { borderStyle: 'dashed' } : {}) }}
                      onClick={() => toggleParticipant(m.key)}>
                      {m.type === 'user' && m.id === user.id ? 'You' : m.name}
                      {m.type === 'ghost' && <span style={{ fontSize: 10, opacity: 0.6 }}> (invited)</span>}
                    </div>
                  ))}
                </div>
                {expParticipants.length > 0 && expAmount && (
                  <div style={styles.splitPreview}>
                    Each pays: {SYMBOLS[expCurrency]}{(parseFloat(expAmount) / expParticipants.length).toFixed(2)}
                  </div>
                )}
              </div>
              <div style={styles.modalButtons}>
                <button type="button" style={styles.cancelBtn} onClick={() => setShowAddExpense(false)}>Cancel</button>
                <button type="submit" style={styles.createBtn}>Add Expense</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Expense Modal */}
      {editingExpense && (
        <div style={styles.overlay}>
          <div style={styles.modal} className="group-modal">
            <h2 style={styles.modalTitle}>Edit Expense</h2>
            <form onSubmit={updateExpense} style={styles.form}>
              <div style={styles.field}>
                <label style={styles.label}>Description</label>
                <input style={styles.input} value={editDesc} onChange={e => setEditDesc(e.target.value)} required autoFocus />
              </div>
              <div style={styles.row}>
                <div style={{ ...styles.field, flex: 2 }}>
                  <label style={styles.label}>Amount</label>
                  <input style={styles.input} type="number" step="0.01" min="0" value={editAmount} onChange={e => setEditAmount(e.target.value)} required />
                </div>
                <div style={{ ...styles.field, flex: 1 }}>
                  <label style={styles.label}>Currency</label>
                  <select style={styles.input} value={editCurrency} onChange={e => setEditCurrency(e.target.value)}>
                    {CURRENCIES.map(c => <option key={c} value={c}>{SYMBOLS[c]} {c}</option>)}
                  </select>
                </div>
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Paid by</label>
                <select style={styles.input} value={editPaidBy} onChange={e => setEditPaidBy(e.target.value)}>
                  {allMembers.map(m => (
                    <option key={m.key} value={m.key}>
                      {m.type === 'user' && m.id === user.id ? 'You' : m.name}{m.type === 'ghost' ? ' (invited)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Split between</label>
                <div style={styles.chipGrid}>
                  <div
                    style={{ ...styles.chip, ...(editParticipants.length === allMembers.length ? styles.chipOn : {}) }}
                    onClick={() => setEditParticipants(editParticipants.length === allMembers.length ? [] : allMembers.map(m => m.key))}>
                    All
                  </div>
                  {allMembers.map(m => (
                    <div key={m.key}
                      style={{ ...styles.chip, ...(editParticipants.includes(m.key) ? styles.chipOn : {}), ...(m.type === 'ghost' ? { borderStyle: 'dashed' } : {}) }}
                      onClick={() => setEditParticipants(prev => prev.includes(m.key) ? prev.filter(k => k !== m.key) : [...prev, m.key])}>
                      {m.type === 'user' && m.id === user.id ? 'You' : m.name}
                      {m.type === 'ghost' && <span style={{ fontSize: 10, opacity: 0.6 }}> (invited)</span>}
                    </div>
                  ))}
                </div>
                {editParticipants.length > 0 && editAmount && (
                  <div style={styles.splitPreview}>
                    Each pays: {SYMBOLS[editCurrency]}{(parseFloat(editAmount) / editParticipants.length).toFixed(2)}
                  </div>
                )}
              </div>
              <div style={styles.modalButtons}>
                <button type="button" style={styles.cancelBtn} onClick={() => setEditingExpense(null)}>Cancel</button>
                <button type="submit" style={styles.createBtn}>Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Member Modal */}
      {showSettle && (() => {
        const from = allMembers.find(m => m.key === settleFrom)
        const to = allMembers.find(m => m.key === settleTo)
        return (
          <div style={styles.overlay}>
            <div style={styles.modal} className="group-modal">
              <h2 style={styles.modalTitle}>Record Payment</h2>
              <form onSubmit={recordSettlement} style={styles.form}>
                <div style={styles.settleParties}>
                  <div style={styles.settleParty}>
                    <div style={{ ...styles.balAvatar, background: RED, width: 48, height: 48, fontSize: 18 }}>
                      {from?.avatar_url
                        ? <img src={from.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                        : <span style={{ color: '#fff', fontWeight: 700 }}>{(from?.name || '?')[0].toUpperCase()}</span>
                      }
                    </div>
                    <div style={styles.settlePartyName}>{from?.id === user.id ? 'You' : from?.name}</div>
                  </div>
                  <div style={styles.settleArrow}>→</div>
                  <div style={styles.settleParty}>
                    <div style={{ ...styles.balAvatar, background: GREEN, width: 48, height: 48, fontSize: 18 }}>
                      {to?.avatar_url
                        ? <img src={to.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                        : <span style={{ color: '#fff', fontWeight: 700 }}>{(to?.name || '?')[0].toUpperCase()}</span>
                      }
                    </div>
                    <div style={styles.settlePartyName}>{to?.id === user.id ? 'You' : to?.name}</div>
                  </div>
                </div>
                <div style={styles.row}>
                  <div style={{ ...styles.field, flex: 2 }}>
                    <label style={styles.label}>Amount</label>
                    <input style={styles.input} type="number" step="0.01" min="0.01" value={settleAmount}
                      onChange={e => setSettleAmount(e.target.value)} required autoFocus />
                  </div>
                  <div style={{ ...styles.field, flex: 1 }}>
                    <label style={styles.label}>Currency</label>
                    <select style={styles.input} value={settleCurrency} onChange={e => setSettleCurrency(e.target.value)}>
                      {CURRENCIES.map(c => <option key={c} value={c}>{SYMBOLS[c]} {c}</option>)}
                    </select>
                  </div>
                </div>
                <div style={styles.modalButtons}>
                  <button type="button" style={styles.cancelBtn} onClick={() => setShowSettle(false)}>Cancel</button>
                  <button type="submit" style={styles.createBtn}>Record Payment</button>
                </div>
              </form>
            </div>
          </div>
        )
      })()}

      {showAddMember && (
        <div style={styles.overlay}>
          <div style={styles.modal} className="group-modal">
            <h2 style={styles.modalTitle}>Add Member</h2>
            <form onSubmit={addMember} style={styles.form}>
              <div style={styles.field}>
                <label style={styles.label}>Name (optional)</label>
                <input style={styles.input} type="text" placeholder="e.g. Alice Smith" value={memberName}
                  onChange={e => setMemberName(e.target.value)} autoFocus />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Email Address</label>
                <input style={styles.input} type="email" placeholder="friend@example.com" value={memberEmail}
                  onChange={e => { setMemberEmail(e.target.value); setMemberError('') }} required />
              </div>
              {memberError && <div style={styles.errorBox}>{memberError}</div>}
              <div style={styles.modalButtons}>
                <button type="button" style={styles.cancelBtn} onClick={() => { setShowAddMember(false); setMemberEmail(''); setMemberName(''); setMemberError('') }}>Cancel</button>
                <button type="submit" style={styles.createBtn}>Add Member</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

const styles = {
  page: { minHeight: '100vh', background: '#f3ede3', fontFamily: "'DM Sans', -apple-system, sans-serif", color: '#2d2d2d' },
  loading: { minHeight: '100vh', background: '#f3ede3', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888', fontFamily: "'DM Sans', sans-serif" },

  // Hero
  hero: { height: '200px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '20px 24px 24px', overflow: 'hidden' },
  heroTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  backBtn: { background: '#fff', border: 'none', borderRadius: '20px', padding: '7px 14px', color: '#2d2d2d', fontSize: '13px', fontWeight: '600', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.25)' },
  heroCurrencyBadge: { background: 'rgba(255,255,255,0.95)', borderRadius: '20px', padding: '5px 12px', fontSize: '12px', color: '#2d2d2d', fontWeight: '700', boxShadow: '0 2px 8px rgba(0,0,0,0.2)' },
  heroBottom: { display: 'flex', flexDirection: 'column', gap: '4px' },
  heroTitleRow: { display: 'flex', alignItems: 'center', gap: '14px' },
  heroThumb: { width: '54px', height: '54px', borderRadius: '50%', background: 'rgba(255,255,255,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0, border: '2px solid rgba(255,255,255,0.5)' },
  heroTitle: { fontSize: '32px', fontWeight: '800', margin: 0, color: '#5bc5a7', letterSpacing: '-0.5px', textShadow: '0 2px 12px rgba(0,0,0,0.5), 0 1px 3px rgba(0,0,0,0.4)' },
  heroMeta: { fontSize: '13px', color: 'rgba(255,255,255,0.8)' },

  // Balance bar
  balanceBar: { padding: '14px 24px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '15px' },
  balanceSettled: { color: '#5bc5a7', fontWeight: '600' },
  balanceLabel: { color: '#888' },
  balanceAmt: { fontWeight: '700', fontSize: '17px' },

  // Action bar
  actionBar: { display: 'flex', gap: '10px', padding: '12px 24px', background: '#fff', borderBottom: '1px solid #e8e0d8' },
  actionBtnPrimary: { background: GREEN, border: 'none', borderRadius: '8px', padding: '9px 18px', color: '#fff', fontSize: '13px', fontWeight: '600', cursor: 'pointer' },
  actionBtnSecondary: { background: '#fff', border: '1px solid #d0c9c0', borderRadius: '8px', padding: '9px 18px', color: '#555', fontSize: '13px', cursor: 'pointer' },

  // Tabs
  tabBar: { display: 'flex', background: '#fff', borderBottom: '1px solid #e8e0d8', padding: '0 24px' },
  tab: { background: 'none', border: 'none', borderBottom: '3px solid transparent', padding: '13px 16px', color: '#888', fontSize: '14px', fontWeight: '500', cursor: 'pointer', marginBottom: '-1px' },
  tabActive: { color: GREEN, borderBottom: `3px solid ${GREEN}`, fontWeight: '600' },
  content: { padding: '0 24px 32px', background: '#fff', minHeight: '200px' },

  // Expense rows
  expenseRow: { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 0', borderBottom: '1px solid #f0ebe4' },
  expDate: { display: 'flex', flexDirection: 'column', alignItems: 'center', width: '30px', flexShrink: 0 },
  expDateMon: { fontSize: '10px', color: '#aaa', textTransform: 'uppercase', lineHeight: 1 },
  expDateDay: { fontSize: '17px', fontWeight: '700', color: '#2d2d2d', lineHeight: 1.2 },
  expIconWrap: { width: '38px', height: '38px', borderRadius: '10px', background: '#f3ede3', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', flexShrink: 0 },
  expMid: { flex: 1, minWidth: 0 },
  expTitle: { fontSize: '14px', fontWeight: '600', color: '#2d2d2d', marginBottom: '2px' },
  expMeta: { fontSize: '12px', color: '#aaa' },
  expConverted: { color: '#ccc' },
  expRight: { textAlign: 'right', flexShrink: 0, minWidth: '90px' },
  expShareLabel: { fontSize: '11px', color: '#aaa', marginBottom: '2px' },
  expShareAmt: { fontSize: '15px', fontWeight: '700' },
  expActions: { display: 'flex', gap: '2px', justifyContent: 'flex-end', marginTop: '4px' },
  iconBtn: { background: 'none', border: 'none', cursor: 'pointer', fontSize: '14px', padding: '3px', opacity: 0.5 },

  // Balances
  balancesHeader: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '16px 0 8px' },
  balancesTitle: { fontSize: '12px', color: '#aaa', fontWeight: '500', textTransform: 'uppercase', letterSpacing: '0.5px', padding: '12px 0 8px' },
  settleBtn: { background: '#5bc5a7', border: 'none', borderRadius: '8px', padding: '6px 14px', color: '#fff', fontSize: '13px', fontWeight: '600', cursor: 'pointer', marginLeft: 8, flexShrink: 0 },
  settleParties: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '8px 0 4px' },
  settleParty: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 },
  settlePartyName: { fontSize: 13, fontWeight: 600, color: '#2d2d2d' },
  settleArrow: { fontSize: 22, color: '#aaa', fontWeight: 300 },
  settlementRow: { display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 0', borderBottom: '1px solid #f0ebe4' },
  settlementMid: { flex: 1, fontSize: '14px', color: '#2d2d2d' },
  settlementName: { fontWeight: '600' },
  settlementArrow: { color: '#aaa' },
  ratesRow: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  rateChip: { background: '#f3ede3', border: '1px solid #e0d9d0', borderRadius: '6px', padding: '3px 8px', fontSize: '11px', color: '#888' },
  balanceCard: { background: '#fff', border: '1px solid #f0ebe4', borderRadius: '12px', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' },
  balAvatar: { width: '40px', height: '40px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  balName: { flex: 1, fontSize: '14px', fontWeight: '600', color: '#2d2d2d', display: 'flex', alignItems: 'center', gap: '6px' },
  balAmt: { fontSize: '17px', fontWeight: '700' },
  balStatus: { fontSize: '11px', fontWeight: '500' },

  // Members
  memberCard: { background: '#fff', border: '1px solid #f0ebe4', borderRadius: '12px', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' },
  memberName: { fontSize: '14px', fontWeight: '600', color: '#2d2d2d' },
  memberEmail: { fontSize: '12px', color: '#aaa' },
  removeBtn: { background: 'none', border: '1px solid #e0d9d0', borderRadius: '6px', padding: '5px 10px', color: '#888', fontSize: '12px', cursor: 'pointer' },

  // Badges
  youBadge: { background: '#eef9f5', color: GREEN, fontSize: '11px', padding: '2px 8px', borderRadius: '20px', fontWeight: '600' },
  invitedBadge: { background: '#fff8ee', color: ORANGE, fontSize: '11px', padding: '2px 8px', borderRadius: '20px', fontWeight: '600' },

  // Empty
  emptyState: { textAlign: 'center', padding: '60px 20px', color: '#aaa' },
  emptyIcon: { fontSize: '44px', marginBottom: '12px' },
  emptyText: { fontSize: '14px' },

  // Modals
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  modal: { background: '#fff', borderRadius: '16px', padding: '32px', width: '100%', maxWidth: '440px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.15)' },
  modalTitle: { fontSize: '20px', fontWeight: '700', color: '#2d2d2d', margin: '0 0 20px 0' },
  form: { display: 'flex', flexDirection: 'column', gap: '16px' },
  row: { display: 'flex', gap: '12px' },
  field: { display: 'flex', flexDirection: 'column', gap: '6px' },
  label: { color: '#555', fontSize: '13px', fontWeight: '500' },
  input: { background: '#f8f5f1', border: '1px solid #e0d9d0', borderRadius: '10px', padding: '11px 13px', color: '#2d2d2d', fontSize: '14px', outline: 'none' },
  chipGrid: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  chip: { padding: '7px 13px', borderRadius: '20px', background: '#f3ede3', border: '1px solid #e0d9d0', fontSize: '13px', cursor: 'pointer', color: '#666' },
  chipOn: { background: '#eef9f5', border: `1px solid ${GREEN}`, color: GREEN, fontWeight: '600' },
  splitPreview: { fontSize: '13px', color: GREEN, background: '#eef9f5', borderRadius: '8px', padding: '8px 12px', fontWeight: '500' },
  errorBox: { background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px 12px', color: '#dc2626', fontSize: '13px' },
  modalButtons: { display: 'flex', gap: '10px', marginTop: '4px' },
  cancelBtn: { flex: 1, background: '#f0ebe4', border: 'none', borderRadius: '10px', padding: '12px', color: '#666', fontSize: '14px', cursor: 'pointer' },
  createBtn: { flex: 1, background: GREEN, border: 'none', borderRadius: '10px', padding: '12px', color: '#fff', fontSize: '14px', fontWeight: '600', cursor: 'pointer' },
}
