import React, { useEffect, useMemo, useState } from 'react'
import { apiGet } from '../api/client'
import { Download, FileUp, Pencil, Plus, Search, Trash2, WalletCards, X } from 'lucide-react'
import { apiBlob, apiRequest, apiUpload } from '../lib/api'
import { PageHeader, TableWrap, TableHead, Th } from '../shared'
import { confirmDialog, promptDialog } from '../lib/dialog'

type AnyRow = Record<string, any>
type ExpenseRow = {
  id: number; year: string; month: string; date: string; type: string
  electricityReading?: string; waterReading?: string
  currency: string; totalAmount: string; payingAmount: string; balance: string
  buildingId: string; status: string; description: string; isWorkflowExpense: boolean
}
type AttachRow = { id: number; name: string; contentType: string; title: string | null; docType: string | null; createdDate: string }

const val = (row: AnyRow, ...keys: string[]) => {
  const k = keys.find(key => row?.[key] !== undefined && row?.[key] !== null)
  return k ? row[k] : ''
}

const expenseTypes = ['Maintenance', 'General Building Expense', 'Electricity', 'Water', 'Other']
const paymentMethods = ['Bank Transfer', 'Cash', 'Online', 'Cheque', 'Credit Card', 'Debit Card']
const docTypes = ['Invoice', 'Payment Receipt', 'Quotation', 'Photo', 'Work Order', 'Other']

