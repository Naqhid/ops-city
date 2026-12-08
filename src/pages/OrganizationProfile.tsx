import React, { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Building2, Download, Eye, FileText, History, Pencil, Plus, RefreshCw, Trash2, Upload, Users, X } from 'lucide-react'
import { apiRequest, apiUpload, apiBlob } from '../lib/api'
import { AuthUser } from './MasterSetupPages'

type Org = {
  OrganizationID: number; Name: string; OrgCode?: string; City?: string; Country?: string; Phone?: string
  Email?: string; Status?: number; Currency?: string; PayFreq?: string; AddLine1?: string; AddLine2?: string
  Pin?: string; Website?: string; pContactName?: string; pContactEmail?: string; pContactPhone?: string
  sContactName?: string; sContactEmail?: string; sContactPhone?: string; NoOfSubsYears?: number
  SubAmount?: number; StartDateSubsc?: string; EndDateSubsc?: string; SubscRenewDate?: string
  SubscStatus?: string; ArchiveReason?: string; Comments?: string
}
type Building = { BuildingID: number; BuildingName: string; BLType?: number; Status?: number; Address1?: string }
type User = { id: number; display_name: string | null; email: string; roles: string[]; organization_id: number | null; is_active: number }
type OrgDoc = { FileID: number; FileName: string; FileType: string; Title?: string; CreatedAt: string }
type Activity = { ActivityID: number; Action: string; Changes: any; ActorEmail: string; CreatedAt: string }

type Tab = 'overview' | 'buildings' | 'users' | 'documents' | 'history'

function statusLabel(s?: number) {
  if (s === 2) return <span style={badgeStyle('#f97316')}>Archived</span>
  if (s === 0) return <span style={badgeStyle('#ef4444')}>Inactive</span>
  return <span style={badgeStyle('#22c55e')}>Active</span>
}
function badgeStyle(color: string): React.CSSProperties {
  return { background: `${color}18`, color, padding: '2px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700 }
}

const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100'
const labelCls = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500'

function Field({ label, value, onChange, type = 'text', disabled, options }: {
  label: string; value?: string | number | null; onChange?: (v: string) => void
  type?: string; disabled?: boolean; options?: [string | number, string][]
}) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span className={labelCls}>{label}</span>
      {options
        ? <select className={inputCls} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        : <input type={type} className={inputCls} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)} />}
    </label>
  )
}

