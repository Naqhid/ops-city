import React, { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { DataTable, TableWrap, TableHead, Th } from '../shared'

export type AuthUser = { id: number | string; email: string; username: string; name: string; role: string; roles?: string[]; organizationId?: number | null; organizationName?: string | null; permissions?: string[] }

type Org = { OrganizationID: number; Name: string; OrgCode?: string; City?: string; Country?: string; Phone?: string; Email?: string; Status?: number; Currency?: string; PayFreq?: string; AddLine1?: string; AddLine2?: string; Pin?: string; Website?: string; pContactName?: string; pContactEmail?: string; pContactPhone?: string; sContactName?: string; sContactEmail?: string; sContactPhone?: string; NoOfSubsYears?: number; SubAmount?: number; StartDateSubsc?: string; EndDateSubsc?: string; SubscRenewDate?: string; SubscStatus?: string; ArchiveReason?: string; Comments?: string }
type Role = { id: number; name: string; description: string | null; is_system: number; is_active: number; assigned_users?: number; permission_count?: number; last_updated_at?: string | null; last_updated_by?: string | null }
type User = { id: number; email: string; username: string; display_name: string | null; role: string; roles: string[]; organization_id: number | null; is_active: number }

const master = {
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

function Modal({ title, onClose, onSave, saving, error, children, disabled = false }: { title: string; onClose: () => void; onSave: () => void; saving: boolean; error: string; children: React.ReactNode; disabled?: boolean }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ width: 'min(640px,100%)', maxHeight: '90vh', overflow: 'auto' }}>
      <div className="modal-head"><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Close"><X size={20} /></button></div>
      <div className="modal-body" style={{ display: 'grid', gap: 12 }}>{error && <div role="alert" style={{ color: '#b91c1c', fontSize: 14 }}>{error}</div>}{children}</div>
      <div className="modal-foot"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button type="button" className="primary-btn" onClick={onSave} disabled={saving || disabled}>{saving ? 'Saving…' : 'Save'}</button></div>
    </div></div>
}
function Input({ label, value, onChange, type = 'text', disabled = false, required = false }: { label: string; value: string | number | null | undefined; onChange?: (v: string) => void; type?: string; disabled?: boolean; required?: boolean }) {
  return <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: '#344256' }}>{label}{required && <span style={{ color: '#d14343' }}> *</span>}
    <input type={type} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)} style={{ padding: '9px 10px', border: '1px solid #cfd8e6', borderRadius: 6, fontWeight: 400 }} /></label>
}
function Select({ label, value, onChange, options, disabled = false }: { label: string; value: string | number | null | undefined; onChange: (v: string) => void; options: [string | number, string][]; disabled?: boolean }) {
  return <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: '#344256' }}>{label}
    <select value={value ?? ''} disabled={disabled} onChange={e => onChange(e.target.value)} style={{ padding: '9px 10px', border: '1px solid #cfd8e6', borderRadius: 6, fontWeight: 400 }}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
}
const Head = ({ title, onAdd, addLabel }: { title: string; onAdd?: () => void; addLabel: string }) =>
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}><h2 style={{ color: '#b91c1c', fontSize: 17, fontWeight: 600, margin: 0 }}>{title}</h2>{onAdd && <button className="primary-btn" onClick={onAdd}><Plus size={15} /> {addLabel}</button>}</div>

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
  if (!window.confirm(`Permanently delete ${what}? ${consequence}`)) return
  void master.remove(resource, id).then(reload).catch(e => setError(e instanceof Error ? e.message : 'Could not delete'))
}