export function BuildingExpensesPage(props: { query?: string; setQuery?: (v: string) => void; initialBuildingId?: number }) {
  const [tab, setTab] = useState<'expenses' | 'maintenance'>('expenses')
  const [unit, setUnit] = useState('')
  const [buildingId, setBuildingId] = useState(props.initialBuildingId ? String(props.initialBuildingId) : '')
  const [search, setSearch] = useState(props.query || '')
  const [pageSize, setPageSize] = useState('25')
  const [page, setPage] = useState(1)
  const [records, setRecords] = useState<AnyRow[]>([])
  const [buildings, setBuildings] = useState<AnyRow[]>([])
  const [units, setUnits] = useState<AnyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  // create
  const [createOpen, setCreateOpen] = useState(false)
  const [draft, setDraft] = useState({ buildingId: '', unitId: '', type: 'Maintenance', description: '', date: new Date().toISOString().slice(0, 10), amount: '', currency: 'QAR', reference: '', comments: '' })

  // edit
  const [editingExpense, setEditingExpense] = useState<ExpenseRow | null>(null)
  const [editDraft, setEditDraft] = useState({ type: '', description: '', date: '', amount: '', currency: '', reference: '', comments: '' })

  // pay
  const [paying, setPaying] = useState<ExpenseRow | null>(null)
  const [payment, setPayment] = useState({ amount: '', date: new Date().toISOString().slice(0, 10), method: 'Bank Transfer', bank: '', debitCredit: '', reference: '', comments: '' })

  // adjustment
  const [adjusting, setAdjusting] = useState<ExpenseRow | null>(null)
  const [adjForm, setAdjForm] = useState({ description: '', amount: '', reason: '' })

  // attachments
  const [attachPanel, setAttachPanel] = useState<ExpenseRow | null>(null)
  const [attachRows, setAttachRows] = useState<AttachRow[]>([])
  const [attachLoading, setAttachLoading] = useState(false)
  const [attachTitle, setAttachTitle] = useState('')
  const [attachDocType, setAttachDocType] = useState('Invoice')
  const [attachFile, setAttachFile] = useState<File | null>(null)

  async function load() {
    setLoading(true); setError('')
    try {
      const [workflowResponse, buildingResponse, unitResponse] = await Promise.all([
        apiRequest<{ data: AnyRow[] }>('/workflows/expenses'),
        apiGet<AnyRow[]>('/buildings?limit=100'),
        apiGet<AnyRow[]>('/units?limit=100')
      ])
      setRecords(workflowResponse.data || [])
      setBuildings(buildingResponse || [])
      setUnits(unitResponse || [])
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load expense records.') }
    finally { setLoading(false) }
  }

  useEffect(() => { void load() }, [])

  const selectedBuilding = buildings.find(b => String(val(b, 'BuildingID', 'id')) === buildingId)
  const availableUnits = units.filter(u => !buildingId || String(val(u, 'Building_BuildingID', 'BuildingID')) === buildingId)
  const electricity = val(selectedBuilding || {}, 'ElectricityNumber') || ''
  const water = val(selectedBuilding || {}, 'WaterNumber') || ''

  const activeRows: ExpenseRow[] = useMemo(() => records.filter(r => {
    const type = String(val(r, 'ExpenseType', 'Type', 'type')).toLowerCase()
    return tab === 'maintenance' ? type.includes('maint') : !type.includes('maint')
  }).filter(r => {
    if (buildingId && String(val(r, 'BuildingID', 'buildingId')) !== buildingId) return false
    if (unit && String(val(r, 'UnitID', 'unitId')) !== unit) return false
    return true
  }).map((r) => {
    const date = String(val(r, 'ExpenseDate', 'Date', 'date') || '')
    const d = date ? new Date(date) : null
    const amount = String(val(r, 'Amount', 'amount') ?? '')
    return {
      id: Number(val(r, 'ExpenseID', 'CostID', 'id')),
      year: d && !Number.isNaN(d.getTime()) ? String(d.getFullYear()) : '',
      month: d && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { month: 'long' }) : '',
      date,
      type: String(val(r, 'ExpenseType', 'Type', 'type')),
      currency: String(val(r, 'Currency', 'currency') || ''),
      totalAmount: amount,
      payingAmount: String(val(r, 'PaidAmount', 'PayingAmount', 'payingAmount') || '0'),
      balance: String(val(r, 'Balance', 'balance') || amount),
      buildingId: String(val(r, 'BuildingID', 'buildingId') || ''),
      status: String(val(r, 'Status', 'status') || 'Pending'),
      description: String(val(r, 'Description', 'description') || ''),
      electricityReading: String(val(r, 'ElectricityReading') || ''),
      waterReading: String(val(r, 'WaterReading') || ''),
      isWorkflowExpense: val(r, 'ExpenseID') !== '',
    }
  }), [records, tab, buildingId, unit])

  const filtered = useMemo(() =>
    activeRows.filter(row =>
      `${row.type} ${row.description} ${row.date} ${row.currency} ${row.year} ${row.month}`.toLowerCase().includes(search.toLowerCase())
    ), [activeRows, search])

  const visible = filtered.slice((page - 1) * Number(pageSize), page * Number(pageSize))
  const updateSearch = (v: string) => { setSearch(v); setPage(1); props.setQuery?.(v) }

  const createExpense = async (e: React.FormEvent) => {
    e.preventDefault(); setError('')
    try {
      await apiRequest('/workflows/expenses', {
        method: 'POST',
        body: JSON.stringify({
          BuildingID: Number(draft.buildingId || buildingId),
          UnitID: draft.unitId ? Number(draft.unitId) : null,
          ExpenseType: draft.type,
          Description: draft.description,
          ExpenseDate: draft.date,
          Amount: Number(draft.amount),
          Currency: draft.currency,
          Reference: draft.reference || null,
          Comments: draft.comments || null,
        })
      })
      setCreateOpen(false)
      setDraft(v => ({ ...v, description: '', amount: '', reference: '', comments: '' }))
      setMessage('Expense saved.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save expense') }
  }

  const openEdit = (row: ExpenseRow) => {
    setEditingExpense(row)
    setEditDraft({ type: row.type, description: row.description, date: row.date.slice(0, 10), amount: row.totalAmount, currency: row.currency, reference: '', comments: '' })
  }

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingExpense) return
    setError('')
    try {
      await apiRequest(`/workflows/expenses/${editingExpense.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ExpenseType: editDraft.type,
          Description: editDraft.description,
          ExpenseDate: editDraft.date,
          Amount: Number(editDraft.amount),
          Currency: editDraft.currency,
          Reference: editDraft.reference || null,
          Comments: editDraft.comments || null,
        })
      })
      setEditingExpense(null)
      setMessage('Expense updated.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save edit') }
  }

  const recordPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!paying) return
    setError('')
    try {
      await apiRequest(`/workflows/expenses/${paying.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          Amount: Number(payment.amount),
          PaymentDate: payment.date,
          PaymentMethod: payment.method,
          BankAccount: payment.bank || null,
          DebitCreditItem: payment.debitCredit || null,
          Reference: payment.reference || null,
          Comments: payment.comments || null,
        })
      })
      setPaying(null)
      setPayment({ amount: '', date: new Date().toISOString().slice(0, 10), method: 'Bank Transfer', bank: '', debitCredit: '', reference: '', comments: '' })
      setMessage('Payment recorded.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record payment') }
  }

  const recordAdjustment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!adjusting) return
    setError('')
    try {
      await apiRequest(`/workflows/expenses/${adjusting.id}/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          Amount: Number(adjForm.amount),
          Reason: adjForm.reason,
          Description: adjForm.description,
        })
      })
      setAdjusting(null)
      setAdjForm({ description: '', amount: '', reason: '' })
      setMessage('Adjustment recorded.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record adjustment') }
  }

  const deleteExpense = async (row: ExpenseRow) => {
    if (!(await confirmDialog(`Delete expense #${row.id}? This permanently removes the unpaid expense.`))) return
    setError('')
    try {
      await apiRequest(`/workflows/expenses/${row.id}`, { method: 'DELETE' })
      setMessage('Expense deleted.')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete expense')
    }
  }

  // ── Attachments ──────────────────────────────────────────────────────────────
  const openAttachPanel = async (row: ExpenseRow) => {
    setAttachPanel(row)
    setAttachRows([])
    setAttachLoading(true)
    try {
      // Expense attachments are stored as building attachments linked by expenseId via query
      const res = await apiRequest<{ data: AttachRow[] }>(`/attachments?buildingId=${row.buildingId}&expenseId=${row.id}`)
      setAttachRows(res.data || [])
    } catch {
      // If endpoint doesn't support expenseId filter, fall back to building-level attachments
      try {
        const res = await apiRequest<{ data: AttachRow[] }>(`/attachments?buildingId=${row.buildingId}`)
        setAttachRows(res.data || [])
      } catch { setAttachRows([]) }
    } finally { setAttachLoading(false) }
  }

  const uploadAttachment = async () => {
    if (!attachPanel || !attachFile) { setError('Select a file first.'); return }
    setError('')
    try {
      const form = new FormData()
      form.append('file', attachFile)
      form.append('title', attachTitle)
      form.append('docType', attachDocType)
      form.append('entityType', 'expense')
      form.append('entityId', String(attachPanel.id))
      await apiUpload<unknown>(`/tenant-documents?tenantId=${attachPanel.id}`, form)
      setAttachTitle('')
      setAttachFile(null)
      setMessage('Attachment uploaded.')
      await openAttachPanel(attachPanel)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not upload attachment') }
  }

  const downloadAttachment = async (attachId: number, name: string) => {
    try {
      const blob = await apiBlob(`/attachments/${attachId}/file`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = name; a.click()
      URL.revokeObjectURL(url)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not download file') }
  }

  const headers = ['#', 'Year', 'Month', 'Date', 'Expense Type',
    ...(tab === 'expenses' ? ['Electricity Reading', 'Water Reading'] : []),
    'Currency', 'Total Amount', 'Paying Amount', 'Balance', 'Status'
  ]
  const colCount = headers.length
  const pageCount = Math.max(1, Math.ceil(filtered.length / Number(pageSize)))

  const inp = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100'
  const lbl = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500'

  return (
    <div className="page-stack">
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}
      {message && (
        <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700 flex justify-between">
          <span>{message}</span>
          <button onClick={() => setMessage('')} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      <PageHeader title="Building Expenses" subtitle="Review W/E and maintenance expenses by building and unit." />

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'expenses'} className={tab === 'expenses' ? 'active' : ''} onClick={() => { setTab('expenses'); setPage(1) }}>W/E Expenses</button>
        <button type="button" role="tab" aria-selected={tab === 'maintenance'} className={tab === 'maintenance' ? 'active' : ''} onClick={() => { setTab('maintenance'); setPage(1) }}>Maintenance</button>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Expense records</h2>
            <p>Utilities and maintenance costs for the selected property.</p>
          </div>
          <button type="button" className="primary-btn" onClick={() => setCreateOpen(v => !v)}>
            <Plus size={16} /> Create expense
          </button>
        </div>

        {/* Create form */}
        {createOpen && (
          <form onSubmit={createExpense} style={{ marginTop: 16, padding: 16, border: '1px solid #dbe3ee', borderRadius: 8 }} className="space-y-4">
            <h3 style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>New expense</h3>
            <div className="form-grid three">
              <label className="field-wrap">
                <span>Building *</span>
                <select required value={draft.buildingId || buildingId} onChange={e => setDraft(v => ({ ...v, buildingId: e.target.value, unitId: '' }))}>
                  <option value="">Select building</option>
                  {buildings.map(b => <option key={val(b, 'BuildingID', 'id')} value={val(b, 'BuildingID', 'id')}>{val(b, 'BuildingName', 'Name', 'BlCode')}</option>)}
                </select>
              </label>
              <label className="field-wrap">
                <span>Unit (optional)</span>
                <select value={draft.unitId} onChange={e => setDraft(v => ({ ...v, unitId: e.target.value }))}>
                  <option value="">Building level</option>
                  {units.map(u => <option key={val(u, 'UnitID')} value={val(u, 'UnitID')}>{val(u, 'UnitName', 'UnitCode')}</option>)}
                </select>
              </label>
              <label className="field-wrap">
                <span>Expense type *</span>
                <select value={draft.type} onChange={e => setDraft(v => ({ ...v, type: e.target.value }))}>
                  {expenseTypes.map(t => <option key={t}>{t}</option>)}
                </select>
              </label>
              <label className="field-wrap">
                <span>Description *</span>
                <input required value={draft.description} onChange={e => setDraft(v => ({ ...v, description: e.target.value }))} />
              </label>
              <label className="field-wrap">
                <span>Expense date *</span>
                <input required type="date" value={draft.date} onChange={e => setDraft(v => ({ ...v, date: e.target.value }))} />
              </label>
              <label className="field-wrap">
                <span>Amount *</span>
                <input required type="number" min="0.01" step="0.01" value={draft.amount} onChange={e => setDraft(v => ({ ...v, amount: e.target.value }))} />
              </label>
              <label className="field-wrap">
                <span>Currency *</span>
                <input required maxLength={10} value={draft.currency} onChange={e => setDraft(v => ({ ...v, currency: e.target.value.toUpperCase() }))} />
              </label>
              <label className="field-wrap">
                <span>Reference</span>
                <input value={draft.reference} onChange={e => setDraft(v => ({ ...v, reference: e.target.value }))} />
              </label>
              <label className="field-wrap">
                <span>Comments</span>
                <input value={draft.comments} onChange={e => setDraft(v => ({ ...v, comments: e.target.value }))} />
              </label>
            </div>
            <div className="flex gap-2">
              <button type="submit" className="primary-btn">Save expense</button>
              <button type="button" className="secondary-btn" onClick={() => setCreateOpen(false)}>Cancel</button>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="form-grid four" style={{ marginTop: 18 }}>
          <label className="field-wrap"><span>Electricity Number</span><input readOnly value={electricity} /></label>
          <label className="field-wrap"><span>Water Number</span><input readOnly value={water} /></label>
          <label className="field-wrap">
            <span>Building</span>
            <select value={buildingId} onChange={e => { setBuildingId(e.target.value); setUnit(''); setPage(1) }}>
              <option value="">All buildings</option>
              {buildings.map(b => <option key={val(b, 'BuildingID', 'id')} value={val(b, 'BuildingID', 'id')}>{val(b, 'BuildingName', 'Name', 'BlCode')}</option>)}
            </select>
          </label>
          <label className="field-wrap">
            <span>Unit</span>
            <select value={unit} onChange={e => { setUnit(e.target.value); setPage(1) }}>
              <option value="">All units</option>
              {availableUnits.map(u => <option key={val(u, 'UnitID')} value={val(u, 'UnitID')}>{val(u, 'UnitName', 'UnitCode')}</option>)}
            </select>
          </label>
        </div>

        <div className="toolbar" style={{ paddingBottom: 0, marginTop: 16 }}>
          <label>Show <select value={pageSize} onChange={e => { setPageSize(e.target.value); setPage(1) }}><option>10</option><option>25</option><option>50</option><option>100</option></select> entries</label>
          <label className="search"><Search size={15} /><input value={search} onChange={e => updateSearch(e.target.value)} placeholder="Search expenses" /></label>
        </div>

        <div style={{ marginTop: 14 }}>
          <TableWrap>
            <TableHead>
              {headers.map(h => <Th key={h}>{h}</Th>)}
              <Th>Actions</Th>
            </TableHead>
            <tbody>
              {loading
                ? <tr><td className="empty-row" colSpan={colCount + 1}>Loading expense records…</td></tr>
                : visible.length === 0
                  ? <tr><td className="empty-row" colSpan={colCount + 1}>No expenses match the current filters.</td></tr>
                  : visible.map(row => (
                    <tr key={`w-${row.id}`}>
                      <td>{row.id}</td>
                      <td>{row.year || '—'}</td>
                      <td>{row.month || '—'}</td>
                      <td>{row.date ? row.date.slice(0, 10) : '—'}</td>
                      <td>{row.type || '—'}</td>
                      {tab === 'expenses' && <>
                        <td>{row.electricityReading || '—'}</td>
                        <td>{row.waterReading || '—'}</td>
                      </>}
                      <td>{row.currency || '—'}</td>
                      <td>{row.totalAmount || '—'}</td>
                      <td>{row.payingAmount || '—'}</td>
                      <td>{row.balance || '—'}</td>
                      <td>
                        <span style={{
                          background: row.status === 'Paid' ? '#f0fdf4' : row.status === 'Partially Paid' ? '#fefce8' : '#f8fafc',
                          color: row.status === 'Paid' ? '#16a34a' : row.status === 'Partially Paid' ? '#ca8a04' : '#64748b',
                          borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 700
                        }}>{row.status}</span>
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1">
                          {Number(row.balance) > 0 && row.isWorkflowExpense && (
                            <button
                              type="button"
                              title="Record payment"
                              onClick={() => { setPayment(p => ({ ...p, amount: row.balance })); setPaying(row) }}
                              className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                            >
                              <WalletCards size={12} /> Pay
                            </button>
                          )}
                          {row.status !== 'Paid' && row.isWorkflowExpense && (
                            <button
                              type="button"
                              title="Edit expense"
                              onClick={() => openEdit(row)}
                              className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-100"
                            >
                              <Pencil size={14} aria-label="Edit" />
                            </button>
                          )}
                          {Number(row.payingAmount) === 0 && row.isWorkflowExpense && (
                            <button
                              type="button"
                              title="Delete unpaid expense"
                              onClick={() => void deleteExpense(row)}
                              className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 size={14} aria-label="Delete" />
                            </button>
                          )}
                          {row.isWorkflowExpense && (
                            <button
                              type="button"
                              title="Add adjustment"
                              onClick={() => { setAdjusting(row); setAdjForm({ description: '', amount: '', reason: '' }) }}
                              className="inline-flex items-center gap-1 rounded bg-purple-50 px-2 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100"
                            >
                              ± Adjust
                            </button>
                          )}
                          {row.isWorkflowExpense && (
                            <button
                              type="button"
                              title="Manage attachments"
                              onClick={() => void openAttachPanel(row)}
                              className="inline-flex items-center gap-1 rounded bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <FileUp size={12} /> Docs
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
              }
            </tbody>
          </TableWrap>
        </div>

        <div className="pagination" style={{ paddingTop: 15 }}>
          <span>Showing {filtered.length ? `${(page - 1) * Number(pageSize) + 1} to ${Math.min(page * Number(pageSize), filtered.length)} of ${filtered.length}` : '0 to 0 of 0'} entries</span>
          <div>
            <button type="button" disabled={page === 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</button>
            <button type="button" className="current">{page}</button>
            <button type="button" disabled={page >= pageCount} onClick={() => setPage(p => Math.min(pageCount, p + 1))}>Next</button>
          </div>
        </div>
      </section>

      {/* ── Payment modal ── */}
      {paying && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={recordPayment}>
            <div className="modal-head">
              <h2>Record payment — Expense #{paying.id}</h2>
              <button type="button" onClick={() => setPaying(null)} aria-label="Close">×</button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
              <label className="field-wrap"><span>Amount * (balance: {paying.balance})</span><input required type="number" min="0.01" step="0.01" max={paying.balance} value={payment.amount} onChange={e => setPayment(v => ({ ...v, amount: e.target.value }))} /></label>
              <label className="field-wrap"><span>Payment date *</span><input required type="date" value={payment.date} onChange={e => setPayment(v => ({ ...v, date: e.target.value }))} /></label>
              <label className="field-wrap"><span>Method *</span><select required value={payment.method} onChange={e => setPayment(v => ({ ...v, method: e.target.value }))}>{paymentMethods.map(m => <option key={m}>{m}</option>)}</select></label>
              <label className="field-wrap"><span>Bank / account</span><input value={payment.bank} onChange={e => setPayment(v => ({ ...v, bank: e.target.value }))} /></label>
              <label className="field-wrap"><span>Debit / credit item</span><input value={payment.debitCredit} onChange={e => setPayment(v => ({ ...v, debitCredit: e.target.value }))} /></label>
              <label className="field-wrap"><span>Reference</span><input value={payment.reference} onChange={e => setPayment(v => ({ ...v, reference: e.target.value }))} /></label>
              <label className="field-wrap"><span>Comments</span><textarea value={payment.comments} onChange={e => setPayment(v => ({ ...v, comments: e.target.value }))} /></label>
            </div>
            <div className="modal-foot">
              <button type="button" className="secondary-btn" onClick={() => setPaying(null)}>Cancel</button>
              <button type="submit" className="primary-btn">Record payment</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Edit modal ── */}
      {editingExpense && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={saveEdit}>
            <div className="modal-head">
              <h2>Edit expense #{editingExpense.id}</h2>
              <button type="button" onClick={() => setEditingExpense(null)} aria-label="Close">×</button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
              <label className="field-wrap"><span>Expense type</span><select value={editDraft.type} onChange={e => setEditDraft(v => ({ ...v, type: e.target.value }))}>{expenseTypes.map(t => <option key={t}>{t}</option>)}</select></label>
              <label className="field-wrap"><span>Description</span><input value={editDraft.description} onChange={e => setEditDraft(v => ({ ...v, description: e.target.value }))} /></label>
              <label className="field-wrap"><span>Date</span><input type="date" value={editDraft.date} onChange={e => setEditDraft(v => ({ ...v, date: e.target.value }))} /></label>
              <label className="field-wrap"><span>Comments</span><textarea value={editDraft.comments} onChange={e => setEditDraft(v => ({ ...v, comments: e.target.value }))} /></label>
              <p style={{ fontSize: 11, color: '#64748b', margin: 0 }}>
                Note: Amount and currency cannot be changed on a saved expense. Use an adjustment line to correct the amount.
              </p>
            </div>
            <div className="modal-foot">
              <button type="button" className="secondary-btn" onClick={() => setEditingExpense(null)}>Cancel</button>
              <button type="submit" className="primary-btn">Save changes</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Adjustment modal ── */}
      {adjusting && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={recordAdjustment}>
            <div className="modal-head">
              <h2>Add adjustment — Expense #{adjusting.id}</h2>
              <button type="button" onClick={() => setAdjusting(null)} aria-label="Close">×</button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
              <label className="field-wrap"><span>Adjustment amount *</span><input required type="number" min="0.01" step="0.01" value={adjForm.amount} onChange={e => setAdjForm(v => ({ ...v, amount: e.target.value }))} /></label>
              <label className="field-wrap"><span>Description *</span><input required value={adjForm.description} onChange={e => setAdjForm(v => ({ ...v, description: e.target.value }))} /></label>
              <label className="field-wrap"><span>Reason *</span><textarea required value={adjForm.reason} onChange={e => setAdjForm(v => ({ ...v, reason: e.target.value }))} placeholder="Explain why this adjustment is being added" /></label>
            </div>
            <div className="modal-foot">
              <button type="button" className="secondary-btn" onClick={() => setAdjusting(null)}>Cancel</button>
              <button type="submit" className="primary-btn">Record adjustment</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Attachments panel ── */}
      {attachPanel && (
        <div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 640 }}>
            <div className="modal-head">
              <h2>Attachments — Expense #{attachPanel.id}</h2>
              <button type="button" onClick={() => { setAttachPanel(null); setAttachRows([]) }} aria-label="Close">×</button>
            </div>
            <div className="modal-body">
              {/* Upload area */}
              <div style={{ padding: 16, border: '1px dashed #cbd5e1', borderRadius: 8, marginBottom: 16 }}>
                <h3 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700 }}>Upload document</h3>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                  <label style={{ display: 'grid', gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>Document type</span>
                    <select style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: '7px 10px', fontSize: 12 }} value={attachDocType} onChange={e => setAttachDocType(e.target.value)}>
                      {docTypes.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>Title</span>
                    <input style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: '7px 10px', fontSize: 12 }} value={attachTitle} onChange={e => setAttachTitle(e.target.value)} placeholder="Optional title" />
                  </label>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12, color: '#475569' }}>
                  <FileUp size={15} />
                  {attachFile ? attachFile.name : 'Choose file…'}
                  <input type="file" style={{ display: 'none' }} onChange={e => setAttachFile(e.target.files?.[0] ?? null)} />
                </label>
                <div style={{ marginTop: 10 }}>
                  <button type="button" onClick={() => void uploadAttachment()} disabled={!attachFile} className="primary-btn" style={{ opacity: attachFile ? 1 : 0.5 }}>
                    Upload
                  </button>
                </div>
              </div>

              {/* Document list */}
              {attachLoading ? (
                <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>Loading attachments…</p>
              ) : attachRows.length === 0 ? (
                <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>No attachments yet.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9' }}>
                      {['Name', 'Type', 'Title', 'Date', ''].map(h => (
                        <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700, color: '#475569' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {attachRows.map(a => (
                      <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '8px 10px' }}>{a.name}</td>
                        <td style={{ padding: '8px 10px' }}>{a.docType || '—'}</td>
                        <td style={{ padding: '8px 10px' }}>{a.title || '—'}</td>
                        <td style={{ padding: '8px 10px', color: '#94a3b8' }}>{a.createdDate?.slice(0, 10)}</td>
                        <td style={{ padding: '8px 10px' }}>
                          <button
                            type="button"
                            onClick={() => void downloadAttachment(a.id, a.name)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', border: '1px solid #dbeafe', borderRadius: 6, background: '#eff6ff', color: '#2563eb', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            <Download size={11} /> Download
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="secondary-btn" onClick={() => { setAttachPanel(null); setAttachRows([]) }}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
