import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, RefreshCw, Search } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { AuthUser } from './MasterSetupPages'

type ReportType =
  | 'available-units'
  | 'occupancy'
  | 'tenant-rent'
  | 'owner-rent'
  | 'expenses'
  | 'renewals'
  | 'building-cost'
  | 'subscription-renewals'

interface ReportDef {
  id: ReportType
  name: string
  description: string
  category: string
  columns: string[]
  keyMap: Record<string, string>
}

const REPORTS: ReportDef[] = [
  {
    id: 'available-units',
    name: 'Available Units',
    description: 'All units currently without an active tenant, by building and floor.',
    category: 'Property',
    columns: ['Building', 'Floor', 'Unit', 'Unit Code'],
    keyMap: { BuildingName: 'Building', FloorName: 'Floor', UnitName: 'Unit', UnitCode: 'Unit Code' },
  },
  {
    id: 'occupancy',
    name: 'Tenant Occupancy',
    description: 'Active and inactive tenant occupancy with ID expiry alerts.',
    category: 'Tenant',
    columns: ['Tenant', 'Status', 'Type', 'Building', 'Floor', 'Unit', 'ID Expiry'],
    keyMap: { TenantName: 'Tenant', TenantStatus: 'Status', TenantType: 'Type', BuildingName: 'Building', FloorName: 'Floor', UnitName: 'Unit', IDExpiry: 'ID Expiry' },
  },
  {
    id: 'tenant-rent',
    name: 'Tenant Rent Schedule',
    description: 'All tenant rent lines: due, paid, partially paid, overdue, and outstanding balances.',
    category: 'Financial',
    columns: ['Tenant', 'Building', 'Unit', 'Due Date', 'Type', 'Expected', 'Paid', 'Balance', 'Currency', 'Status'],
    keyMap: { TenantName: 'Tenant', BuildingName: 'Building', UnitName: 'Unit', DueDate: 'Due Date', ChargeType: 'Type', ExpectedAmount: 'Expected', PaidAmount: 'Paid', Balance: 'Balance', Currency: 'Currency', Status: 'Status' },
  },
  {
    id: 'owner-rent',
    name: 'Owner / Building Rent',
    description: 'Owner lease rent schedule: due, paid, and outstanding across all buildings.',
    category: 'Financial',
    columns: ['Building', 'Owner', 'Due Date', 'Type', 'Expected', 'Paid', 'Balance', 'Currency', 'Status'],
    keyMap: { BuildingName: 'Building', OwnerName: 'Owner', DueDate: 'Due Date', ChargeType: 'Type', ExpectedAmount: 'Expected', PaidAmount: 'Paid', Balance: 'Balance', Currency: 'Currency', Status: 'Status' },
  },
  {
    id: 'expenses',
    name: 'Building Expenses',
    description: 'Maintenance and utility expenses by building, unit, type and date range.',
    category: 'Financial',
    columns: ['Building', 'Unit', 'Type', 'Description', 'Date', 'Amount', 'Paid', 'Balance', 'Currency', 'Status'],
    keyMap: { BuildingName: 'Building', UnitName: 'Unit', ExpenseType: 'Type', Description: 'Description', ExpenseDate: 'Date', Amount: 'Amount', PaidAmount: 'Paid', Balance: 'Balance', Currency: 'Currency', Status: 'Status' },
  },
  {
    id: 'renewals',
    name: 'Lease & Tenant Renewals Due',
    description: 'Active leases nearing end date, notice date, or renewal date.',
    category: 'Operations',
    columns: ['Type', 'Building', 'Tenant', 'Version', 'Status', 'Start', 'End', 'Notice Date', 'Renewal Date', 'Monthly Rent', 'Currency'],
    keyMap: { EntityType: 'Type', BuildingID: 'Building', TenantID: 'Tenant', Version: 'Version', Status: 'Status', StartDate: 'Start', EndDate: 'End', NoticeDate: 'Notice Date', RenewalDate: 'Renewal Date', MonthlyRent: 'Monthly Rent', Currency: 'Currency' },
  },
  {
    id: 'building-cost',
    name: 'Building Cost & Valuation',
    description: 'Building valuation, construction costs and investment summary.',
    category: 'Property',
    columns: ['Building', 'Cost Type', 'Amount', 'Date'],
    keyMap: { BuildingName: 'Building', CostType: 'Cost Type', Amount: 'Amount', Date: 'Date' },
  },
  {
    id: 'subscription-renewals',
    name: 'Organization Subscription Renewals',
    description: 'Organization subscription status, renewal dates and amounts.',
    category: 'Operations',
    columns: ['Org Code', 'Name', 'City', 'Country', 'Currency', 'Status', 'Sub Status', 'Renewal Date', 'End Date', 'Amount'],
    keyMap: { OrgCode: 'Org Code', Name: 'Name', City: 'City', Country: 'Country', Currency: 'Currency', Status: 'Status', SubscStatus: 'Sub Status', SubscRenewDate: 'Renewal Date', EndDateSubsc: 'End Date', SubAmount: 'Amount' },
  },
]

