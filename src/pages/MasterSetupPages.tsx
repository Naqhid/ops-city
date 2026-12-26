import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, Pencil, Plus, Trash2, Users, X, ChevronDown, RefreshCw, Building2, MapPin, UserRound, CalendarClock, FileText, ShieldCheck, KeyRound, Lock } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { DataTable, PageHeader, Status, TableWrap, TableHead, Th } from '../shared'
import '../styles/master-setup.css'
import { confirmDialog, promptDialog } from '../lib/dialog'

export type AuthUser = { id: number | string; email: string; username: string; name: string; role: string; roles?: string[]; organizationId?: number | null; organizationName?: string | null; permissions?: string[] }

type Org = { OrganizationID: number; Name: string; OrgCode?: string; City?: string; Country?: string; Phone?: string; Email?: string; Status?: number; Currency?: string; PayFreq?: string; AddLine1?: string; AddLine2?: string; Pin?: string; Website?: string; pContactName?: string; pContactEmail?: string; pContactPhone?: string; NoOfSubsYears?: number; SubAmount?: number; StartDateSubsc?: string; EndDateSubsc?: string; SubscRenewDate?: string; SubscStatus?: string; ArchiveReason?: string; Comments?: string }
type Role = { id: number; name: string; description: string | null; is_system: number; is_active: number; assigned_users?: number; permission_count?: number; last_updated_at?: string | null; last_updated_by?: string | null }
type User = { id: number; email: string; username: string; display_name: string | null; role: string; roles: string[]; organization_id: number | null; is_active: number }

// Subscription dates: renewal defaults to the day after the subscription ends.
const ymd = (v?: string) => (v ?? '').slice(0, 10)
const dayAfter = (date: string) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }
const subscDateError = (f: Partial<Org>) => {
  const start = ymd(f.StartDateSubsc), end = ymd(f.EndDateSubsc)
  return start && end && end < start ? 'Subscription end must be on or after the start date.' : ''
}
// Applies a start/end change and recalculates the renewal date, unless the user typed their own renewal date.
function withSubscDates(f: Partial<Org>, patch: Partial<Org>): Partial<Org> {
  const next = { ...f, ...patch }
  const start = ymd(next.StartDateSubsc), end = ymd(next.EndDateSubsc)
  const renew = ymd(f.SubscRenewDate), oldEnd = ymd(f.EndDateSubsc)
  const wasAuto = !renew || renew === oldEnd || (!!oldEnd && renew === dayAfter(oldEnd))
  if (start && end && end >= start && wasAuto) next.SubscRenewDate = dayAfter(end)
  return next
}

// Country list with codes and default currencies
const COUNTRIES: { name: string; code: string; currency: string }[] = [
  { name: 'India',                   code: 'IND', currency: 'INR' },
  { name: 'Qatar',                   code: 'QAT', currency: 'QAR' },
  { name: 'United Arab Emirates',    code: 'UAE', currency: 'AED' },
  { name: 'Kuwait',                  code: 'KWT', currency: 'KWD' },
  { name: 'Saudi Arabia',            code: 'SUA', currency: 'SAR' },
  { name: 'Bahrain',                 code: 'BHN', currency: 'BHD' },
  { name: 'Oman',                    code: 'OMN', currency: 'OMR' },
  { name: 'United States of America',code: 'USA', currency: 'USD' },
  { name: 'Singapore',               code: 'SGN', currency: 'SGD' },
  { name: 'Australia',               code: 'AUS', currency: 'AUD' },
]

const master = {
  listPaged: <T,>(r: string, params: Record<string, string | number>) => {
    const qs = Object.entries(params).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
    return apiRequest<{ data: T[]; total: number; page: number; limit: number; totalPages: number }>(`/master/${r}${qs ? `?${qs}` : ''}`)
  },
  list: <T,>(r: string) => apiRequest<{ data: T[] }>(`/master/${r}`).then(x => x.data),
  save: (r: string, id: number | null, body: unknown) => apiRequest(`/master/${r}${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) }),
  remove: (r: string, id: number) => apiRequest(`/master/${r}/${id}`, { method: 'DELETE' }),
}

function useList<T>(resource: string) {
  const [rows, setRows] = useState<T[]>([]); const [error, setError] = useState(''); const [loading, setLoading] = useState(true)
  const reload = useCallback(() => { setLoading(true); master.list<T>(resource).then(r => { setRows(r); setError('') }).catch(e => setError(e.message)).finally(() => setLoading(false)) }, [resource])
  useEffect(reload, [reload])
  return { rows, error, setError, loading, reload }
}

function Modal({ title, onClose, onSave, saving, error, children, disabled = false, wide = false }: { title: string; onClose: () => void; onSave: () => void; saving: boolean; error: string; children: React.ReactNode; disabled?: boolean; wide?: boolean }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className={`modal ms-modal${wide ? ' ms-modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-head"><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Close"><X size={20} /></button></div>
      <div className="modal-body ms-modal-body">{error && <div role="alert" className="bm-message">{error}</div>}{children}</div>
      <div className="modal-foot"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button type="button" className="primary-btn" onClick={onSave} disabled={saving || disabled}>{saving ? 'Saving…' : 'Save'}</button></div>
    </div></div>
}
function Input({ label, value, onChange, type = 'text', disabled = false, required = false, hint }: { label: string; value: string | number | null | undefined; onChange?: (v: string) => void; type?: string; disabled?: boolean; required?: boolean; hint?: string }) {
  return <label className="bm-field">
    <span>{required && <i>*</i>}{label}</span>
    <input type={type} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)} />
    {hint && <small className="ms-hint">{hint}</small>}
  </label>
}
function Select({ label, value, onChange, options, disabled = false }: { label: string; value: string | number | null | undefined; onChange: (v: string) => void; options: [string | number, string][]; disabled?: boolean }) {
  return <label className="bm-field">
    <span>{label}</span>
    <select value={value ?? ''} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  </label>
}