/* ---------------- Organizations ---------------- */
export function OrganizationsPage({ currentUser, onViewProfile, editRequested, onEditRequestHandled }: { currentUser: AuthUser | null; onViewProfile?: (id: number) => void; editRequested?: Partial<Org> | null; onEditRequestHandled?: () => void }) {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin') === true
  const { rows, error, setError, loading, reload } = useList<Org>('organizations')
  const [edit, setEdit] = useState<Partial<Org> | null>(null)
  useEffect(() => { if (editRequested) { setEdit(editRequested); onEditRequestHandled?.() } }, [editRequested, onEditRequestHandled])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [countryFilter, setCountryFilter] = useState('')
  const [cityFilter, setCityFilter] = useState('')
  const [currencyFilter, setCurrencyFilter] = useState('')
  const [subscriptionFilter, setSubscriptionFilter] = useState('')
  const [renewalFrom, setRenewalFrom] = useState('')
  const [renewalTo, setRenewalTo] = useState('')
  const [notice, setNotice] = useState('')
  const save = useSave('organizations', () => setEdit(null), reload, setNotice)
  const set = (k: keyof Org) => (v: string) => setEdit(e => ({ ...e, [k]: v }))
  const filtered = rows.filter(org => `${org.OrgCode ?? ''} ${org.Name} ${org.AddLine1 ?? ''} ${org.City ?? ''} ${org.Country ?? ''} ${org.Phone ?? ''} ${org.Email ?? ''}`.toLowerCase().includes(search.toLowerCase()))
    .filter(org => statusFilter === '' || String(org.Status ?? 1) === statusFilter)
    .filter(org => !countryFilter || org.Country === countryFilter)
    .filter(org => !cityFilter || org.City === cityFilter)
    .filter(org => !currencyFilter || org.Currency === currencyFilter)
    .filter(org => !subscriptionFilter || (org.SubscStatus || 'Active') === subscriptionFilter)
    .filter(org => !renewalFrom || String(org.SubscRenewDate ?? org.EndDateSubsc ?? '').slice(0, 10) >= renewalFrom)
    .filter(org => !renewalTo || String(org.SubscRenewDate ?? org.EndDateSubsc ?? '').slice(0, 10) <= renewalTo)
  const exportFiltered = () => {
    const cols: (keyof Org)[] = ['OrgCode', 'Name', 'AddLine1', 'City', 'Country', 'Phone', 'Email', 'Currency', 'Status', 'SubscStatus', 'EndDateSubsc']
    const quote = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [cols.map(quote).join(','), ...filtered.map(org => cols.map(key => quote(org[key])).join(','))].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = 'organizations.csv'; link.click(); URL.revokeObjectURL(url)
  }
  const archive = async (org: Org) => {
    const nextStatus = org.Status === 2 ? 1 : 2
    const label = nextStatus === 2 ? 'archive' : 'restore'
    if (!window.confirm(`${label[0].toUpperCase()}${label.slice(1)} ${org.Name}?`)) return
    const reason = nextStatus === 2 ? window.prompt(`Why are you archiving ${org.Name}?`)?.trim() : ''
    if (nextStatus === 2 && !reason) return
    try { await master.save('organizations', org.OrganizationID, { Status: nextStatus, ArchiveReason: reason }); setNotice(`${org.Name} ${label}d successfully.`); reload() }
    catch (e) { setError(e instanceof Error ? e.message : `Could not ${label} organization`) }
  }
  return <div className="page-stack"><section className="panel" style={{ padding: 24 }}>
    <Head title="Manage Organizations" addLabel="New Organization" onAdd={isAdmin ? () => setEdit({ Status: 1 }) : undefined} />
    {error && <div role="alert" style={{ color: '#b91c1c', marginBottom: 12 }}>{error}</div>}
    {notice && <div role="status" style={{ color: '#047857', marginBottom: 12 }}>{notice}</div>}
    <div className="toolbar"><label className="search"><input aria-label="Search organizations" placeholder="Search code, name, address, city, country, phone, or email" value={search} onChange={e => setSearch(e.target.value)} /></label><Select label="Status" value={statusFilter} onChange={setStatusFilter} options={[["", "All statuses"], ["1", "Active"], ["0", "Inactive"], ["2", "Archived"]]} /><Select label="Country" value={countryFilter} onChange={setCountryFilter} options={[ ["", "All countries"], ...Array.from(new Set(rows.map(o => o.Country).filter(Boolean))).sort().map<[string, string]>(v => [v!, v!]) ]} /><Select label="City" value={cityFilter} onChange={setCityFilter} options={[ ["", "All cities"], ...Array.from(new Set(rows.map(o => o.City).filter(Boolean))).sort().map<[string, string]>(v => [v!, v!]) ]} /><Select label="Currency" value={currencyFilter} onChange={setCurrencyFilter} options={[ ["", "All currencies"], ...Array.from(new Set(rows.map(o => o.Currency).filter(Boolean))).sort().map<[string, string]>(v => [v!, v!]) ]} /><Select label="Subscription" value={subscriptionFilter} onChange={setSubscriptionFilter} options={[ ["", "All subscription statuses"], ...["Active", "Due soon", "Expired", "Cancelled"].map<[string, string]>(v => [v, v]) ]} /><Input label="Renewal from" type="date" value={renewalFrom} onChange={setRenewalFrom} /><Input label="Renewal to" type="date" value={renewalTo} onChange={setRenewalTo} /><button className="secondary-btn" onClick={exportFiltered}>Export</button><button className="secondary-btn" onClick={reload}>Refresh</button></div>
    <DataTable data={filtered.map(o => ({ ...o, cityCountry: [o.City, o.Country].filter(Boolean).join(' / '), phoneEmail: [o.Phone, o.Email].filter(Boolean).join(' / '), statusLabel: o.Status === 2 ? 'Archived' : o.Status === 0 ? 'Inactive' : 'Active' }))} columns={[{key:'OrgCode',label:'Code'},{key:'Name',label:'Name'},{key:'AddLine1',label:'Address'},{key:'cityCountry',label:'City / Country'},{key:'phoneEmail',label:'Phone / Email'},{key:'Currency',label:'Currency'},{key:'EndDateSubsc',label:'Subscription end',render:v=>v?.slice(0,10) ?? '—'},{key:'statusLabel',label:'Status'},{key:'actions',label:'Actions',sortable:false,render:(_,o)=><div style={{whiteSpace:'nowrap'}}>{onViewProfile && <button className="edit-btn" onClick={() => onViewProfile(o.OrganizationID)}>View</button>}{isAdmin && <><button className="edit-btn" onClick={() => setEdit(o)}><Pencil size={14}/> Edit</button><button className="edit-btn" onClick={() => void archive(o)}>{o.Status === 2 ? 'Restore' : 'Archive'}</button><button className="edit-btn" onClick={() => confirmDelete('organizations', o.OrganizationID, o.Name, setError, reload)}><Trash2 size={14}/> Delete permanently</button></>}</div>}] } pageSize={25} emptyMessage={loading ? 'Loading organizations…' : 'No organizations match these filters.'}/>
  </section>
    {edit && <Modal title={edit.OrganizationID ? 'Edit Organization' : 'New Organization'} onClose={() => setEdit(null)} saving={save.saving} disabled={!edit.Name?.trim() || !edit.AddLine1?.trim() || !edit.City?.trim() || !edit.Country?.trim() || !edit.Currency?.trim() || !edit.Phone?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(edit.Email || '')} error={save.error} onSave={() => save.run(edit.OrganizationID ?? null, edit)}>
      <Input label="Name" required value={edit.Name} onChange={set('Name')} /><Input label="Organization code" value={edit.OrgCode} onChange={set('OrgCode')} />
      <Input label="Address line 1" required value={edit.AddLine1} onChange={set('AddLine1')} /><Input label="Address line 2" value={edit.AddLine2} onChange={set('AddLine2')} />
      <Input label="Postal / PIN code" value={edit.Pin} onChange={set('Pin')} /><Input label="City" required value={edit.City} onChange={set('City')} /><Input label="Country" required value={edit.Country} onChange={set('Country')} />
      <Input label="Currency" required value={edit.Currency} onChange={set('Currency')} /><Input label="Phone" required value={edit.Phone} onChange={set('Phone')} /><Input label="Email" required type="email" value={edit.Email} onChange={set('Email')} /><Input label="Website" value={edit.Website} onChange={set('Website')} />
      <Select label="Payment frequency" value={edit.PayFreq ?? ''} onChange={set('PayFreq')} options={[['', 'Select frequency'], ['Monthly', 'Monthly'], ['Quarterly', 'Quarterly'], ['Half Yearly', 'Half-yearly'], ['Yearly', 'Yearly'], ['Custom', 'Custom']]} />
      <Input label="Primary contact name" value={edit.pContactName} onChange={set('pContactName')} /><Input label="Primary contact email" type="email" value={edit.pContactEmail} onChange={set('pContactEmail')} /><Input label="Primary contact phone" value={edit.pContactPhone} onChange={set('pContactPhone')} />
      <Input label="Secondary contact name" value={edit.sContactName} onChange={set('sContactName')} /><Input label="Secondary contact email" type="email" value={edit.sContactEmail} onChange={set('sContactEmail')} /><Input label="Secondary contact phone" value={edit.sContactPhone} onChange={set('sContactPhone')} />
      <Input label="Subscription duration (years)" type="number" value={edit.NoOfSubsYears} onChange={set('NoOfSubsYears')} /><Input label="Subscription amount" type="number" value={edit.SubAmount} onChange={set('SubAmount')} />
      <Input label="Subscription start" type="date" value={edit.StartDateSubsc?.slice(0, 10)} onChange={set('StartDateSubsc')} /><Input label="Subscription end" type="date" value={edit.EndDateSubsc?.slice(0, 10)} onChange={set('EndDateSubsc')} /><Input label="Renewal date" type="date" value={edit.SubscRenewDate?.slice(0, 10)} onChange={set('SubscRenewDate')} />
      <Select label="Subscription status" value={edit.SubscStatus ?? 'Active'} onChange={set('SubscStatus')} options={['Active', 'Due soon', 'Expired', 'Cancelled'].map(value => [value, value])} />
      <Select label="Status" value={edit.Status ?? 1} onChange={set('Status')} options={[[1, 'Active'], [0, 'Inactive'], [2, 'Archived']]} /><Input label="Reason for deactivation/archive" value={edit.ArchiveReason} onChange={set('ArchiveReason')} /><Input label="Internal comments" value={edit.Comments} onChange={set('Comments')} />
    </Modal>}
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
  return <div className="page-stack"><section className="panel" style={{ padding: 24 }}>
    <Head title="Manage Roles" addLabel="New Role" onAdd={isAdmin ? openNew : undefined} />
    {error && <div role="alert" style={{ color: '#b91c1c', marginBottom: 12 }}>{error}</div>}
    {roleNotice && <div role="status" style={{ color: '#047857', marginBottom: 12 }}>{roleNotice}</div>}
    <div className="toolbar"><label className="search"><input aria-label="Search roles" placeholder="Search role name or identifier" value={search} onChange={e => setSearch(e.target.value)} /></label><button className="secondary-btn" onClick={() => setSearch('')} disabled={!search}>Clear</button><button className="secondary-btn" onClick={reload}>Refresh</button></div>
    <DataTable
      data={visible.map(role => ({ ...role, identifier: String(role.id), statusLabel: role.is_active ? 'Active' : 'Archived', typeLabel: role.is_system ? 'System' : 'Custom' }))}
      columns={[
        {key:'name',label:'Role name'},
        {key:'identifier',label:'Role identifier'},
        {key:'assigned_users',label:'Assigned users'},
        {key:'permission_count',label:'Permissions'},
        {key:'last_updated_at',label:'Last updated',render:v=>v?String(v).slice(0,10):'—'},
        {key:'last_updated_by',label:'Last updated by'},
        {key:'typeLabel',label:'Type'},
        {key:'statusLabel',label:'Status'},
        {key:'actions',label:'Actions',sortable:false,render:(_,r)=><div style={{whiteSpace:'nowrap'}}>
          <button className="edit-btn" onClick={()=>void viewRole(r)}>View</button>
          {isAdmin && <>
            <button className="edit-btn" onClick={()=>void viewAssignedUsers(r)}>View assigned users</button>
            <button className="edit-btn" onClick={()=>void openEdit(r)}><Pencil size={14}/> Edit</button>
            {!r.is_system && <>
              <button className="edit-btn" onClick={()=>void openEdit(r,true)}>Duplicate</button>
              <button className="edit-btn" onClick={()=>master.save('roles',r.id,{is_active:r.is_active?0:1}).then(()=>{setRoleNotice(`Role ${r.is_active?'archived':'restored'} successfully.`);reload()}).catch(e=>setError(e.message))}>{r.is_active?'Archive':'Restore'}</button>
              {Number(r.assigned_users??0)===0&&<button className="edit-btn" onClick={()=>confirmDelete('roles',r.id,r.name,setError,reload)}><Trash2 size={14}/> Delete permanently</button>}
            </>}
          </>}
        </div>}
      ]}
      pageSize={25}
      emptyMessage={loading?'Loading roles…':'No roles match your search.'}
    />
  </section>
    {edit && <Modal title={edit.id ? 'Edit Role' : 'New Role'} onClose={() => setEdit(null)} saving={saving || permissionLoading} disabled={!edit.name?.trim() || selectedPermissions.length === 0} error={roleError} onSave={saveRole}>
      <Input label="Role name (lowercase, underscores)" required value={edit.name} onChange={setRoleField('name')} disabled={protectsAdminIdentity} /><Input label="Description" value={edit.description} onChange={setRoleField('description')} />
      {edit.id && <Select label="Status" value={edit.is_active ?? 1} onChange={value => setEdit(current => ({ ...current, is_active: Number(value) }))} options={[[1, 'Active'], [0, 'Archived']]} disabled={protectsAdminIdentity} />}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><button type="button" className="secondary-btn" onClick={() => setSelectedPermissions(permissionGroups.flatMap(([, permissions]) => permissions))}>Select all</button><button type="button" className="secondary-btn" onClick={() => setSelectedPermissions([])}>Clear all</button></div>
      {permissionLoading ? <p>Loading permissions…</p> : permissionGroups.map(([group, permissions]) => <fieldset key={group} style={{ border: '1px solid #d5deea', borderRadius: 8, padding: 12 }}>
        <legend style={{ padding: '0 6px', fontWeight: 700 }}>{group}</legend>
        <label style={{ display: 'block', marginBottom: 8 }}><input type="checkbox" checked={selectedPermissions.includes('*') || permissions.every(permission => selectedPermissions.includes(permission))} onChange={() => toggleGroup(permissions)} /> Select section</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8 }}>{permissions.map(permission => <label key={permission} style={{ fontSize: 13 }}><input type="checkbox" checked={selectedPermissions.includes('*') || selectedPermissions.includes(permission)} onChange={() => togglePermission(permission)} /> {permission.split('.')[1].replaceAll('_', ' ')}</label>)}</div>
      </fieldset>)}
    </Modal>}
    {viewingRole && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setViewingRole(null) }}><div className="modal" role="dialog" aria-modal="true" aria-label={`Role details: ${viewingRole.role.name}`}><div className="modal-head"><h2>{viewingRole.role.name}</h2><button onClick={() => setViewingRole(null)} aria-label="Close"><X size={20}/></button></div><div className="modal-body">{viewingRole.error && <p role="alert">{viewingRole.error}</p>}{viewingRole.loading ? <p>Loading role permissions…</p> : <><p>{viewingRole.role.description || 'No description provided.'}</p><p>Status: <b>{viewingRole.role.is_active ? 'Active' : 'Archived'}</b> · Assigned users: <b>{viewingRole.role.assigned_users ?? 0}</b></p><h3>Permissions</h3>{viewingRole.permissions.length ? <ul>{viewingRole.permissions.map(permission => <li key={permission}>{permission}</li>)}</ul> : <p>No permissions assigned.</p>}</>}</div><div className="modal-foot"><button className="secondary-btn" onClick={() => setViewingRole(null)}>Close</button></div></div></div>}
    {assignedUsers && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setAssignedUsers(null) }}><div className="modal" role="dialog" aria-modal="true" aria-label={`Users assigned to ${assignedUsers.role}`}><div className="modal-head"><h2>Users assigned to {assignedUsers.role}</h2><button onClick={() => setAssignedUsers(null)} aria-label="Close"><X size={20}/></button></div><div className="modal-body">{assignedUsers.loading ? <p>Loading users…</p> : assignedUsers.error ? <p role="alert">{assignedUsers.error}</p> : assignedUsers.users.length ? <TableWrap><TableHead><Th>Name</Th><Th>Email</Th><Th>Organization ID</Th><Th>Status</Th></TableHead><tbody>{assignedUsers.users.map(user => <tr key={user.id}><td>{user.display_name || user.username}</td><td>{user.email}</td><td>{user.organization_id ?? '—'}</td><td>{user.is_active ? 'Active' : 'Inactive'}</td></tr>)}</tbody></TableWrap> : <p>No users are assigned to this role.</p>}</div><div className="modal-foot"><button className="secondary-btn" onClick={() => setAssignedUsers(null)}>Close</button></div></div></div>}
  </div>
}