const CATEGORIES = ['All', 'Financial', 'Property', 'Tenant', 'Operations']

function fmt(v: any): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  if (typeof v === 'number') return v.toLocaleString()
  return String(v)
}

function exportCsv(rows: any[], def: ReportDef) {
  if (!rows.length) return
  const keys = Object.keys(def.keyMap)
  const headers = keys.map(k => def.keyMap[k])
  const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = [
    headers.map(q).join(','),
    ...rows.map(r => keys.map(k => q(fmt(r[k]))).join(',')),
  ].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = `${def.id}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
}

function exportExcel(rows: any[], def: ReportDef) {
  if (!rows.length) return
  const keys = Object.keys(def.keyMap)
  const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const content = [keys.map(k => q(def.keyMap[k])).join('\t'), ...rows.map(row => keys.map(k => q(fmt(row[k]))).join('\t'))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], {type: 'application/vnd.ms-excel;charset=utf-8'}))
  a.download = `${def.id}-${new Date().toISOString().slice(0, 10)}.xls`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export default function ReportsFullPage({ currentUser }: { currentUser: AuthUser | null }) {
  const [activeReport, setActiveReport] = useState<ReportType>('tenant-rent')
  const [category, setCategory] = useState('All')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [organizationId, setOrganizationId] = useState('')
  const [buildingId, setBuildingId] = useState('')
  const [organizations, setOrganizations] = useState<{OrganizationID:number;Name:string}[]>([])
  const [sort, setSort] = useState<{key:string;direction:'asc'|'desc'}>({key:'',direction:'asc'})
  const canSwitchOrganization = currentUser?.role === 'admin' || currentUser?.roles?.includes('admin')

  const def = REPORTS.find(r => r.id === activeReport)!

  useEffect(() => {
    if (!canSwitchOrganization) return
    apiRequest<{data:{OrganizationID:number;Name:string}[]}>('/master/organizations').then(res => setOrganizations(res.data)).catch(() => setOrganizations([]))
  }, [canSwitchOrganization])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const qs = new URLSearchParams()
      if (startDate) qs.set('startDate', startDate)
      if (endDate) qs.set('endDate', endDate)
      if (canSwitchOrganization && organizationId) qs.set('organizationId', organizationId)
      if (buildingId && ['available-units','occupancy','tenant-rent','owner-rent','expenses'].includes(activeReport)) qs.set('buildingId', buildingId)
      const url = `/reports/${activeReport}${qs.size ? `?${qs}` : ''}`
      const res = await apiRequest<{ data: any[] }>(url)
      setRows(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load report data')
    } finally {
      setLoading(false)
    }
  }, [activeReport, startDate, endDate, organizationId, buildingId, canSwitchOrganization])

  useEffect(() => { void load() }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter(row =>
      Object.values(row).some(v => String(v ?? '').toLowerCase().includes(q))
    )
  }, [rows, query])

  const visibleReports = REPORTS.filter(r =>
    (category === 'All' || r.category === category) &&
    (!query.trim() || r.name.toLowerCase().includes(query.trim().toLowerCase()))
  )
  const sortedFiltered = useMemo(() => {
    if (!sort.key) return filtered
    return [...filtered].sort((a,b) => {
      const av=a[sort.key], bv=b[sort.key], an=Number(av), bn=Number(bv)
      const cmp=av!==''&&bv!==''&&Number.isFinite(an)&&Number.isFinite(bn)?an-bn:String(av??'').localeCompare(String(bv??''),undefined,{numeric:true,sensitivity:'base'})
      return sort.direction==='asc'?cmp:-cmp
    })
  }, [filtered, sort])

  const catColor: Record<string, string> = {
    Financial: '#3b82f6', Property: '#8b5cf6', Tenant: '#10b981', Operations: '#f59e0b',
  }

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1300, margin: '0 auto', fontFamily: 'Inter,ui-sans-serif,system-ui,sans-serif' }}>
      {/* Header */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.15em', color: '#3b82f6', textTransform: 'uppercase', marginBottom: 4 }}>CityApp · Reports</div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#1a3155', letterSpacing: '-.03em' }}>Reports & Exports</h1>
        <p style={{ margin: '5px 0 0', fontSize: 13, color: '#6b7280' }}>Live data from your database — filter, view, and export.</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: 20, alignItems: 'start' }}>

        {/* Sidebar */}
        <div style={{ background: '#fff', border: '1px solid #e3eaf5', borderRadius: 14, overflow: 'hidden' }}>
          <div style={{ padding: '12px 14px 8px', borderBottom: '1px solid #f0f4fa' }}>
            <div style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#9ca3af' }} />
              <input
                style={{ width: '100%', boxSizing: 'border-box', paddingLeft: 28, paddingRight: 10, height: 34, border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 12, background: '#f9fafb', outline: 'none' }}
                placeholder="Search reports…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </div>
          </div>
          <div style={{ padding: '8px 10px', display: 'flex', flexWrap: 'wrap', gap: 4, borderBottom: '1px solid #f0f4fa' }}>
            {CATEGORIES.map(c => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                style={{ border: 'none', borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer', background: category === c ? '#eff6ff' : 'transparent', color: category === c ? '#2563eb' : '#6b7280' }}
              >
                {c}
              </button>
            ))}
          </div>
          <nav style={{ padding: 8 }}>
            {visibleReports.map(r => (
              <button
                key={r.id}
                onClick={() => { setActiveReport(r.id); setQuery('') }}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%', padding: '10px 12px', borderRadius: 10,
                  border: 'none', marginBottom: 2, cursor: 'pointer', textAlign: 'left',
                  background: activeReport === r.id ? '#eff6ff' : 'transparent',
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: activeReport === r.id ? '#2563eb' : '#1e3a5f' }}>{r.name}</span>
                <span style={{ fontSize: 10, color: activeReport === r.id ? '#93c5fd' : '#9ca3af', marginTop: 2 }}>
                  <span style={{ display: 'inline-block', background: `${catColor[r.category]}18`, color: catColor[r.category], padding: '1px 6px', borderRadius: 4, fontWeight: 700 }}>{r.category}</span>
                </span>
              </button>
            ))}
          </nav>
        </div>

        {/* Main panel */}
        <div>
          <div style={{ background: '#fff', border: '1px solid #e3eaf5', borderRadius: 14, overflow: 'hidden' }}>
            {/* Panel header */}
            <div style={{ padding: '16px 20px 12px', borderBottom: '1px solid #f0f4fa', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#1a3155' }}>{def.name}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#6b7280' }}>{def.description}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {canSwitchOrganization && <select aria-label="Organization scope" value={organizationId} onChange={e=>setOrganizationId(e.target.value)} style={{border:'1px solid #e5e7eb',borderRadius:7,padding:'5px 8px',fontSize:11,background:'#fff'}}><option value="">All organizations</option>{organizations.map(org=><option key={org.OrganizationID} value={org.OrganizationID}>{org.Name}</option>)}</select>}
                {['available-units','occupancy','tenant-rent','owner-rent','expenses'].includes(activeReport) && <select aria-label="Building filter" value={buildingId} onChange={e=>setBuildingId(e.target.value)} style={{border:'1px solid #e5e7eb',borderRadius:7,padding:'5px 8px',fontSize:11,background:'#fff'}}><option value="">All buildings</option>{[...new Map(rows.filter(row=>row.BuildingID&&row.BuildingName).map(row=>[String(row.BuildingID),String(row.BuildingName)])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}
                {/* Date range filters */}
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                  <span style={{ color: '#6b7280' }}>From</span>
                  <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={{ border: '1px solid #e5e7eb', borderRadius: 7, padding: '5px 8px', fontSize: 11, background: '#fff' }} />
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                  <span style={{ color: '#6b7280' }}>To</span>
                  <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} style={{ border: '1px solid #e5e7eb', borderRadius: 7, padding: '5px 8px', fontSize: 11, background: '#fff' }} />
                </label>
                <button
                  onClick={() => void load()}
                  style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', border: '1px solid #e5e7eb', borderRadius: 9, background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', color: '#374151' }}
                >
                  <RefreshCw size={12} /> Refresh
                </button>
                <button
                  onClick={() => exportCsv(sortedFiltered, def)}
                  disabled={!filtered.length}
                  style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 14px', border: 'none', borderRadius: 9, background: filtered.length ? '#3b82f6' : '#e5e7eb', color: filtered.length ? '#fff' : '#9ca3af', fontSize: 11, fontWeight: 700, cursor: filtered.length ? 'pointer' : 'default' }}
                >
                  <Download size={12} /> Export CSV
                </button>
                <button onClick={() => exportExcel(sortedFiltered,def)} disabled={!sortedFiltered.length} style={{display:'flex',alignItems:'center',gap:5,padding:'7px 12px',border:'1px solid #dbe3ef',borderRadius:9,background:'#fff',fontSize:11,fontWeight:700,cursor:sortedFiltered.length?'pointer':'default',color:sortedFiltered.length?'#374151':'#9ca3af'}}>Export Excel</button>
                <button
                  onClick={() => window.print()}
                  disabled={!filtered.length}
                  style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 14px', border: '1px solid #dbe3ef', borderRadius: 9, background: '#fff', color: filtered.length ? '#374151' : '#9ca3af', fontSize: 11, fontWeight: 700, cursor: filtered.length ? 'pointer' : 'default' }}
                >
                  Print / PDF
                </button>
              </div>
            </div>

            {/* Search bar + count */}
            <div style={{ padding: '10px 20px', borderBottom: '1px solid #f0f4fa', display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ position: 'relative', flex: 1, maxWidth: 320 }}>
                <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#9ca3af' }} />
                <input
                  style={{ width: '100%', boxSizing: 'border-box', paddingLeft: 30, height: 34, border: '1px solid #e5e7eb', borderRadius: 9, fontSize: 12, background: '#f9fafb', outline: 'none' }}
                  placeholder="Filter results…"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
              </div>
              <span style={{ fontSize: 12, color: '#9ca3af' }}>
                {loading ? 'Loading…' : `${filtered.length.toLocaleString()} row${filtered.length !== 1 ? 's' : ''}`}
              </span>
            </div>

            {error && (
              <div style={{ padding: '12px 20px', background: '#fef2f2', color: '#dc2626', fontSize: 13, borderBottom: '1px solid #fecaca' }}>
                {error}
                <button onClick={() => void load()} style={{ marginLeft: 10, fontWeight: 700, textDecoration: 'underline', background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }}>Retry</button>
              </div>
            )}

            {/* Table */}
            <div style={{ overflowX: 'auto', maxHeight: 540 }}>
              {loading ? (
                <div style={{ padding: 48, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>Loading report data…</div>
              ) : filtered.length === 0 ? (
                <div style={{ padding: 48, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>No data found for the selected filters.</div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e5e7eb' }}>
                      {def.columns.map(col => (
                        <th key={col} onClick={()=>{const key=Object.keys(def.keyMap).find(k=>def.keyMap[k]===col)||col;setSort(prev=>({key,direction:prev.key===key&&prev.direction==='asc'?'desc':'asc'}))}} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 10, fontWeight: 800, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '.06em', whiteSpace: 'nowrap',cursor:'pointer' }}>{col}{sort.key===(Object.keys(def.keyMap).find(k=>def.keyMap[k]===col)||col)?(sort.direction==='asc'?' ▲':' ▼'):''}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedFiltered.slice(0, 1000).map((row, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid #f4f7fb', background: i % 2 === 0 ? '#fff' : '#fafbfd' }}>
                        {Object.keys(def.keyMap).map(key => {
                          const v = row[key]
                          const label = fmt(v)
                          const isStatus = key === 'Status' || key === 'TenantStatus'
                          const isMoney = ['ExpectedAmount', 'PaidAmount', 'Balance', 'Amount', 'MonthlyRent', 'SubAmount'].includes(key)
                          const currency = row.Currency ?? row.currency ?? ''
                          return (
                            <td key={key} style={{ padding: '9px 12px', color: '#374151', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                              {isStatus ? (
                                <span style={{
                                  padding: '2px 10px', borderRadius: 20, fontSize: 10, fontWeight: 700,
                                  background: v === 'Paid' ? '#dcfce7' : v === 'Pending' ? '#fef9c3' : v === 'Partially Paid' ? '#dbeafe' : v === 'Active' ? '#dcfce7' : '#f4f4f5',
                                  color: v === 'Paid' ? '#16a34a' : v === 'Pending' ? '#854d0e' : v === 'Partially Paid' ? '#1d4ed8' : v === 'Active' ? '#16a34a' : '#6b7280',
                                }}>{label}</span>
                              ) : isMoney && v !== null && v !== undefined ? (
                                <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{currency ? `${currency} ` : ''}{Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                              ) : label}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                    {filtered.length > 1000 && (
                      <tr>
                        <td colSpan={def.columns.length} style={{ padding: '10px 12px', textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>
                          Showing 1,000 of {filtered.length.toLocaleString()} rows — export CSV to get all data.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