// Buildings-theme section card: icon + title + note header, optional header action, optional 3-column field grid
function FormSection({ title, hint, action, grid = false, icon, children }: { title: string; hint?: string; action?: React.ReactNode; grid?: boolean; icon?: React.ReactNode; children: React.ReactNode }) {
  return <section className="bm-section">
    <header>
      {icon && <span>{icon}</span>}
      <div><h3>{title}</h3>{hint && <p>{hint}</p>}</div>
      {action && <div className="ms-section-action">{action}</div>}
    </header>
    {grid ? <div className="bm-fields">{children}</div> : children}
  </section>
}
// Toggle pill used for roles and permissions
function Chip({ on, label, onClick, disabled = false }: { on: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return <label className={`ms-chip${on ? ' on' : ''}${disabled ? ' disabled' : ''}`}>
    <input type="checkbox" checked={on} disabled={disabled} onChange={onClick} />
    {label}
  </label>
}

// Searchable country dropdown
function CountrySelect({ label, value, onChange, required }: { label: string; value: string | undefined; onChange: (country: string, currency: string) => void; required?: boolean }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const filtered = COUNTRIES.filter(c => c.name.toLowerCase().includes(q.toLowerCase()))
  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])
  const selected = COUNTRIES.find(c => c.name === value)
  return <div ref={ref} className="bm-field ms-country">
    <span>{required && <i>*</i>}{label}</span>
    <button type="button" className="ms-country-btn" onClick={() => { setOpen(o => !o); setQ('') }}>
      <span className={selected ? undefined : 'placeholder'}>{selected ? selected.name : 'Select country…'}</span>
      <ChevronDown size={15} />
    </button>
    {open && <div className="ms-country-menu">
      <div className="ms-country-search">
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search country…" />
      </div>
      <div className="ms-country-list">
        {filtered.length === 0 && <p>No countries found</p>}
        {filtered.map(c => <button key={c.name} type="button" className={c.name === value ? 'active' : undefined}
          onClick={() => { onChange(c.name, c.currency); setOpen(false); setQ('') }}>
          <span>{c.name}</span>
          <small>{c.code}</small>
        </button>)}
      </div>
    </div>}
  </div>
}

// Confirmation/prompt dialog — replaces browser confirm/prompt
function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, withInput, inputLabel, inputRequired, onConfirm, onCancel }: {
  title: string; message: string; confirmLabel?: string; danger?: boolean;
  withInput?: boolean; inputLabel?: string; inputRequired?: boolean;
  onConfirm: (value?: string) => void; onCancel: () => void
}) {
  const [value, setValue] = useState('')
  const disabled = !!(withInput && inputRequired && !value.trim())
  return <div className="modal-backdrop" role="presentation">
    <div className="modal ms-modal-sm" role="dialog" aria-modal="true">
      <div className="modal-head"><h2>{title}</h2><button type="button" onClick={onCancel} aria-label="Close"><X size={20} /></button></div>
      <div className="modal-body ms-modal-body">
        <p className="ms-dialog-text">{message}</p>
        {withInput && <Input label={inputLabel ?? 'Reason'} required={inputRequired} value={value} onChange={setValue} />}
      </div>
      <div className="modal-foot">
        <button type="button" className="secondary-btn" onClick={onCancel}>Cancel</button>
        <button type="button" className={danger ? 'danger-btn' : 'primary-btn'} disabled={disabled} onClick={() => onConfirm(withInput ? value : undefined)}>{confirmLabel}</button>
      </div>
    </div>
  </div>
}

// Head: page title goes to the top bar (PageHeader); only the add action renders in the page
const Head = ({ title, onAdd, addLabel }: { title: string; onAdd?: () => void; addLabel: string }) =>
  <PageHeader title={title} action={onAdd ? <button className="primary-btn" onClick={onAdd}><Plus size={17} /> {addLabel}</button> : undefined} />

// PageActions: shows only the action button — title is already in the breadcrumb
const PageActions = ({ onAdd, addLabel }: { onAdd?: () => void; addLabel: string }) =>
  onAdd ? <div className="flex flex-wrap items-center justify-end gap-3 p-4">
    <button className="primary-btn" onClick={onAdd}><Plus size={17} /> {addLabel}</button>
  </div> : null
function useSave(resource: string, close: () => void, reload: () => void, onSuccess?: (message: string) => void) {
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const run = async (id: number | null, body: unknown) => { setSaving(true); setError(''); try { await master.save(resource, id, body); close(); reload(); onSuccess?.(`${resource.slice(0, -1)} saved successfully.`) } catch (e) { setError(e instanceof Error ? e.message : 'Could not save') } finally { setSaving(false) } }
  return { saving, error, run }
}
async function confirmDelete(resource: string, id: number, what: string, setError: (m: string) => void, reload: () => void) {
  const consequence = resource === 'organizations'
    ? 'The organization and its remaining history will be permanently removed. This is allowed only when it has no dependent records.'
    : resource === 'roles'
      ? 'The role will be permanently removed. Reassign every user first; audit history will remain.'
      : 'This record will be permanently removed. Related records may prevent deletion.'
  if (!(await confirmDialog(`Permanently delete ${what}? ${consequence}`))) return
  void master.remove(resource, id).then(reload).catch(e => setError(e instanceof Error ? e.message : 'Could not delete'))
}

