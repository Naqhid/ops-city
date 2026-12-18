import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, Download, Filter, RefreshCw, Table2 } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { AuthUser } from './MasterSetupPages'
import { PageHeader } from '../shared'
import '../styles/reports.css'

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

const CATEGORY_BADGE: Record<string, string> = { Financial: 'blue', Property: 'violet', Tenant: 'green', Operations: 'amber' }

function statusTone(v: any): string {
  if (v === 'Paid' || v === 'Active') return 'green'
  if (v === 'Pending') return 'amber'
  if (v === 'Partially Paid') return 'blue'
  return ''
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

  const sortKeyFor = (col: string) => Object.keys(def.keyMap).find(k => def.keyMap[k] === col) || col

  return (
    <div className="page-stack bm-root">
      <PageHeader title="Reports & Exports" subtitle="Live data from your database — filter, view, and export." />

      <div className="rp-layout">
        {/* Report list */}
        <section className="bm-section">
          <header><span><BarChart3 size={18} /></span><div><h3>Reports</h3><p>Choose a report to view.</p></div></header>
          <label className="bm-field"><span>Search</span>
            <input placeholder="Search reports…" value={query} onChange={e => setQuery(e.target.value)} />
          </label>
          <div className="bm-tabs rp-cats">
            {CATEGORIES.map(c => (
              <button key={c} className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </div>
          <nav className="rp-report-list">
            {visibleReports.map(r => (
              <button key={r.id} className={activeReport === r.id ? 'active' : ''} onClick={() => { setActiveReport(r.id); setQuery('') }}>
                <span>{r.name}</span>
                <span className={`rp-pill ${CATEGORY_BADGE[r.category] ?? ''}`}>{r.category}</span>
              </button>
            ))}
          </nav>
        </section>

        <div className="page-stack rp-main">
          {/* Filters */}
          <section className="bm-section">
            <header><span><Filter size={18} /></span><div><h3>{def.name}</h3><p>{def.description}</p></div></header>
            <div className="bm-fields">
              {canSwitchOrganization && <label className="bm-field"><span>Organization</span><select aria-label="Organization scope" value={organizationId} onChange={e=>setOrganizationId(e.target.value)}><option value="">All organizations</option>{organizations.map(org=><option key={org.OrganizationID} value={org.OrganizationID}>{org.Name}</option>)}</select></label>}
              {['available-units','occupancy','tenant-rent','owner-rent','expenses'].includes(activeReport) && <label className="bm-field"><span>Building</span><select aria-label="Building filter" value={buildingId} onChange={e=>setBuildingId(e.target.value)}><option value="">All buildings</option>{[...new Map(rows.filter(row=>row.BuildingID&&row.BuildingName).map(row=>[String(row.BuildingID),String(row.BuildingName)])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}
              <label className="bm-field"><span>From</span><input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
              <label className="bm-field"><span>To</span><input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></label>
            </div>
            <div className="rp-toolbar rp-actions">
              <button className="secondary-btn" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>
              <button className="secondary-btn" onClick={() => exportCsv(sortedFiltered, def)} disabled={!filtered.length}><Download size={15} /> Export CSV</button>
              <button className="secondary-btn" onClick={() => exportExcel(sortedFiltered,def)} disabled={!sortedFiltered.length}><Download size={15} /> Export Excel</button>
              <button className="secondary-btn" onClick={() => window.print()} disabled={!filtered.length}>Print / PDF</button>
            </div>
          </section>

          {/* Results */}
          <section className="bm-section">
            <header><span><Table2 size={18} /></span><div><h3>Results</h3><p>Click a column heading to sort.</p></div></header>
            <div className="rp-toolbar">
              <label className="search"><input aria-label="Filter results" placeholder="Filter results…" value={query} onChange={e => setQuery(e.target.value)} /></label>
              <span className="tm-count">{loading ? 'Loading…' : <>Rows <b>{filtered.length.toLocaleString()}</b></>}</span>
            </div>

            {error && (
              <div className="rp-error">
                {error}
                <button onClick={() => void load()}>Retry</button>
              </div>
            )}

            {loading ? (
              <div className="rp-empty">Loading report data…</div>
            ) : filtered.length === 0 ? (
              <div className="rp-empty">No data found for the selected filters.</div>
            ) : (
              <div className="bm-table-scroll rp-scroll">
                <table className="rp-table">
                  <thead>
                    <tr>
                      {def.columns.map(col => (
                        <th key={col} className="sortable" onClick={()=>{const key=sortKeyFor(col);setSort(prev=>({key,direction:prev.key===key&&prev.direction==='asc'?'desc':'asc'}))}}>{col}{sort.key===sortKeyFor(col)?(sort.direction==='asc'?' ▲':' ▼'):''}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedFiltered.slice(0, 1000).map((row, i) => (
                      <tr key={i}>
                        {Object.keys(def.keyMap).map(key => {
                          const v = row[key]
                          const label = fmt(v)
                          const isStatus = key === 'Status' || key === 'TenantStatus'
                          const isMoney = ['ExpectedAmount', 'PaidAmount', 'Balance', 'Amount', 'MonthlyRent', 'SubAmount'].includes(key)
                          const currency = row.Currency ?? row.currency ?? ''
                          return (
                            <td key={key} className={isMoney ? 'num' : undefined}>
                              {isStatus ? (
                                <span className={`rp-pill ${statusTone(v)}`}>{label}</span>
                              ) : isMoney && v !== null && v !== undefined ? (
                                <b>{currency ? `${currency} ` : ''}{Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
                              ) : label}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                    {filtered.length > 1000 && (
                      <tr>
                        <td colSpan={def.columns.length} className="rp-muted" style={{ textAlign: 'center' }}>
                          Showing 1,000 of {filtered.length.toLocaleString()} rows — export CSV to get all data.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
