import React, { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Building2, Download, Eye, FileText, History, Pencil, Plus, RefreshCw, Trash2, Upload, Users, X } from 'lucide-react'
import { apiRequest, apiUpload, apiBlob } from '../lib/api'
import { PageHeader, Status } from '../shared'
import { AuthUser } from './MasterSetupPages'
import '../styles/org-profile.css'
import { confirmDialog, promptDialog } from '../lib/dialog'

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
  if (s === 2) return <span className="badge amber">Archived</span>
  return activeStatus(s !== 0)
}
// Active/Inactive pill in the shared Buildings-theme style; inactive gets a red tint via .org-inactive.
function activeStatus(active: boolean) {
  return active ? <Status>Active</Status> : <span className="org-inactive"><Status>Inactive</Status></span>
}

function Field({ label, value, onChange, type = 'text', disabled, options, wide }: {
  label: string; value?: string | number | null; onChange?: (v: string) => void
  type?: string; disabled?: boolean; options?: [string | number, string][]; wide?: boolean
}) {
  return (
    <label className={`bm-field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      {options
        ? <select value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        : <input type={type} value={value ?? ''} disabled={disabled} readOnly={!onChange} onChange={e => onChange?.(e.target.value)} />}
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
    if (!(await confirmDialog(`Delete "${name}"? This cannot be undone.`))) return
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

  const header = <PageHeader title="Organization profile" subtitle="View the organization's details, buildings, users, documents and activity." />

  if (loading) return (
    <div className="page-stack bm-root org-profile">
      {header}
      <div className="bm-message" style={{ background: '#f1f6fd', color: '#475569' }}>Loading organization…</div>
    </div>
  )

  if (error || !org) return (
    <div className="page-stack bm-root org-profile">
      {header}
      <div className="bm-actions">
        <button className="secondary-btn" onClick={onBack}><ArrowLeft size={15} /> Back to organizations</button>
      </div>
      <div className="bm-message">{error || 'Organization not found.'}</div>
    </div>
  )

  const noticeIsError = notice.includes('failed') || notice.includes('Could')

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Building2 size={14} /> },
    { id: 'buildings', label: `Buildings (${buildings.length})`, icon: <Building2 size={14} /> },
    { id: 'users', label: 'Users', icon: <Users size={14} /> },
    { id: 'documents', label: 'Documents', icon: <FileText size={14} /> },
    { id: 'history', label: 'Activity & History', icon: <History size={14} /> },
  ]

  return (
    <div className="page-stack bm-root org-profile">
      {header}

      {notice && (
        <div role="status" className={`bm-message ${noticeIsError ? '' : 'success'}`}>
          {notice}
          <button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      {/* Profile summary (same layout as the Buildings 'Building profile' section) */}
      <Section title="Organization profile" icon={<Building2 />} note="Organization summary, subscription and shortcuts to related records.">
        <div className="bm-profile-header">
          <div>
            <h2>
              {org.Name}
              {org.OrgCode && <code className="org-code">{org.OrgCode}</code>}
              {statusLabel(org.Status)}
            </h2>
            <p>{[org.AddLine1, org.City, org.Country].filter(Boolean).join(', ') || 'No address recorded'}</p>
            {(org.Phone || org.Email) && <p>{[org.Phone, org.Email].filter(Boolean).join(' · ')}</p>}
          </div>
          <div className="bm-actions">
            <button className="secondary-btn" onClick={onBack}><ArrowLeft size={15} /> Back to organizations</button>
            <button className="secondary-btn" onClick={() => exportCsv([org], `org-${orgId}.csv`)}><Download size={15} /> Export</button>
            {isAdmin && <button className="primary-btn" onClick={() => onEdit(org)}><Pencil size={15} /> Edit organization</button>}
          </div>
        </div>

        <div className="org-summary">
          {[
            { label: 'Buildings', value: buildings.length },
            { label: 'Currency', value: org.Currency || '—' },
            { label: 'Subscription', value: org.SubscStatus || '—' },
            { label: 'Subscription end', value: org.EndDateSubsc?.slice(0, 10) || '—' },
          ].map(item => (
            <div key={item.label}><span>{item.label}</span><b>{item.value}</b></div>
          ))}
        </div>
      </Section>

      <div className="bm-editor-card">
        <div className="bm-tabbar">
          <div className="bm-tabs">
            {tabs.map(t => (
              <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
                {t.icon}{t.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── OVERVIEW ── */}
        {tab === 'overview' && (
          <div className="bm-form-grid">
            <Section title="Basic information" note="Identity, address and contact details.">
              <div className="bm-fields">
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
              {org.Comments && <Row label="Comments" value={org.Comments} wide />}
              </div>
            </Section>

            <Section title="Primary contact" icon={<Users />} note="Main person to contact for this organization.">
              <div className="bm-fields">
              <Row label="Name" value={org.pContactName} />
              <Row label="Email" value={org.pContactEmail} />
              <Row label="Phone" value={org.pContactPhone} />
              </div>
            </Section>

            <Section title="Secondary contact" icon={<Users />} note="Alternate contact for this organization.">
              <div className="bm-fields">
              <Row label="Name" value={org.sContactName} />
              <Row label="Email" value={org.sContactEmail} />
              <Row label="Phone" value={org.sContactPhone} />
              </div>
            </Section>

            <Section title="Subscription" icon={<History />} note="Subscription term, amount and renewal dates.">
              <div className="bm-fields">
              <Row label="Duration (years)" value={String(org.NoOfSubsYears ?? '—')} />
              <Row label="Amount" value={org.SubAmount ? `${org.Currency || ''} ${org.SubAmount}` : undefined} />
              <Row label="Payment frequency" value={org.PayFreq} />
              <Row label="Start date" value={org.StartDateSubsc?.slice(0, 10)} />
              <Row label="End date" value={org.EndDateSubsc?.slice(0, 10)} />
              <Row label="Renewal date" value={org.SubscRenewDate?.slice(0, 10)} />
              <Row label="Status" value={org.SubscStatus} />
              </div>
            </Section>
          </div>
        )}

        {/* ── BUILDINGS ── */}
        {tab === 'buildings' && (
          <div className="bm-form-grid">
            <Section title="Buildings" note={`${buildings.length} building${buildings.length !== 1 ? 's' : ''} linked to this organization.`}>
              <div className="bm-section-bar">
                <button className="secondary-btn" onClick={() => void loadBuildings()}><RefreshCw size={15} /> Refresh</button>
                <button className="secondary-btn" onClick={() => exportCsv(buildings, `org-${orgId}-buildings.csv`)}><Download size={15} /> Export</button>
                {isAdmin && onCreateBuilding && <button className="primary-btn" onClick={() => onCreateBuilding(org)}><Plus size={15} /> Create building</button>}
              </div>
              {buildings.length === 0
                ? <EmptyState icon={<Building2 size={18} />} message="No buildings linked to this organization." />
                : (
                  <div className="bm-table-scroll">
                    <table>
                      <thead>
                        <tr>{['ID', 'Name', 'Type', 'Status', 'Address'].map(h => <th key={h}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {buildings.map(b => (
                          <tr key={b.BuildingID}>
                            <td>{b.BuildingID}</td>
                            <td className="strong">{b.BuildingName}</td>
                            <td><span className={`badge ${b.BLType === 2 ? 'amber' : 'blue'}`}>{b.BLType === 2 ? 'Commercial' : 'Residential'}</span></td>
                            <td>{activeStatus(b.Status !== 0)}</td>
                            <td>{b.Address1 || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </Section>
          </div>
        )}

        {/* ── USERS ── */}
        {tab === 'users' && (
          <div className="bm-form-grid">
            <Section title="Users" icon={<Users />} note="People who belong to this organization.">
              {!hasPermission('users.view')
                ? <EmptyState icon={<Users size={18} />} message="You don't have permission to view users." />
                : users.length === 0
                  ? <EmptyState icon={<Users size={18} />} message="No users found." />
                  : (
                    <div className="bm-table-scroll">
                      <table>
                        <thead>
                          <tr>{['Name', 'Email', 'Roles', 'Status'].map(h => <th key={h}>{h}</th>)}</tr>
                        </thead>
                        <tbody>
                          {users.map(u => (
                            <tr key={u.id}>
                              <td className="strong">{u.display_name || u.email}</td>
                              <td>{u.email}</td>
                              <td>{(u.roles || []).join(', ') || '—'}</td>
                              <td>{activeStatus(!!u.is_active)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
            </Section>
          </div>
        )}

        {/* ── DOCUMENTS ── */}
        {tab === 'documents' && (
          <div className="bm-form-grid">
            <Section title="Documents" icon={<FileText />} note="Upload and manage documents for this organization.">
              <div className="org-upload">
                <label className="bm-field">
                  <span>Title</span>
                  <input value={docTitle} onChange={e => setDocTitle(e.target.value)} placeholder="Document title (optional)" />
                </label>
                <label className="bm-field">
                  <span>File</span>
                  <input type="file" onChange={e => setDocFile(e.target.files?.[0] ?? null)} />
                </label>
                <button className="primary-btn" onClick={uploadDoc} disabled={uploading || !docFile}>
                  <Upload size={15} /> {uploading ? 'Uploading…' : 'Upload'}
                </button>
              </div>

              {docs.length === 0
                ? <EmptyState icon={<FileText size={18} />} message="No documents uploaded for this organization." />
                : (
                  <div className="bm-table-scroll">
                    <table>
                      <thead>
                        <tr>{['File name', 'Title', 'Uploaded', 'Actions'].map(h => <th key={h}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {docs.map(d => (
                          <tr key={d.FileID}>
                            <td className="strong">{d.FileName}</td>
                            <td>{d.Title || '—'}</td>
                            <td>{d.CreatedAt?.slice(0, 10) || '—'}</td>
                            <td>
                              <div className="org-row-actions">
                                <button className="secondary-btn" onClick={() => void previewDoc(d.FileID)} title="View" aria-label="View"><Eye size={14} /></button>
                                <button className="secondary-btn" onClick={() => void downloadDoc(d.FileID, d.FileName)}><Download size={14} /> Download</button>
                                {isAdmin && <button className="secondary-btn danger" title="Delete" aria-label="Delete" onClick={() => void deleteDoc(d.FileID, d.FileName)}><Trash2 size={14} /></button>}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </Section>
          </div>
        )}

        {/* ── HISTORY ── */}
        {tab === 'history' && (
          <div className="bm-form-grid">
            <Section title="Activity & History" icon={<History />} note="Changes made to this organization.">
              {!hasPermission('organizations.history')
                ? <EmptyState icon={<History size={18} />} message="You don't have permission to view organization history." />
                : activity.length === 0
                  ? <EmptyState icon={<History size={18} />} message="No activity recorded for this organization yet." />
                  : (
                    <div className="org-activity">
                      {activity.map(a => (
                        <div key={a.ActivityID}>
                          <span>{a.Action === 'create' ? '➕' : a.Action === 'update' ? '✏️' : a.Action === 'delete' ? '🗑' : '📋'}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="org-activity-meta">
                              <b>{a.Action.replace(/_/g, ' ')}</b>
                              <span>by {a.ActorEmail}</span>
                              <span>{a.CreatedAt?.slice(0, 16).replace('T', ' ')}</span>
                            </div>
                            {a.Changes && typeof a.Changes === 'object' && (
                              <details>
                                <summary>View details</summary>
                                <pre>{JSON.stringify(a.Changes, null, 2)}</pre>
                              </details>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
            </Section>
          </div>
        )}
      </div>
    </div>
  )
}

/* ── Helpers ── */
function Section({ title, icon = <Building2 />, note, children }: { title: string; icon?: React.ReactNode; note?: string; children: React.ReactNode }) {
  return (
    <section className="bm-section">
      <header><span>{icon}</span><div><h3>{title}</h3>{note && <p>{note}</p>}</div></header>
      {children}
    </section>
  )
}

// Read-only key/value shown as a disabled input (same as the Buildings Overview tab). Empty values are hidden.
function Row({ label, value, wide }: { label: string; value?: string | null; wide?: boolean }) {
  if (!value) return null
  return <Field label={label} value={value} disabled wide={wide} />
}

function EmptyState({ icon, message }: { icon: React.ReactNode; message: string }) {
  return (
    <div className="bm-message org-empty" style={{ background: '#f1f6fd', color: '#475569' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{icon}{message}</span>
    </div>
  )
}
