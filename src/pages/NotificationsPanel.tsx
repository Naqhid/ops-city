import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bell, BellOff, Building2, CalendarDays, Check, Clock, FileText, IdCard, Lock, Mail, RefreshCw, Wallet, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { PageHeader } from '../shared'
import '../styles/notifications-rents.css'
import { confirmDialog, promptDialog } from '../lib/dialog'

type Reminder = {
  ReminderID: number
  ReminderType: string
  EntityType: string
  EntityID: string
  Title: string
  Message: string
  DueAt: string | null
  Status: 'Unread' | 'Read' | 'Snoozed' | 'Dismissed'
  SnoozedUntil: string | null
  DismissReason: string | null
  CreatedAt: string
}

function relativeTime(iso: string | null): string {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function typeColor(type: string): string {
  if (type.includes('expiry') || type.includes('id')) return '#ef4444'
  if (type.includes('due') || type.includes('overdue')) return '#f97316'
  if (type.includes('renewal') || type.includes('notice')) return '#eab308'
  if (type.includes('closeout') || type.includes('close')) return '#8b5cf6'
  return '#3b82f6'
}

function typeIcon(type: string): string {
  if (type.includes('id_expiry')) return 'ðŸªª'
  if (type.includes('lease_expiry') || type.includes('renewal')) return 'ðŸ“‹'
  if (type.includes('rent_due')) return 'ðŸ’°'
  if (type.includes('closeout')) return 'ðŸ”’'
  if (type.includes('subscription')) return 'ðŸ¢'
  if (type.includes('notice')) return 'ðŸ“…'
  return 'ðŸ””'
}

export function NotificationsPanel({ hasPermission, onViewRecord }: { hasPermission: (p: string) => boolean; onViewRecord?: (entityType: string, entityId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<'all' | 'unread'>('unread')
  const ref = useRef<HTMLDivElement>(null)

  const canView = hasPermission('notifications.view')
  const canManage = hasPermission('notifications.manage')

  const load = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ data: Reminder[] }>('/workflows/reminders')
      setReminders(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load reminders')
    } finally {
      setLoading(false)
    }
  }, [canView])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const generate = async () => {
    if (!canManage) return
    setGenerating(true)
    try {
      await apiRequest('/workflows/reminders/generate', { method: 'POST' })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate reminders')
    } finally {
      setGenerating(false)
    }
  }

  const action = async (id: number, act: 'read' | 'dismiss' | 'snooze', extra: Record<string, string> = {}) => {
    try {
      await apiRequest(`/workflows/reminders/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ Action: act, ...extra }),
      })
      setReminders(prev =>
        prev.map(r =>
          r.ReminderID === id
            ? { ...r, Status: act === 'read' ? 'Read' : act === 'dismiss' ? 'Dismissed' : 'Snoozed' }
            : r
        )
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not ${act} reminder`)
    }
  }

  const dismiss = async (r: Reminder) => {
    if (!canManage) return
    const isCritical = r.ReminderType.includes('expiry') || r.ReminderType.includes('closeout')
    const reason = isCritical
      ? (await promptDialog(`This is a critical reminder. Enter a reason to dismiss "${r.Title}":`))?.trim()
      : 'Acknowledged'
    if (!reason) return
    await action(r.ReminderID, 'dismiss', { Reason: reason })
  }

  const snooze = async (r: Reminder) => {
    if (!canManage) return
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const until = (await promptDialog('Snooze until (YYYY-MM-DD):', tomorrow.toISOString().slice(0, 10)))?.trim()
    if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return
    await action(r.ReminderID, 'snooze', { SnoozedUntil: until })
  }
  const emailReminder = async (r: Reminder) => {
    if (!canManage) return
    const to = (await promptDialog(`Send "${r.Title}" to which email address?`))?.trim()
    if (!to) return
    try { await apiRequest(`/workflows/reminders/${r.ReminderID}/email`, {method: 'POST', body: JSON.stringify({To: to})}); setNotice(`Reminder emailed to ${to}.`); window.setTimeout(() => setNotice(''), 4000) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not email reminder') }
  }

  const visible = reminders.filter(r =>
    r.Status !== 'Dismissed' &&
    (filter === 'all' || r.Status === 'Unread')
  )
  const unreadCount = reminders.filter(r => r.Status === 'Unread').length

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        className="icon-button notification"
        onClick={() => setOpen(v => !v)}
        aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span
            style={{
              position: 'absolute', top: 6, right: 7, minWidth: 16, height: 16,
              borderRadius: 8, background: '#ef4444', color: '#fff',
              fontSize: 9, fontWeight: 800, display: 'grid', placeItems: 'center',
              border: '2px solid #fff', padding: '0 3px', boxSizing: 'border-box',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          style={{
            position: 'absolute', top: 'calc(100% + 8px)', right: 0, width: 380,
            maxHeight: 520, display: 'flex', flexDirection: 'column',
            background: '#fff', borderRadius: 14, boxShadow: '0 20px 60px #1c3f7520, 0 2px 8px #0001',
            border: '1px solid #e3eaf5', zIndex: 1000, overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div style={{ padding: '14px 16px 10px', borderBottom: '1px solid #f0f4fa', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bell size={16} style={{ color: '#3b82f6' }} />
              <strong style={{ fontSize: 14, color: '#1a3155' }}>Notifications</strong>
              {unreadCount > 0 && (
                <span style={{ background: '#ef4444', color: '#fff', borderRadius: 10, fontSize: 10, fontWeight: 800, padding: '2px 7px' }}>
                  {unreadCount}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {canManage && (
                <button
                  onClick={generate}
                  disabled={generating}
                  title="Scan for new reminders"
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#6b7280', display: 'flex', alignItems: 'center' }}
                >
                  <RefreshCw size={14} style={{ animation: generating ? 'spin 1s linear infinite' : undefined }} />
                </button>
              )}
              <button
                onClick={() => setOpen(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#9ca3af', display: 'flex', alignItems: 'center' }}
                aria-label="Close notifications"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Filter tabs */}
          <div style={{ display: 'flex', gap: 4, padding: '8px 12px', borderBottom: '1px solid #f0f4fa' }}>
            {(['unread', 'all'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                style={{
                  border: 'none', borderRadius: 7, padding: '5px 12px', fontSize: 11, fontWeight: 700,
                  cursor: 'pointer',
                  background: filter === f ? '#eff6ff' : 'transparent',
                  color: filter === f ? '#2563eb' : '#6b7280',
                }}
              >
                {f === 'unread' ? 'Unread' : 'All'}
              </button>
            ))}
            {canManage && unreadCount > 0 && (
              <button
                onClick={() => {
                  void Promise.all(
                    reminders.filter(r => r.Status === 'Unread').map(r => action(r.ReminderID, 'read'))
                  )
                }}
                style={{ marginLeft: 'auto', border: 'none', background: 'transparent', fontSize: 11, color: '#3b82f6', cursor: 'pointer', fontWeight: 600 }}
              >
                Mark all read
              </button>
            )}
          </div>

          {/* Body */}
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {error && (
              <div style={{ padding: '10px 16px', background: '#fef2f2', color: '#dc2626', fontSize: 12 }}>
                {error}
              </div>
            )}
            {notice && <div role="status" style={{padding:'8px 16px',background:'#f0fdf4',color:'#15803d',fontSize:12}}>{notice}</div>}
            {loading && (
              <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>
                Loading remindersâ€¦
              </div>
            )}
            {!loading && !canView && (
              <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <BellOff size={28} style={{ opacity: 0.4 }} />
                <span>You don't have permission to view notifications.</span>
              </div>
            )}
            {!loading && canView && visible.length === 0 && (
              <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <Check size={28} style={{ color: '#22c55e', opacity: 0.6 }} />
                <span>{filter === 'unread' ? 'No unread notifications.' : 'No active notifications.'}</span>
                {canManage && (
                  <button
                    onClick={generate}
                    style={{ marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 8, padding: '6px 14px', fontSize: 11, background: '#fff', cursor: 'pointer', color: '#374151', fontWeight: 600 }}
                  >
                    Scan for reminders
                  </button>
                )}
              </div>
            )}
            {!loading && visible.map(r => (
              <div
                key={r.ReminderID}
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid #f4f7fb',
                  background: r.Status === 'Unread' ? '#fafcff' : '#fff',
                  position: 'relative',
                }}
              >
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <span style={{ fontSize: 20, flexShrink: 0, marginTop: 1 }}>{typeIcon(r.ReminderType)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#1e3a5f', lineHeight: 1.3 }}>{r.Title}</span>
                      {r.Status === 'Unread' && (
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: typeColor(r.ReminderType), flexShrink: 0, marginTop: 4 }} />
                      )}
                    </div>
                    <p style={{ margin: '3px 0 6px', fontSize: 11, color: '#6b7280', lineHeight: 1.5 }}>{r.Message}</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 10, color: '#9ca3af' }}>{relativeTime(r.CreatedAt)}</span>
                      {r.DueAt && (
                        <span style={{ fontSize: 10, color: typeColor(r.ReminderType), fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
                          <Clock size={9} /> Due {String(r.DueAt).slice(0, 10)}
                        </span>
                      )}
                      {r.Status === 'Snoozed' && r.SnoozedUntil && (
                        <span style={{ fontSize: 10, color: '#8b5cf6', fontWeight: 600 }}>Snoozed until {String(r.SnoozedUntil).slice(0, 10)}</span>
                      )}
                    </div>
                  </div>
                </div>
                {(canManage || onViewRecord) && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, paddingLeft: 30 }}>
                    {onViewRecord && <button onClick={() => { onViewRecord(r.EntityType, r.EntityID); setOpen(false) }} style={{ border: '1px solid #dbeafe', borderRadius: 6, padding: '3px 10px', fontSize: 10, background: '#eff6ff', cursor: 'pointer', color: '#2563eb', fontWeight: 600 }}>View record</button>}
                    {canManage && <>
                    <button onClick={() => void emailReminder(r)} style={{ border: '1px solid #dbeafe', borderRadius: 6, padding: '3px 10px', fontSize: 10, background: '#fff', cursor: 'pointer', color: '#2563eb', fontWeight: 600 }}><Mail size={11} style={{verticalAlign:'middle',marginRight:4}}/>Email</button>
                    {r.Status === 'Unread' && (
                      <button
                        onClick={() => void action(r.ReminderID, 'read')}
                        style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: '3px 10px', fontSize: 10, background: '#fff', cursor: 'pointer', color: '#374151', fontWeight: 600 }}
                      >
                        Mark read
                      </button>
                    )}
                    <button
                      onClick={() => void snooze(r)}
                      style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: '3px 10px', fontSize: 10, background: '#fff', cursor: 'pointer', color: '#6b7280', fontWeight: 600 }}
                    >
                      Snooze
                    </button>
                    <button
                      onClick={() => void dismiss(r)}
                      style={{ border: '1px solid #fee2e2', borderRadius: 6, padding: '3px 10px', fontSize: 10, background: '#fff', cursor: 'pointer', color: '#dc2626', fontWeight: 600 }}
                    >
                      Dismiss
                    </button>
                    </>}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Footer */}
          {canManage && (
            <div style={{ padding: '10px 16px', borderTop: '1px solid #f0f4fa', background: '#fafbfd' }}>
              <button
                onClick={generate}
                disabled={generating}
                style={{
                  width: '100%', border: '1px solid #dbeafe', borderRadius: 8, padding: '8px',
                  background: generating ? '#f3f4f6' : '#eff6ff', color: '#2563eb',
                  fontSize: 11, fontWeight: 700, cursor: generating ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                <RefreshCw size={12} style={{ animation: generating ? 'spin 1s linear infinite' : undefined }} />
                {generating ? 'Scanningâ€¦' : 'Scan & refresh reminders'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function NotificationsPage({
  hasPermission,
  onBack,
}: {
  hasPermission: (permission: string) => boolean
  onBack: () => void
}) {
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<'all' | 'unread' | 'snoozed'>('all')
  const canManage = hasPermission('notifications.manage')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ data: Reminder[] }>('/workflows/reminders')
      setReminders(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load notifications')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const action = async (reminder: Reminder, act: 'read' | 'dismiss' | 'snooze', extra: Record<string, string> = {}) => {
    try {
      await apiRequest(`/workflows/reminders/${reminder.ReminderID}/action`, {
        method: 'POST',
        body: JSON.stringify({ Action: act, ...extra }),
      })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not ${act} notification`)
    }
  }

  const dismiss = async (reminder: Reminder) => {
    const critical = reminder.ReminderType.includes('expiry') || reminder.ReminderType.includes('closeout')
    const reason = critical
      ? (await promptDialog(`Enter a reason to dismiss "${reminder.Title}" (required):`))?.trim()
      : 'Acknowledged'
    if (!reason) return
    await action(reminder, 'dismiss', { Reason: reason })
  }

  const snooze = async (reminder: Reminder) => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const date = (await promptDialog('Snooze until (YYYY-MM-DD):', tomorrow.toISOString().slice(0, 10)))?.trim()
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    await action(reminder, 'snooze', { SnoozedUntil: date })
  }
  const emailReminder = async (reminder: Reminder) => {
    if (!canManage) return
    const to = (await promptDialog(`Send "${reminder.Title}" to which email address?`))?.trim()
    if (!to) return
    try { await apiRequest(`/workflows/reminders/${reminder.ReminderID}/email`, {method: 'POST', body: JSON.stringify({To: to})}); setNotice(`Reminder emailed to ${to}.`) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not email reminder') }
  }

  const generate = async () => {
    setGenerating(true)
    setError('')
    try {
      await apiRequest('/workflows/reminders/generate', { method: 'POST' })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate notifications')
    } finally {
      setGenerating(false)
    }
  }

  const visible = reminders.filter(reminder =>
    filter === 'all'
      ? reminder.Status !== 'Dismissed'
      : filter === 'unread'
        ? reminder.Status === 'Unread'
        : reminder.Status === 'Snoozed'
  )

  return (
    <div className="page-stack bm-root">
      <PageHeader title="Notifications & Reminders" subtitle="Track expiries, overdue rent, renewals and close-outs." />
      <div className="panel">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <button className="secondary-btn" onClick={onBack}><ArrowLeft size={15} /> Back to dashboard</button>
          <select className="nr-filter" aria-label="Filter notifications" value={filter} onChange={e => setFilter(e.target.value as 'all' | 'unread' | 'snoozed')}>
            {(['all', 'unread', 'snoozed'] as const).map(value => (
              <option key={value} value={value}>{value === 'all' ? 'Active' : value[0].toUpperCase() + value.slice(1)}</option>
            ))}
          </select>
          <span className="tm-count">Showing <b>{visible.length}</b></span>
          {canManage && (
            <button className="primary-btn" style={{ marginLeft: 'auto' }} onClick={() => void generate()} disabled={generating}>
              <RefreshCw size={15} style={{ animation: generating ? 'spin 1s linear infinite' : undefined }} />
              {generating ? 'Scanning…' : 'Scan reminders'}
            </button>
          )}
        </div>

        {error && <div role="alert" className="bm-message nr-panel-msg">{error}</div>}
        {notice && <div role="status" className="nr-notice success nr-panel-msg">{notice}</div>}

        <div className="nr-items">
          {loading ? (
            <div className="nr-empty">Loading reminders…</div>
          ) : visible.length === 0 ? (
            <div className="nr-empty">No notifications found.</div>
          ) : visible.map(reminder => {
            const PageIcon = pageTypeIcon(reminder.ReminderType)
            return (
              <article key={reminder.ReminderID} className={`nr-item${reminder.Status === 'Unread' ? ' unread' : ''}`}>
                <span className={`nr-item-icon ${pageTypeTone(reminder.ReminderType)}`}><PageIcon size={18} /></span>
                <div className="nr-item-main">
                  <div className="nr-item-top">
                    <div className="nr-item-title">
                      <span>{reminder.Title}</span>
                      <span className={`badge ${statusBadge(reminder.Status)}`}>{reminder.Status}</span>
                    </div>
                    <span className="nr-item-time">{relativeTime(reminder.CreatedAt)}</span>
                  </div>
                  <p className="nr-item-text">{reminder.Message}</p>
                  {(reminder.DueAt || (reminder.Status === 'Snoozed' && reminder.SnoozedUntil)) && (
                    <div className="nr-item-meta">
                      {reminder.DueAt && <span style={{ color: typeColor(reminder.ReminderType), display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock size={12} /> Due {String(reminder.DueAt).slice(0, 10)}</span>}
                      {reminder.Status === 'Snoozed' && reminder.SnoozedUntil && <span style={{ color: '#7c3aed' }}>Snoozed until {String(reminder.SnoozedUntil).slice(0, 10)}</span>}
                    </div>
                  )}
                  {canManage && (
                    <div className="nr-item-actions">
                      {reminder.Status === 'Unread' && <button className="secondary-btn nr-sm" onClick={() => void action(reminder, 'read')}><Check size={13} /> Mark read</button>}
                      <button className="secondary-btn nr-sm" onClick={() => void emailReminder(reminder)}><Mail size={13} /> Email</button>
                      <button className="secondary-btn nr-sm" onClick={() => void snooze(reminder)}><Clock size={13} /> Snooze</button>
                      <button className="secondary-btn nr-sm" onClick={() => void dismiss(reminder)}><X size={13} /> Dismiss</button>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// Full-page helpers (used only by NotificationsPage)
function pageTypeIcon(type: string): LucideIcon {
  if (type.includes('id_expiry')) return IdCard
  if (type.includes('lease_expiry') || type.includes('renewal')) return FileText
  if (type.includes('rent_due')) return Wallet
  if (type.includes('closeout')) return Lock
  if (type.includes('subscription')) return Building2
  if (type.includes('notice')) return CalendarDays
  return Bell
}

function pageTypeTone(type: string): string {
  if (type.includes('expiry') || type.includes('id')) return 'red'
  if (type.includes('due') || type.includes('overdue')) return 'orange'
  if (type.includes('renewal') || type.includes('notice')) return 'amber'
  if (type.includes('closeout') || type.includes('close')) return 'violet'
  return ''
}

function statusBadge(status: Reminder['Status']): string {
  if (status === 'Unread') return 'blue'
  if (status === 'Snoozed') return 'amber'
  return 'green'
}