/* ---------------- Organizations ---------------- */
export function OrganizationsPage({ currentUser, onViewProfile, onAddNew, onEdit, editRequested, onEditRequestHandled }: { currentUser: AuthUser | null; onViewProfile?: (id: number) => void; onAddNew?: () => void; onEdit?: (org: Org) => void; editRequested?: Partial<Org> | null; onEditRequestHandled?: () => void }) {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin') === true
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const showArchived = false
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [rows, setRows] = useState<Org[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [archiveTarget, setArchiveTarget] = useState<Org | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Org | null>(null)
  // legacy edit-request passthrough (kept for org-profile → edit flow)
  useEffect(() => { if (editRequested) { onEdit?.(editRequested as Org); onEditRequestHandled?.() } }, [editRequested, onEditRequestHandled])

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1) }, 350)
    return () => clearTimeout(t)
  }, [search])

  // reset page when archived filter changes

  const reload = useCallback(() => {
    setLoading(true)
    master.listPaged<Org>('organizations', { q: debouncedSearch, page, limit, ...(!showArchived ? { excludeArchived: 1 } : {}) })
      .then(r => { setRows(r.data); setTotal(r.total); setTotalPages(r.totalPages); setError('') })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [debouncedSearch, page, limit, showArchived])
  useEffect(reload, [reload])

  const doArchive = async (org: Org, reason?: string) => {
    const nextStatus = org.Status === 2 ? 1 : 2
    const label = nextStatus === 2 ? 'archive' : 'restore'
    try {
      await master.save('organizations', org.OrganizationID, { Status: nextStatus, ArchiveReason: reason ?? '' })
      setNotice(`${org.Name} ${label}d successfully.`); setArchiveTarget(null); reload()
    } catch (e) { setError(e instanceof Error ? e.message : `Could not ${label} organization`) }
  }

  const doDelete = async (org: Org) => {
    try {
      await master.remove('organizations', org.OrganizationID)
      setNotice(`${org.Name} deleted.`); setDeleteTarget(null); reload()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete organization') }
  }

  return <div className="page-stack bm-root">
    <PageHeader title="Manage Organizations" subtitle="Manage organizations, their contacts, addresses and subscriptions." />
    <div className="panel">
    {error && <div role="alert" className="bm-message">{error}</div>}
    {notice && <div role="status" className="bm-message ms-notice">{notice}</div>}
    <div className="flex flex-wrap items-center gap-3 p-4">
      <label className="search" style={{ flex: '1 1 260px' }}>
        <input aria-label="Search organizations" placeholder="Search code, name, address, city, country, phone, or email" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      <button className="secondary-btn" onClick={reload}><RefreshCw size={15} /> Refresh</button>
      {isAdmin && onAddNew && <button className="primary-btn" onClick={onAddNew}><Plus size={17} /> New Organization</button>}
    </div>
    <DataTable data={rows.map(o => ({ ...o, cityCountry: [o.City, o.Country].filter(Boolean).join(' / '), phoneEmail: [o.Phone, o.Email].filter(Boolean).join(' / '), statusLabel: o.Status === 2 ? 'Archived' : o.Status === 0 ? 'Inactive' : 'Active' }))} columns={[{key:'OrgCode',label:'Code',render:(v,o)=>onViewProfile ? <button className="bm-link" onClick={() => onViewProfile(o.OrganizationID)}>{v || '—'}</button> : (v || '—')},{key:'Name',label:'Name',render:v=><b>{v}</b>},{key:'AddLine1',label:'Address'},{key:'cityCountry',label:'City / Country'},{key:'phoneEmail',label:'Phone / Email'},{key:'Currency',label:'Currency'},{key:'EndDateSubsc',label:'Subscription end',render:v=>v?.slice(0,10) ?? '—'},{key:'statusLabel',label:'Status',render:v=><span className={v === 'Active' ? undefined : 'ms-off'}><Status>{v}</Status></span>},{key:'actions',label:'Actions',sortable:false,render:(_,o)=><div className="bm-row-actions">{onViewProfile && <button title="View" aria-label="View" onClick={() => onViewProfile(o.OrganizationID)}><Eye size={14}/></button>}{isAdmin && <><button title="Edit" aria-label="Edit" onClick={() => onEdit?.(o)}><Pencil size={14}/></button><button className="ms-danger" title="Delete" aria-label="Delete" onClick={() => setDeleteTarget(o)}><Trash2 size={14}/></button></>}</div>}] }
      pageSize={limit}
      onPageSizeChange={v => { setLimit(v); setPage(1) }}
      searchable={false}
      emptyMessage={loading ? 'Loading organizations…' : 'No organizations match your search.'} />
    {totalPages > 1 && (
      <div className="ms-pager">
        <button className="pagination-btn" disabled={page === 1} onClick={() => setPage(1)}>«</button>
        <button className="pagination-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>‹ Prev</button>
        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
          let p: number
          if (totalPages <= 5) p = i + 1
          else if (page <= 3) p = i + 1
          else if (page >= totalPages - 2) p = totalPages - 4 + i
          else p = page - 2 + i
          return <button key={p} className={`pagination-btn${page === p ? ' active' : ''}`} onClick={() => setPage(p)}>{p}</button>
        })}
        <button className="pagination-btn" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>Next ›</button>
        <button className="pagination-btn" disabled={page === totalPages} onClick={() => setPage(totalPages)}>»</button>
      </div>
    )}
  </div>
  {archiveTarget && (archiveTarget.Status === 2
    ? <ConfirmDialog title={`Restore ${archiveTarget.Name}`} message={`This will restore "${archiveTarget.Name}" to Active status.`} confirmLabel="Restore" onCancel={() => setArchiveTarget(null)} onConfirm={() => void doArchive(archiveTarget)} />
    : <ConfirmDialog title={`Archive ${archiveTarget.Name}`} message="Archiving will mark this organization as inactive. Enter a reason to continue." confirmLabel="Archive" danger withInput inputLabel="Reason for archiving" inputRequired onCancel={() => setArchiveTarget(null)} onConfirm={reason => void doArchive(archiveTarget, reason)} />
  )}
  {deleteTarget && <ConfirmDialog title={`Delete ${deleteTarget.Name}`}
    message={`Permanently delete "${deleteTarget.Name}"? This is irreversible and only allowed when no dependent records exist.`}
    confirmLabel="Delete permanently" danger onCancel={() => setDeleteTarget(null)} onConfirm={() => void doDelete(deleteTarget)} />}
  </div>
}