/* ---------------- Users ---------------- */
export function UsersPage({ currentUser }: { currentUser: AuthUser | null }) {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin') === true
  const users = useList<User>('users'); const roles = useList<Role>('roles'); const orgs = useList<Org>('organizations')
  const [edit, setEdit] = useState<(Partial<User> & { password?: string }) | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [notice, setNotice] = useState('')
  const save = useSave('users', () => setEdit(null), users.reload, setNotice)
  const orgName = (id: number | null) => orgs.rows.find(o => o.OrganizationID === id)?.Name ?? (id ? `#${id}` : 'â€”')
  const roleOptions: [string, string][] = roles.rows.filter(r => r.is_active && (isAdmin || r.name !== 'admin')).map(r => [r.name, r.name])
  const set = (k: keyof User | 'password') => (v: string) => setEdit(e => ({ ...e, [k]: v }))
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
    if (!window.confirm(`${active ? 'Activate' : 'Deactivate'} ${user.display_name || user.email}?`)) return
    try { await master.save('users', user.id, { is_active: active ? 1 : 0 }); setNotice(`${user.display_name || user.email} ${active ? 'activated' : 'deactivated'} successfully.`); users.reload() }
    catch (e) { users.setError(e instanceof Error ? e.message : 'Could not change user status') }
  }
  const visibleUsers = users.rows.filter(user => !statusFilter || String(user.is_active) === statusFilter).map(user => ({...user, organizationLabel: orgName(user.organization_id)}))
  return <div className="page-stack"><section className="panel" style={{ padding: 24 }}>
    <Head title="Manage Users" addLabel="New User" onAdd={startNew} />
    {(users.error || roles.error) && <div role="alert" style={{ color: '#b91c1c', marginBottom: 12 }}>{users.error || roles.error}</div>}
    {notice && <div role="status" style={{ color: '#047857', marginBottom: 12 }}>{notice}</div>}
    <div className="toolbar"><Select label="Status" value={statusFilter} onChange={setStatusFilter} options={[["", "All statuses"], ["1", "Active"], ["0", "Inactive"]]} /><button className="secondary-btn" onClick={users.reload} disabled={users.loading}>Refresh</button></div>
    {users.loading ? <p>Loading users…</p> : users.rows.length === 0 ? <p>No users found.</p> : <DataTable data={visibleUsers} columns={[{key:"display_name",label:"Name",render:(_,u)=><>{u.display_name||u.username}</>},{key:"email",label:"Email"},{key:"username",label:"Username"},{key:"organizationLabel",label:"Organization"},{key:"roles",label:"Roles",render:(_,u)=>(u.roles?.length?u.roles:[u.role]).join(", ")},{key:"is_active",label:"Status",render:(_,u)=>u.is_active?"Active":"Inactive"},{key:"actions",label:"Actions",sortable:false,render:(_,u)=><div style={{whiteSpace:"nowrap"}}><button className="edit-btn" onClick={()=>setEdit({...u,password:""})}><Pencil size={14}/> Edit</button>{String(u.id)!==String(currentUser?.id)&&<> <button className="edit-btn" onClick={()=>void toggleUserStatus(u)}>{u.is_active?"Deactivate":"Activate"}</button></>}</div>}]} pageSize={25} emptyMessage="No users match these filters."/>}
  </section>
    {edit && <Modal title={edit.id ? 'Edit User' : 'New User'} onClose={() => setEdit(null)} saving={save.saving} disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(edit.email || '') || (!edit.id && (edit.password ?? '').length < 8) || !((edit.roles ?? (edit.role ? [edit.role] : [])).length)} error={save.error} onSave={() => save.run(edit.id ?? null, { ...edit, roles: edit.roles ?? (edit.role ? [edit.role] : []), role: edit.roles?.includes('admin') ? 'admin' : edit.roles?.[0] ?? edit.role, password: edit.password || undefined })}>
      <Input label="Display name" value={edit.display_name} onChange={set('display_name')} /><Input label="Email" required type="email" value={edit.email} onChange={set('email')} /><Input label="Username (defaults to email)" value={edit.username} onChange={set('username')} />
      <Input label={edit.id ? 'New password (leave blank to keep)' : 'Password (min 8 characters)'} required={!edit.id} type="password" value={edit.password} onChange={set('password')} />
      <fieldset style={{ border: '1px solid #d5deea', borderRadius: 8, padding: 12 }}>
        <legend style={{ padding: '0 6px', fontWeight: 700 }}>Assigned roles</legend>
        {roleOptions.map(([role, label]) => <label key={role} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontWeight: 400 }}>
          <input type="checkbox" checked={(edit.roles ?? (edit.role ? [edit.role] : [])).includes(role)} onChange={() => toggleAssignedRole(role)} />
          {label}
        </label>)}
      </fieldset>
      {!(edit.roles ?? (edit.role ? [edit.role] : [])).includes('admin') && (isAdmin
        ? <Select label="Organization" value={edit.organization_id ?? ''} onChange={v => setEdit(e => ({ ...e, organization_id: v ? Number(v) : null }))} options={[['', 'Select organization'], ...orgs.rows.map<[number, string]>(o => [o.OrganizationID, o.Name])]} />
        : <Input label="Organization" disabled value={currentUser?.organizationName} />)}
      <Select label="Status" value={edit.is_active ?? 1} onChange={v => setEdit(e => ({ ...e, is_active: Number(v) }))} options={[[1, 'Active'], [0, 'Inactive']]} />
    </Modal>}
  </div>
}