export function OrganizationProfile({
  orgId, currentUser, onBack, onEdit, onCreateBuilding,
}: {
  orgId: number; currentUser: AuthUser | null; onBack: () => void; onEdit: (org: Org) => void; onCreateBuilding?: (org: Org) => void
}) {
  const [org, setOrg] = useState<Org | null>(null)
  const [buildings, setBuildings] = useState<Building[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [docs, setDocs] = useState<OrgDoc[]>([])
  const [activity, setActivity] = useState<Activity[]>([])
  const [tab, setTab] = useState<Tab>('overview')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [docTitle, setDocTitle] = useState('')
  const [docFile, setDocFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [notice, setNotice] = useState('')

  const isAdmin = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin')
  const hasPermission = (p: string) => !!(currentUser?.permissions?.some(v => v === '*' || v === p))

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const res = await apiRequest<{ data: Org }>(`/master/organizations/${orgId}`)
      setOrg(res.data)
    } catch {
      // Fallback: list and find
      try {
        const res = await apiRequest<{ data: Org[] }>('/master/organizations')
        const found = res.data.find(o => o.OrganizationID === orgId)
        if (!found) throw new Error('Organization not found')
        setOrg(found)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load organization')
      }
    } finally {
      setLoading(false)
    }
  }, [orgId])

  const loadBuildings = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Building[] }>(`/buildings?Organization_OrganizationID=${orgId}&limit=100`)
      setBuildings(res.data)
    } catch { /* ignore */ }
  }, [orgId])

  const loadUsers = useCallback(async () => {
    if (!hasPermission('users.view')) return
    try {
      const res = await apiRequest<{ data: User[] }>('/master/users')
      // Platform administrators can see users across organizations, so scope this tab explicitly.
      setUsers(res.data.filter(u => Number(u.organization_id) === orgId))
    } catch { /* ignore */ }
  }, [orgId])

  const loadDocs = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: OrgDoc[] }>(`/org-files?organizationId=${orgId}`)
      setDocs(res.data)
    } catch { /* ignore */ }
  }, [orgId])

  const loadActivity = useCallback(async () => {
    if (!hasPermission('organizations.history')) return
    try {
      const res = await apiRequest<{ data: Activity[] }>(`/activity?entityType=organizations&entityId=${orgId}&limit=100`)
      setActivity(res.data)
    } catch { /* ignore */ }
  }, [orgId])

  useEffect(() => {
    void load()
    void loadBuildings()
  }, [load, loadBuildings])

  useEffect(() => {
    if (tab === 'users') void loadUsers()
    if (tab === 'documents') void loadDocs()
    if (tab === 'history') void loadActivity()
  }, [tab, loadUsers, loadDocs, loadActivity])

  const uploadDoc = async () => {
    if (!docFile) { setNotice('Choose a file first.'); return }
    setUploading(true); setNotice('')
    try {
      const form = new FormData()
      form.append('organizationId', String(orgId))
      form.append('title', docTitle || docFile.name)
      form.append('file', docFile)
      await apiUpload('/org-files', form)
      setDocFile(null); setDocTitle('')
      setNotice('Document uploaded.')
      void loadDocs()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const deleteDoc = async (id: number, name: string) => {
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return
    try {
      await apiRequest(`/org-files/${id}`, { method: 'DELETE' })
      setDocs(prev => prev.filter(d => d.FileID !== id))
      setNotice('Document removed.')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not delete document')
    }
  }

  const downloadDoc = async (id: number, name: string) => {
    try {
      const blob = await apiBlob(`/org-files/${id}/download`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = name; a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not download document')
    }
  }

  const previewDoc = async (id: number) => {
    try { const blob = await apiBlob(`/org-files/${id}/download`); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); window.setTimeout(() => URL.revokeObjectURL(url), 60000) }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Could not preview document') }
  }

  const exportCsv = (rows: any[], filename: string) => {
    if (!rows.length) { setNotice('No data to export.'); return }
    const cols = Object.keys(rows[0])
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [cols.map(q).join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = filename; a.click()
  }

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 80, color: '#9ca3af' }}>
      Loading organization…
    </div>
  )

  if (error || !org) return (
    <div style={{ padding: 32 }}>
      <button onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#3b82f6', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, marginBottom: 16 }}>
        <ArrowLeft size={15} /> Back to organizations
      </button>
      <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: 20, color: '#dc2626' }}>
        {error || 'Organization not found.'}
      </div>
    </div>
  )

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Building2 size={14} /> },
    { id: 'buildings', label: `Buildings (${buildings.length})`, icon: <Building2 size={14} /> },
    { id: 'users', label: 'Users', icon: <Users size={14} /> },
    { id: 'documents', label: 'Documents', icon: <FileText size={14} /> },
    { id: 'history', label: 'Activity & History', icon: <History size={14} /> },
  ]

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1100, margin: '0 auto' }}>
      {/* Back + header */}
      <button
        onClick={onBack}
        style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#3b82f6', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, marginBottom: 16 }}
      >
        <ArrowLeft size={15} /> Back to organizations
      </button>

      {notice && (
        <div role="status" style={{ background: notice.includes('failed') || notice.includes('Could') ? '#fef2f2' : '#f0fdf4', border: `1px solid ${notice.includes('failed') || notice.includes('Could') ? '#fecaca' : '#bbf7d0'}`, borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: notice.includes('failed') || notice.includes('Could') ? '#dc2626' : '#16a34a', display: 'flex', justifyContent: 'space-between' }}>
          {notice}
          <button onClick={() => setNotice('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}><X size={14} /></button>
        </div>
      )}

      {/* Profile header card */}
      <div style={{ background: '#fff', border: '1px solid #e3eaf5', borderRadius: 16, padding: '20px 24px', marginBottom: 20, boxShadow: '0 4px 16px #1c3f7508' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
            <div style={{ width: 54, height: 54, borderRadius: 14, background: 'linear-gradient(135deg,#3b82f6,#1d4ed8)', display: 'grid', placeItems: 'center', color: '#fff', fontSize: 22, fontWeight: 800, flexShrink: 0 }}>
              {(org.Name || 'O').charAt(0).toUpperCase()}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#1a3155' }}>{org.Name}</h1>
                {org.OrgCode && <code style={{ background: '#f1f5fb', border: '1px solid #dce6f5', borderRadius: 6, padding: '2px 8px', fontSize: 11, color: '#546080' }}>{org.OrgCode}</code>}
                {statusLabel(org.Status)}
              </div>
              <p style={{ margin: '5px 0 0', fontSize: 13, color: '#6b7280' }}>
                {[org.AddLine1, org.City, org.Country].filter(Boolean).join(', ')}
              </p>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#9ca3af' }}>
                {[org.Phone, org.Email].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isAdmin && (
              <button
                onClick={() => onEdit(org)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <Pencil size={14} /> Edit
              </button>
            )}
            <button
              onClick={() => exportCsv([org], `org-${orgId}.csv`)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: '#fff', color: '#374151', border: '1px solid #e5e7eb', borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Download size={14} /> Export
            </button>
          </div>
        </div>

        {/* Summary badges */}
        <div style={{ display: 'flex', gap: 16, marginTop: 16, flexWrap: 'wrap' }}>
          {[
            { label: 'Buildings', value: buildings.length },
            { label: 'Currency', value: org.Currency || '—' },
            { label: 'Subscription', value: org.SubscStatus || '—' },
            { label: 'Subscription end', value: org.EndDateSubsc?.slice(0, 10) || '—' },
          ].map(item => (
            <div key={item.label} style={{ background: '#f8fafc', border: '1px solid #e9eff7', borderRadius: 10, padding: '8px 14px' }}>
              <div style={{ fontSize: 10, color: '#8899aa', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase' }}>{item.label}</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#1e3a5f', marginTop: 2 }}>{item.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, background: '#fff', border: '1px solid #e3eaf5', borderRadius: 12, padding: 6 }}>
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 9,
              border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer',
              background: tab === t.id ? '#eff6ff' : 'transparent',
              color: tab === t.id ? '#2563eb' : '#6b7280',
            }}
          >
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{ background: '#fff', border: '1px solid #e3eaf5', borderRadius: 16, boxShadow: '0 4px 16px #1c3f7508' }}>

        {/* ── OVERVIEW ── */}
        {tab === 'overview' && (
          <div style={{ padding: 24, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 24 }}>
            <Section title="Basic information">
              <Row label="Name" value={org.Name} />
              <Row label="Code" value={org.OrgCode} />
              <Row label="Address 1" value={org.AddLine1} />
              <Row label="Address 2" value={org.AddLine2} />
              <Row label="City" value={org.City} />
              <Row label="Country" value={org.Country} />
              <Row label="Postal / PIN" value={org.Pin} />
              <Row label="Phone" value={org.Phone} />
              <Row label="Email" value={org.Email} />
              <Row label="Website" value={org.Website} />
              <Row label="Currency" value={org.Currency} />
              <Row label="Status" value={org.Status === 2 ? 'Archived' : org.Status === 0 ? 'Inactive' : 'Active'} />
              {org.Comments && <Row label="Comments" value={org.Comments} />}
            </Section>

            <Section title="Primary contact">
              <Row label="Name" value={org.pContactName} />
              <Row label="Email" value={org.pContactEmail} />
              <Row label="Phone" value={org.pContactPhone} />
            </Section>

            <Section title="Secondary contact">
              <Row label="Name" value={org.sContactName} />
              <Row label="Email" value={org.sContactEmail} />
              <Row label="Phone" value={org.sContactPhone} />
            </Section>

            <Section title="Subscription">
              <Row label="Duration (years)" value={String(org.NoOfSubsYears ?? '—')} />
              <Row label="Amount" value={org.SubAmount ? `${org.Currency || ''} ${org.SubAmount}` : undefined} />
              <Row label="Payment frequency" value={org.PayFreq} />
              <Row label="Start date" value={org.StartDateSubsc?.slice(0, 10)} />
              <Row label="End date" value={org.EndDateSubsc?.slice(0, 10)} />
              <Row label="Renewal date" value={org.SubscRenewDate?.slice(0, 10)} />
              <Row label="Status" value={org.SubscStatus} />
            </Section>
          </div>
        )}

        {/* ── BUILDINGS ── */}
        {tab === 'buildings' && (
          <div style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14, alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: '#6b7280' }}>{buildings.length} building{buildings.length !== 1 ? 's' : ''}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                {isAdmin && onCreateBuilding && <button onClick={() => onCreateBuilding(org)} style={outlineBtn}><Plus size={13} /> Create building</button>}
                <button onClick={() => void loadBuildings()} style={outlineBtn}><RefreshCw size={13} /> Refresh</button>
                <button onClick={() => exportCsv(buildings, `org-${orgId}-buildings.csv`)} style={outlineBtn}><Download size={13} /> Export</button>
              </div>
            </div>
            {buildings.length === 0
              ? <EmptyState icon={<Building2 size={28} />} message="No buildings linked to this organization." />
              : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc' }}>
                      {['ID', 'Name', 'Type', 'Status', 'Address'].map(h => (
                        <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: '#6b7280', borderBottom: '1px solid #e9eff7', textTransform: 'uppercase', letterSpacing: '.04em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {buildings.map(b => (
                      <tr key={b.BuildingID} style={{ borderBottom: '1px solid #f4f7fb' }}>
                        <td style={tdCls}>{b.BuildingID}</td>
                        <td style={{ ...tdCls, fontWeight: 600 }}>{b.BuildingName}</td>
                        <td style={tdCls}>{b.BLType === 2 ? 'Commercial' : 'Residential'}</td>
                        <td style={tdCls}>{b.Status === 0 ? 'Inactive' : 'Active'}</td>
                        <td style={tdCls}>{b.Address1 || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
          </div>
        )}

        {/* ── USERS ── */}
        {tab === 'users' && (
          <div style={{ padding: 20 }}>
            {!hasPermission('users.view')
              ? <EmptyState icon={<Users size={28} />} message="You don't have permission to view users." />
              : users.length === 0
                ? <EmptyState icon={<Users size={28} />} message="No users found." />
                : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: '#f8fafc' }}>
                        {['Name', 'Email', 'Roles', 'Status'].map(h => (
                          <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: '#6b7280', borderBottom: '1px solid #e9eff7', textTransform: 'uppercase', letterSpacing: '.04em' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {users.map(u => (
                        <tr key={u.id} style={{ borderBottom: '1px solid #f4f7fb' }}>
                          <td style={{ ...tdCls, fontWeight: 600 }}>{u.display_name || u.email}</td>
                          <td style={tdCls}>{u.email}</td>
                          <td style={tdCls}>{(u.roles || []).join(', ') || '—'}</td>
                          <td style={tdCls}><span style={badgeStyle(u.is_active ? '#22c55e' : '#ef4444')}>{u.is_active ? 'Active' : 'Inactive'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
          </div>
        )}

        {/* ── DOCUMENTS ── */}
        {tab === 'documents' && (
          <div style={{ padding: 20 }}>
            {/* Upload form */}
            <div style={{ background: '#f8fafc', border: '1px solid #e9eff7', borderRadius: 12, padding: 16, marginBottom: 16 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: '#374151' }}>Upload document</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span className={labelCls}>Title</span>
                  <input className={inputCls} value={docTitle} onChange={e => setDocTitle(e.target.value)} placeholder="Document title (optional)" />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span className={labelCls}>File</span>
                  <input type="file" className={inputCls} onChange={e => setDocFile(e.target.files?.[0] ?? null)} />
                </label>
                <button
                  onClick={uploadDoc}
                  disabled={uploading || !docFile}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', background: uploading ? '#93c5fd' : '#3b82f6', color: '#fff', border: 'none', borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  <Upload size={14} /> {uploading ? 'Uploading…' : 'Upload'}
                </button>
              </div>
            </div>

            {docs.length === 0
              ? <EmptyState icon={<FileText size={28} />} message="No documents uploaded for this organization." />
              : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc' }}>
                      {['File name', 'Title', 'Uploaded', 'Actions'].map(h => (
                        <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: '#6b7280', borderBottom: '1px solid #e9eff7', textTransform: 'uppercase', letterSpacing: '.04em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map(d => (
                      <tr key={d.FileID} style={{ borderBottom: '1px solid #f4f7fb' }}>
                        <td style={{ ...tdCls, fontWeight: 600 }}>{d.FileName}</td>
                        <td style={tdCls}>{d.Title || '—'}</td>
                        <td style={tdCls}>{d.CreatedAt?.slice(0, 10) || '—'}</td>
                        <td style={{ ...tdCls, whiteSpace: 'nowrap' }}>
                          <button onClick={() => void previewDoc(d.FileID)} style={actionBtn} title="View" aria-label="View"><Eye size={14} /></button>
                          <button onClick={() => void downloadDoc(d.FileID, d.FileName)} style={actionBtn}><Download size={12} /> Download</button>
                          {isAdmin && <button title="Delete" aria-label="Delete" onClick={() => void deleteDoc(d.FileID, d.FileName)} style={{ ...actionBtn, color: '#dc2626', borderColor: '#fee2e2' }}><Trash2 size={14} /></button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
          </div>
        )}

        {/* ── HISTORY ── */}
        {tab === 'history' && (
          <div style={{ padding: 20 }}>
            {!hasPermission('organizations.history')
              ? <EmptyState icon={<History size={28} />} message="You don't have permission to view organization history." />
              : activity.length === 0
                ? <EmptyState icon={<History size={28} />} message="No activity recorded for this organization yet." />
                : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {activity.map(a => (
                      <div key={a.ActivityID} style={{ display: 'flex', gap: 14, padding: '12px 0', borderBottom: '1px solid #f4f7fb', alignItems: 'flex-start' }}>
                        <div style={{ width: 36, height: 36, borderRadius: 10, background: '#eff6ff', display: 'grid', placeItems: 'center', color: '#3b82f6', flexShrink: 0, fontSize: 14 }}>
                          {a.Action === 'create' ? '➕' : a.Action === 'update' ? '✏️' : a.Action === 'delete' ? '🗑' : '📋'}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: '#1e3a5f' }}>{a.Action.replace(/_/g, ' ')}</span>
                            <span style={{ fontSize: 11, color: '#9ca3af' }}>by {a.ActorEmail}</span>
                            <span style={{ fontSize: 11, color: '#9ca3af' }}>{a.CreatedAt?.slice(0, 16).replace('T', ' ')}</span>
                          </div>
                          {a.Changes && typeof a.Changes === 'object' && (
                            <details style={{ marginTop: 4 }}>
                              <summary style={{ fontSize: 11, color: '#6b7280', cursor: 'pointer' }}>View details</summary>
                              <pre style={{ margin: '6px 0 0', fontSize: 10, background: '#f8fafc', borderRadius: 6, padding: 8, overflow: 'auto', maxHeight: 120, color: '#374151' }}>
                                {JSON.stringify(a.Changes, null, 2)}
                              </pre>
                            </details>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ── Helpers ── */
const tdCls: React.CSSProperties = { padding: '10px 12px', color: '#374151', verticalAlign: 'middle' }
const outlineBtn: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 9, fontSize: 12, fontWeight: 600, cursor: 'pointer', color: '#374151' }
const actionBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', border: '1px solid #e5e7eb', borderRadius: 7, fontSize: 11, background: '#fff', cursor: 'pointer', color: '#374151', marginRight: 6, fontWeight: 600 }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ background: '#f8fafc', borderRadius: 12, padding: 16, border: '1px solid #e9eff7' }}>
      <h3 style={{ margin: '0 0 12px', fontSize: 12, fontWeight: 800, color: '#374151', textTransform: 'uppercase', letterSpacing: '.06em' }}>{title}</h3>
      <div style={{ display: 'grid', gap: 6 }}>{children}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null
  return (
    <div style={{ display: 'flex', gap: 8, fontSize: 12 }}>
      <span style={{ color: '#9ca3af', minWidth: 110, flexShrink: 0 }}>{label}</span>
      <span style={{ color: '#1e3a5f', fontWeight: 500 }}>{value}</span>
    </div>
  )
}

function EmptyState({ icon, message }: { icon: React.ReactNode; message: string }) {
  return (
    <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
      <span style={{ opacity: 0.4 }}>{icon}</span>
      <span style={{ fontSize: 13 }}>{message}</span>
    </div>
  )
}