/* ---------------- New Organization Page ---------------- */
export function OrganizationNewPage({ currentUser, onBack, onSaved }: { currentUser: AuthUser | null; onBack: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Partial<Org>>({ Status: 1, SubscStatus: 'Active' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof Org) => (v: string) => setForm(f => ({ ...f, [k]: v }))
  const isValid = !!(form.Name?.trim() && form.AddLine1?.trim() && form.City?.trim() && form.Country?.trim() && form.Currency?.trim() && form.Phone?.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.Email || '') && !subscDateError(form))

  const handleSave = async () => {
    setSaving(true); setError('')
    try { await master.save('organizations', null, form); onSaved() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save') }
    finally { setSaving(false) }
  }

  return <div className="page-stack bm-root">
    <PageHeader title="New Organization" subtitle="Create an organization with its address, primary contact and subscription details." />
    <div className="bm-editor-card">
      <div className="ms-editor-top"><div className="bm-actions"><button className="secondary-btn" onClick={onBack}>← Back to Organizations</button></div></div>
      {error && <div role="alert" className="bm-message">{error}</div>}
      <OrgFormSections form={form} setForm={setForm} set={set}
        codeHint={`Auto-generated on save (e.g. CA${COUNTRIES.find(c => c.name === form.Country)?.code ?? 'QAT'}ORG00000001)`} />
      <div className="bm-bottom-save">
        <button className="secondary-btn" onClick={onBack} disabled={saving}>Cancel</button>
        <button className="primary-btn" onClick={handleSave} disabled={saving || !isValid}>{saving ? 'Saving…' : 'Create Organization'}</button>
      </div>
    </div>
  </div>
}

// Organization add/edit form body (shared by the New and Edit pages; presentation only)
function OrgFormSections({ form, setForm, set, codeHint, showArchiveReason = false }: { form: Partial<Org>; setForm: React.Dispatch<React.SetStateAction<Partial<Org>>>; set: (k: keyof Org) => (v: string) => void; codeHint: string; showArchiveReason?: boolean }) {
  return <div className="bm-form-grid">
    <FormSection title="Basic Information" hint="Organization name, code and main contact channels." icon={<Building2 size={19} />} grid>
      <Input label="Organization name" required value={form.Name} onChange={set('Name')} />
      <Input label="Organization code" value={form.OrgCode} disabled hint={codeHint} />
      <Input label="Phone" required value={form.Phone} onChange={set('Phone')} />
      <Input label="Email" required type="email" value={form.Email} onChange={set('Email')} />
      <Input label="Website" value={form.Website} onChange={set('Website')} />
    </FormSection>

    <FormSection title="Address" hint="Registered address; the country sets the default currency." icon={<MapPin size={19} />} grid>
      <Input label="Address line 1" required value={form.AddLine1} onChange={set('AddLine1')} />
      <Input label="Address line 2" value={form.AddLine2} onChange={set('AddLine2')} />
      <Input label="Postal / PIN code" value={form.Pin} onChange={set('Pin')} />
      <Input label="City" required value={form.City} onChange={set('City')} />
      <CountrySelect label="Country" required value={form.Country}
        onChange={(country, currency) => setForm(f => ({ ...f, Country: country, Currency: currency }))} />
      <Input label="Currency" required value={form.Currency} onChange={set('Currency')} hint="Auto-filled when country is selected" />
    </FormSection>

    <FormSection title="Primary Contact" hint="Person to contact about this organization." icon={<UserRound size={19} />} grid>
      <Input label="Contact name" value={form.pContactName} onChange={set('pContactName')} />
      <Input label="Contact phone" value={form.pContactPhone} onChange={set('pContactPhone')} />
      <Input label="Contact email" type="email" value={form.pContactEmail} onChange={set('pContactEmail')} />
    </FormSection>

    <FormSection title="Subscription" hint="Billing frequency, amount and subscription period." icon={<CalendarClock size={19} />} grid>
      <Select label="Payment frequency" value={form.PayFreq ?? ''} onChange={set('PayFreq')} options={[['', 'Select frequency'], ['Monthly', 'Monthly'], ['Quarterly', 'Quarterly'], ['Half Yearly', 'Half-yearly'], ['Yearly', 'Yearly'], ['Custom', 'Custom']]} />
      <Input label="Subscription duration (years)" type="number" value={form.NoOfSubsYears} onChange={set('NoOfSubsYears')} />
      <Input label="Subscription amount" type="number" value={form.SubAmount} onChange={set('SubAmount')} />
      <Select label="Subscription status" value={form.SubscStatus ?? 'Active'} onChange={set('SubscStatus')} options={['Active', 'Due soon', 'Expired', 'Cancelled'].map(v => [v, v] as [string, string])} />
      <Input label="Subscription start" type="date" value={form.StartDateSubsc?.slice(0, 10)} onChange={v => setForm(f => withSubscDates(f, { StartDateSubsc: v }))} />
      <Input label="Subscription end" type="date" value={form.EndDateSubsc?.slice(0, 10)} onChange={v => setForm(f => withSubscDates(f, { EndDateSubsc: v }))} />
      <Input label="Renewal date" type="date" value={form.SubscRenewDate?.slice(0, 10)} onChange={set('SubscRenewDate')} hint="Auto-filled as the day after the end date. Editable." />
      {subscDateError(form) && <div role="alert" className="bm-message ms-span-all">{subscDateError(form)}</div>}
    </FormSection>

    <FormSection title="Status & Notes" hint="Record status and internal notes." icon={<FileText size={19} />} grid>
      <Select label="Status" value={form.Status ?? 1} onChange={set('Status')} options={[[1, 'Active'], [0, 'Inactive'], [2, 'Archived']]} />
      {showArchiveReason && <Input label="Reason for deactivation/archive" value={form.ArchiveReason} onChange={set('ArchiveReason')} />}
      <Input label="Internal comments" value={form.Comments} onChange={set('Comments')} />
    </FormSection>
  </div>
}

/* ---------------- Edit Organization Page ---------------- */
export function OrganizationEditPage({ currentUser, org, onBack, onSaved }: { currentUser: AuthUser | null; org: Org; onBack: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Partial<Org>>({ ...org })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof Org) => (v: string) => setForm(f => ({ ...f, [k]: v }))
  const isValid = !!(form.Name?.trim() && form.AddLine1?.trim() && form.City?.trim() && form.Country?.trim() && form.Currency?.trim() && form.Phone?.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.Email || '') && !subscDateError(form))

  const handleSave = async () => {
    setSaving(true); setError('')
    try { await master.save('organizations', org.OrganizationID, form); onSaved() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save') }
    finally { setSaving(false) }
  }

  return <div className="page-stack bm-root">
    <PageHeader title="Edit Organization" subtitle={`Update details, contacts and subscription for ${org.Name || 'this organization'}.`} />
    <div className="bm-editor-card">
      <div className="ms-editor-top"><div className="bm-actions"><button className="secondary-btn" onClick={onBack}>← Back to Organizations</button></div></div>
      {error && <div role="alert" className="bm-message">{error}</div>}
      <OrgFormSections form={form} setForm={setForm} set={set} codeHint="Auto-generated — not editable" showArchiveReason />
      <div className="bm-bottom-save">
        <button className="secondary-btn" onClick={onBack} disabled={saving}>Cancel</button>
        <button className="primary-btn" onClick={handleSave} disabled={saving || !isValid}>{saving ? 'Saving…' : 'Save Changes'}</button>
      </div>
    </div>
  </div>
}

/* ---------------- Roles ---------------- */
const permissionGroups: [string, string[]][] = [
  ['Dashboard', ['dashboard.view']],
  ['Organizations', ['organizations.view', 'organizations.create', 'organizations.edit', 'organizations.archive', 'organizations.delete', 'organizations.history']],
  ['Users', ['users.view', 'users.create', 'users.edit', 'users.deactivate', 'users.reset_password', 'users.assign_roles']],
  ['Roles', ['roles.view', 'roles.create', 'roles.edit', 'roles.archive', 'roles.delete']],
  ['Buildings', ['buildings.view', 'buildings.create', 'buildings.edit', 'buildings.archive', 'buildings.delete', 'buildings.documents', 'buildings.history']],
  ['Floors and units', ['floors_units.view', 'floors_units.create', 'floors_units.edit', 'floors_units.archive', 'floors_units.delete']],
  ['Building leases and rents', ['building_leases.view', 'building_leases.create', 'building_leases.edit', 'building_leases.payment', 'building_leases.invoice', 'building_leases.renew', 'building_leases.close_out']],
  ['Building expenses and maintenance', ['expenses.view', 'expenses.create', 'expenses.edit', 'expenses.payment', 'expenses.invoice', 'expenses.delete']],
  ['Tenants', ['tenants.view', 'tenants.create', 'tenants.edit', 'tenants.archive', 'tenants.close_out', 'tenants.documents', 'tenants.history']],
  ['Tenant leases and rents', ['tenant_leases.view', 'tenant_leases.create', 'tenant_leases.edit', 'tenant_leases.payment', 'tenant_leases.invoice', 'tenant_leases.renew', 'tenant_leases.close_out']],
  ['Agreements', ['agreements.view', 'agreements.edit_templates', 'agreements.generate', 'agreements.download', 'agreements.email']],
  ['Reports', ['reports.view', 'reports.export']],
  ['Notifications', ['notifications.view', 'notifications.manage']],
  ['Finance', ['finance.view', 'finance.post']],
]

export function RolesPage({ currentUser }: { currentUser: AuthUser | null }) {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin') === true
  const { rows, error, setError, loading, reload } = useList<Role>('roles')
  const [edit, setEdit] = useState<Partial<Role> | null>(null)
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([])
  const [roleError, setRoleError] = useState('')
  const [roleNotice, setRoleNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [permissionLoading, setPermissionLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [roleLimit, setRoleLimit] = useState(10)
  const [assignedUsers, setAssignedUsers] = useState<{role: string; users: User[]; loading: boolean; error: string} | null>(null)
  const [viewingRole, setViewingRole] = useState<{role: Role; permissions: string[]; loading: boolean; error: string} | null>(null)
  const visible = rows.filter(role => `${role.id} ${role.name} ${role.description ?? ''}`.toLowerCase().includes(search.toLowerCase()))
  const openNew = () => { setEdit({ is_active: 1 }); setSelectedPermissions([]); setRoleError(''); setRoleNotice('') }
  const openEdit = async (role: Role, duplicate = false) => {
    setRoleError('')
    setRoleNotice('')
    setPermissionLoading(true)
    try {
      const result = await apiRequest<{ data: string[] }>(`/master/roles/${role.id}/permissions`)
      setSelectedPermissions(result.data)
      setEdit(duplicate
        ? { name: `${role.name}_copy`, description: role.description, is_active: 1 }
        : { ...role })
    } catch (e) {
      setRoleError(e instanceof Error ? e.message : 'Could not load role permissions')
    } finally { setPermissionLoading(false) }
  }
  const saveRole = async () => {
    if (!edit?.name?.trim()) { setRoleError('Role name is required.'); return }
    if (!selectedPermissions.length) { setRoleError('Select at least one permission.'); return }
    setSaving(true); setRoleError('')
    try {
      await apiRequest(`/master/roles${edit.id ? `/${edit.id}` : ''}`, {
        method: edit.id ? 'PUT' : 'POST',
        body: JSON.stringify({ name: edit.name, description: edit.description, is_active: edit.is_active, permissions: selectedPermissions }),
      })
      setRoleNotice(`Role ${edit.name} saved successfully.`)
      setEdit(null)
      reload()
    } catch (e) { setRoleError(e instanceof Error ? e.message : 'Could not save role') }
    finally { setSaving(false) }
  }
  const setRoleField = (key: keyof Role) => (value: string) => setEdit(current => ({ ...current, [key]: value }))
  const togglePermission = (permission: string) => setSelectedPermissions(current =>
    current.includes('*')
      ? permissionGroups.flatMap(([, permissions]) => permissions).filter(item => item !== permission)
      : current.includes(permission) ? current.filter(item => item !== permission) : [...current, permission])
  const toggleGroup = (permissions: string[]) => {
    const allSelected = selectedPermissions.includes('*') || permissions.every(permission => selectedPermissions.includes(permission))
    setSelectedPermissions(current => allSelected
      ? current.includes('*')
        ? permissionGroups.flatMap(([, groupPermissions]) => groupPermissions).filter(permission => !permissions.includes(permission))
        : current.filter(permission => !permissions.includes(permission))
      : [...new Set([...current, ...permissions])])
  }
  const viewAssignedUsers = async (role: Role) => {
    setAssignedUsers({role: role.name, users: [], loading: true, error: ''})
    try {
      const result = await apiRequest<{data: User[]}>('/master/users')
      setAssignedUsers({role: role.name, users: result.data.filter(user => (user.roles ?? [user.role]).includes(role.name)), loading: false, error: ''})
    } catch (e) {
      setAssignedUsers({role: role.name, users: [], loading: false, error: e instanceof Error ? e.message : 'Could not load assigned users'})
    }
  }
  const viewRole = async (role: Role) => {
    setViewingRole({role, permissions: [], loading: true, error: ''})
    try {
      const result = await apiRequest<{data: string[]}>(`/master/roles/${role.id}/permissions`)
      setViewingRole({role, permissions: result.data, loading: false, error: ''})
    } catch (e) {
      setViewingRole({role, permissions: [], loading: false, error: e instanceof Error ? e.message : 'Could not load role permissions'})
    }
  }
  const protectsAdminIdentity = Boolean(edit?.is_system && edit.name === 'admin')
  return <div className="page-stack bm-root">
    <PageHeader title="Manage Roles" subtitle="Manage roles, their permissions and the users assigned to them." />
    <div className="panel">
    {error && <div role="alert" className="bm-message">{error}</div>}
    {roleNotice && <div role="status" className="bm-message ms-notice">{roleNotice}</div>}
    <div className="flex flex-wrap items-center gap-3 p-4">
      <label className="search" style={{ flex: '1 1 260px' }}>
        <input aria-label="Search roles" placeholder="Search role name or description…" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      <button className="secondary-btn" onClick={reload}><RefreshCw size={15} /> Refresh</button>
      {isAdmin && <button className="primary-btn" onClick={openNew}><Plus size={17} /> New Role</button>}
    </div>
    <DataTable
      data={visible.map(role => ({ ...role, identifier: String(role.id), statusLabel: role.is_active ? 'Active' : 'Archived', typeLabel: role.is_system ? 'System' : 'Custom' }))}
      columns={[
        {key:'name',label:'Role name',render:(v,r)=><button className="bm-link" onClick={()=>void viewRole(r)}>{v}</button>},
        {key:'identifier',label:'Role identifier'},
        {key:'assigned_users',label:'Assigned users'},
        {key:'permission_count',label:'Permissions'},
        {key:'last_updated_at',label:'Last updated',render:v=>v?String(v).slice(0,10):'—'},
        {key:'last_updated_by',label:'Last updated by'},
        {key:'typeLabel',label:'Type'},
        {key:'statusLabel',label:'Status',render:v=><span className={v === 'Active' ? undefined : 'ms-off'}><Status>{v}</Status></span>},
        {key:'actions',label:'Actions',sortable:false,render:(_,r)=><div className="bm-row-actions">
          <button title="View" aria-label="View" onClick={()=>void viewRole(r)}><Eye size={14}/></button>
          {isAdmin && <>
            <button title="View assigned users" aria-label="View assigned users" onClick={()=>void viewAssignedUsers(r)}><Users size={14}/></button>
            <button title="Edit" aria-label="Edit" onClick={()=>void openEdit(r)}><Pencil size={14}/></button>
            {!r.is_system && <>
              <button className="ms-text" onClick={()=>void openEdit(r,true)}>Duplicate</button>
              <button className="ms-text" onClick={()=>master.save('roles',r.id,{is_active:r.is_active?0:1}).then(()=>{setRoleNotice(`Role ${r.is_active?'archived':'restored'} successfully.`);reload()}).catch(e=>setError(e.message))}>{r.is_active?'Archive':'Restore'}</button>
              {Number(r.assigned_users??0)===0&&<button className="ms-danger" title="Delete permanently" aria-label="Delete permanently" onClick={()=>confirmDelete('roles',r.id,r.name,setError,reload)}><Trash2 size={14}/></button>}
            </>}
          </>}
        </div>}
      ]}
      pageSize={roleLimit}
      onPageSizeChange={setRoleLimit}
      searchable={false}
      emptyMessage={loading?'Loading roles…':'No roles match your search.'}
    />
  </div>
    {edit && <Modal title={edit.id ? 'Edit Role' : 'New Role'} onClose={() => setEdit(null)} saving={saving || permissionLoading} disabled={!edit.name?.trim() || selectedPermissions.length === 0} error={roleError} onSave={saveRole} wide>
      <FormSection title="Role details" hint="Name, description and status of the role." icon={<ShieldCheck size={19} />} grid>
        <Input label="Role name" required value={edit.name} onChange={setRoleField('name')} disabled={protectsAdminIdentity} hint="Lowercase letters and underscores" />
        <Input label="Description" value={edit.description} onChange={setRoleField('description')} />
        {edit.id && <Select label="Status" value={edit.is_active ?? 1} onChange={value => setEdit(current => ({ ...current, is_active: Number(value) }))} options={[[1, 'Active'], [0, 'Archived']]} disabled={protectsAdminIdentity} />}
      </FormSection>
      <FormSection title="Permissions" hint={`${selectedPermissions.includes('*') ? 'All' : selectedPermissions.length} selected`}
        action={<div style={{ display: 'flex', gap: 8 }}><button type="button" className="secondary-btn" onClick={() => setSelectedPermissions(permissionGroups.flatMap(([, permissions]) => permissions))}>Select all</button><button type="button" className="secondary-btn" onClick={() => setSelectedPermissions([])}>Clear all</button></div>}>
        {permissionLoading ? <p>Loading permissions…</p> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(270px,1fr))', gap: 12 }}>{permissionGroups.map(([group, permissions]) => {
          const allOn = selectedPermissions.includes('*') || permissions.every(permission => selectedPermissions.includes(permission))
          return <div key={group} style={{ background: '#fff', border: '1px solid #e5eaf1', borderRadius: 10, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: '#334158' }}>{String(group).replaceAll('_', ' ')}</span>
              <button type="button" onClick={() => toggleGroup(permissions)} style={{ border: 0, background: 'transparent', color: '#2563eb', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{allOn ? 'Clear' : 'Select all'}</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{permissions.map(permission => <Chip key={permission} label={permission.split('.')[1].replaceAll('_', ' ')} on={selectedPermissions.includes('*') || selectedPermissions.includes(permission)} onClick={() => togglePermission(permission)} />)}</div>
          </div>
        })}</div>}
      </FormSection>
    </Modal>}
    {viewingRole && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setViewingRole(null) }}><div className="modal" role="dialog" aria-modal="true" aria-label={`Role details: ${viewingRole.role.name}`} style={{ width: 'min(900px,96vw)', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}><div className="modal-head"><h2>{viewingRole.role.name}</h2><button onClick={() => setViewingRole(null)} aria-label="Close"><X size={20}/></button></div><div className="modal-body">{viewingRole.error && <p role="alert">{viewingRole.error}</p>}{viewingRole.loading ? <p>Loading role permissions…</p> : <><p>{viewingRole.role.description || 'No description provided.'}</p><p>Status: <b>{viewingRole.role.is_active ? 'Active' : 'Archived'}</b> · Assigned users: <b>{viewingRole.role.assigned_users ?? 0}</b></p><h3 style={{ margin: '4px 0 0' }}>Permissions ({viewingRole.permissions.length})</h3>{viewingRole.permissions.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 12 }}>{Object.entries(viewingRole.permissions.reduce<Record<string, string[]>>((groups, permission) => { const [group, action = permission] = permission.split('.'); (groups[group] ??= []).push(action); return groups }, {})).map(([group, actions]) => <div key={group} style={{ background: '#f8fafc', border: '1px solid #e5eaf1', borderRadius: 10, padding: 12 }}><div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: '#64748b', marginBottom: 8 }}>{group.replaceAll('_', ' ')}</div><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{actions.map(action => <span key={action} style={{ background: '#eff5ff', color: '#1d4ed8', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 600 }}>{action.replaceAll('_', ' ')}</span>)}</div></div>)}</div> : <p>No permissions assigned.</p>}</>}</div><div className="modal-foot"><button className="secondary-btn" onClick={() => setViewingRole(null)}>Close</button></div></div></div>}
    {assignedUsers && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAssignedUsers(null) }}><div className="modal" role="dialog" aria-modal="true" aria-label={`Users assigned to ${assignedUsers.role}`}><div className="modal-head"><h2>Users assigned to {assignedUsers.role}</h2><button onClick={() => setAssignedUsers(null)} aria-label="Close"><X size={20}/></button></div><div className="modal-body">{assignedUsers.loading ? <p>Loading users…</p> : assignedUsers.error ? <p role="alert">{assignedUsers.error}</p> : assignedUsers.users.length ? <TableWrap><TableHead><Th>Name</Th><Th>Email</Th><Th>Organization ID</Th><Th>Status</Th></TableHead><tbody>{assignedUsers.users.map(user => <tr key={user.id}><td>{user.display_name || user.username}</td><td>{user.email}</td><td>{user.organization_id ?? '—'}</td><td>{user.is_active ? 'Active' : 'Inactive'}</td></tr>)}</tbody></TableWrap> : <p>No users are assigned to this role.</p>}</div><div className="modal-foot"><button className="secondary-btn" onClick={() => setAssignedUsers(null)}>Close</button></div></div></div>}
  </div>
}

