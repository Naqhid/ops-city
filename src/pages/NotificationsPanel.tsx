import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, BellOff, Check, Clock, RefreshCw, X } from 'lucide-react'
import { apiRequest } from '../lib/api'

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
  if (type.includes('id_expiry')) return '🪪'
  if (type.includes('lease_expiry') || type.includes('renewal')) return '📋'
  if (type.includes('rent_due')) return '💰'
  if (type.includes('closeout')) return '🔒'
  if (type.includes('subscription')) return '🏢'
  if (type.includes('notice')) return '📅'
  return '🔔'
}

export function NotificationsPanel({ hasPermission }: { hasPermission: (p: string) => boolean }) {
  const [open, setOpen] = useState(false)
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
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
      ? window.prompt(`This is a critical reminder. Enter a reason to dismiss "${r.Title}":`)?.trim()
      : 'Acknowledged'
    if (!reason) return
    await action(r.ReminderID, 'dismiss', { Reason: reason })
  }

  const snooze = async (r: Reminder) => {
    if (!canManage) return
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const until = window.prompt('Snooze until (YYYY-MM-DD):', tomorrow.toISOString().slice(0, 10))?.trim()
    if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return
    await action(r.ReminderID, 'snooze', { SnoozedUntil: until })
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
            {loading && (
              <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>
                Loading reminders…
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
                {canManage && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, paddingLeft: 30 }}>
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
                {generating ? 'Scanning…' : 'Scan & refresh reminders'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