/* ---------------- Users ---------------- */
export function UsersPage({ currentUser }: { currentUser: AuthUser | null }) {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin') === true
  const users = useList<User>('users'); const roles = useList<Role>('roles'); const orgs = useList<Org>('organizations')
  const [edit, setEdit] = useState<(Partial<User> & { password?: string }) | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [userLimit, setUserLimit] = useState(10)
  const [notice, setNotice] = useState('')
  const save = useSave('users', () => setEdit(null), users.reload, setNotice)
  const orgName = (id: number | null) => orgs.rows.find(o => o.OrganizationID === id)?.Name ?? (id ? `#${id}` : '—')
  const roleOptions: [string, string][] = roles.rows.filter(r => r.is_active && (isAdmin || r.name !== 'admin')).map(r => [r.name, r.name])
  const set = (k: keyof User | 'password') => (v: string) => setEdit(e => ({ ...e, [k]: v }))
  const setEmail = (v: string) => setEdit(e => ({
    ...e,
    email: v,
    // Auto-populate username from email prefix if username is blank or was previously auto-set
    username: (!e?.username || e.username === (e?.email ?? '').split('@')[0]) ? v.split('@')[0] : e.username
  }))
  const startNew = () => {
    const role = roleOptions.find(([n]) => n === 'viewer')?.[0] ?? roleOptions[0]?.[0] ?? ''
    setEdit({ role, roles: role ? [role] : [], organization_id: isAdmin ? null : currentUser?.organizationId ?? null, is_active: 1 })
  }
  const toggleAssignedRole = (role: string) => setEdit(current => {
    if (!current) return current
    const assigned = current.roles ?? (current.role ? [current.role] : [])
    const roles = assigned.includes(role) ? assigned.filter(value => value !== role) : [...assigned, role]
    return {...current, roles, role: roles.includes('admin') ? 'admin' : (roles.includes(current.role ?? '') ? current.role : roles[0] ?? '')}
  })
  const toggleUserStatus = async (user: User) => {
    const active = !user.is_active
    if (!(await confirmDialog(`${active ? 'Activate' : 'Deactivate'} ${user.display_name || user.email}?`))) return
    try { await master.save('users', user.id, { is_active: active ? 1 : 0 }); setNotice(`${user.display_name || user.email} ${active ? 'activated' : 'deactivated'} successfully.`); users.reload() }
    catch (e) { users.setError(e instanceof Error ? e.message : 'Could not change user status') }
  }
  const visibleUsers = users.rows
    .filter(user => !statusFilter || `${user.display_name ?? ''} ${user.email} ${user.username}`.toLowerCase().includes(statusFilter.toLowerCase()))
    .map(user => ({...user, organizationLabel: orgName(user.organization_id)}))
  return <div className="page-stack"><section className="panel" style={{ padding: 24 }}>
    {(users.error || roles.error) && <div role="alert" style={{ color: '#b91c1c', marginBottom: 12 }}>{users.error || roles.error}</div>}
    {notice && <div role="status" style={{ color: '#047857', marginBottom: 12 }}>{notice}</div>}
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
      <label className="search" style={{ flex: '1 1 260px' }}>
        <input aria-label="Search users" placeholder="Search name, email or username…" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ fontSize: 14 }} />
      </label>
      <button className="secondary-btn" onClick={users.reload} disabled={users.loading}>Refresh</button>
      <button className="primary-btn" onClick={startNew}><Plus size={15} /> New User</button>
    </div>
    {users.loading ? <p>Loading users…</p> : users.rows.length === 0 ? <p>No users found.</p> : <DataTable data={visibleUsers} columns={[{key:"display_name",label:"Name",render:(_,u)=><>{u.display_name||u.username}</>},{key:"email",label:"Email"},{key:"username",label:"Username"},{key:"organizationLabel",label:"Organization"},{key:"roles",label:"Roles",render:(_,u)=>(u.roles?.length?u.roles:[u.role]).join(", ")},{key:"is_active",label:"Status",render:(_,u)=>u.is_active?"Active":"Inactive"},{key:"actions",label:"Actions",sortable:false,render:(_,u)=><div style={{whiteSpace:"nowrap"}}><button className="edit-btn" title="Edit" aria-label="Edit" onClick={()=>setEdit({...u,password:""})}><Pencil size={14}/></button>{String(u.id)!==String(currentUser?.id)&&<> <button className="edit-btn" onClick={()=>void toggleUserStatus(u)}>{u.is_active?"Deactivate":"Activate"}</button></>}</div>}]} pageSize={userLimit} onPageSizeChange={setUserLimit} searchable={false} emptyMessage="No users found."/>}
  </section>
    {edit && (() => {
      const assignedRoles = edit.roles ?? (edit.role ? [edit.role] : [])
      const isAdminRole = assignedRoles.includes('admin')
      const needsOrg = !isAdminRole
      const orgMissing = needsOrg && !edit.organization_id
      const saveDisabled = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(edit.email || '')
        || (!edit.id && (edit.password ?? '').length < 8)
        || !assignedRoles.length
        || orgMissing
      return <Modal title={edit.id ? 'Edit User' : 'New User'} onClose={() => setEdit(null)} saving={save.saving}
        disabled={saveDisabled} error={save.error}
        onSave={() => save.run(edit.id ?? null, {
          ...edit,
          username: edit.username || edit.email?.split('@')[0],
          roles: assignedRoles,
          role: assignedRoles.includes('admin') ? 'admin' : assignedRoles[0] ?? edit.role,
          password: edit.password || undefined
        })}>
        <FormSection title="Account" grid>
          <Input label="Display name" value={edit.display_name} onChange={set('display_name')} />
          <Input label="Email" required type="email" value={edit.email} onChange={setEmail} />
          <Input label="Username" required value={edit.username || edit.email?.split('@')[0] || ''} onChange={set('username')} hint="Auto-populated from email — editable" />
          <Input label={edit.id ? 'New password' : 'Password'} required={!edit.id} type="password" value={edit.password} onChange={set('password')} hint={edit.id ? 'Leave blank to keep the current password' : 'Minimum 8 characters'} />
        </FormSection>
        <FormSection title="Access" grid>
          <div style={{ gridColumn: '1 / -1' }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#344256', marginBottom: 8 }}>Assigned roles <span style={{ color: '#d14343' }}>*</span></div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{roleOptions.map(([role, label]) => <Chip key={role} label={label} on={assignedRoles.includes(role)} onClick={() => toggleAssignedRole(role)} />)}</div>
          </div>
          {isAdmin
            ? <div>
                <Select label={`Organization${needsOrg ? ' *' : ''}`} value={edit.organization_id ?? ''} onChange={v => setEdit(e => ({ ...e, organization_id: v ? Number(v) : null }))} options={[['', needsOrg ? '— Select organization (required) —' : 'None (platform admin)'], ...orgs.rows.map<[number, string]>(o => [o.OrganizationID, o.Name])]} />
                {orgMissing && <span style={{ fontSize: 12, color: '#dc2626' }}>Organization is required for non-admin roles.</span>}
              </div>
            : <Input label="Organization" disabled value={currentUser?.organizationName} />}
          <Select label="Status" value={edit.is_active ?? 1} onChange={v => setEdit(e => ({ ...e, is_active: Number(v) }))} options={[[1, 'Active'], [0, 'Inactive']]} />
        </FormSection>
      </Modal>
    })()}
  </div>
}
