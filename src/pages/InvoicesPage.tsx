import React, { useCallback, useEffect, useState } from 'react'
import { Download, Mail, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { apiBlob, apiRequest } from '../lib/api'
import { PageHeader } from '../shared'
import { confirmDialog, promptDialog } from '../lib/dialog'

type Invoice = {
  InvoiceID: number
  DocumentNumber: string
  DocumentType: string
  EntityType: string
  EntityID: string
  RecipientName: string | null
  RecipientEmail: string | null
  Currency: string
  Subtotal: number
  Status: string
  VoidedReason: string | null
  VoidedAt: string | null
  VoidedBy: string | null
  EmailStatus: string
  EmailSentAt: string | null
  EmailRecipient: string | null
  CreatedBy: string
  CreatedAt: string
  OrganizationID: number
}

function fmt(n: number, currency = 'QAR') {
  return `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const statusColor = (s: string) => {
  if (s === 'Voided') return { bg: '#fef2f2', text: '#dc2626' }
  if (s === 'Issued') return { bg: '#eff6ff', text: '#2563eb' }
  return { bg: '#f3f4f6', text: '#6b7280' }
}

interface Props {
  hasPermission: (p: string) => boolean
}

export default function InvoicesPage({ hasPermission }: Props) {
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterEntity, setFilterEntity] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [emailingId, setEmailingId] = useState<number | null>(null)
  const [emailTo, setEmailTo] = useState('')
  const [emailSubject, setEmailSubject] = useState('')

  const canVoid = hasPermission('finance.post')
  const canEmail = hasPermission('tenant_leases.invoice') || hasPermission('building_leases.invoice')
  const canDownload = hasPermission('tenant_leases.invoice') || hasPermission('building_leases.invoice')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ data: Invoice[] }>('/workflows/invoices')
      setInvoices(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load invoices')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const filtered = invoices.filter(inv => {
    if (filterStatus !== 'all' && inv.Status.toLowerCase() !== filterStatus) return false
    if (filterType !== 'all' && inv.DocumentType.toLowerCase() !== filterType) return false
    if (filterEntity !== 'all' && inv.EntityType.toLowerCase() !== filterEntity) return false
    if (dateFrom && inv.CreatedAt.slice(0, 10) < dateFrom) return false
    if (dateTo && inv.CreatedAt.slice(0, 10) > dateTo) return false
    if (search) {
      const q = search.toLowerCase()
      return [inv.DocumentNumber, inv.RecipientName, inv.RecipientEmail, inv.EntityType, inv.CreatedBy]
        .some(v => String(v ?? '').toLowerCase().includes(q))
    }
    return true
  })

  const totals = {
    count: filtered.length,
    total: filtered.reduce((s, i) => s + (i.Status !== 'Voided' ? i.Subtotal : 0), 0),
    voided: filtered.filter(i => i.Status === 'Voided').length,
  }

  const downloadPdf = async (inv: Invoice) => {
    try {
      const blob = await apiBlob(`/workflows/invoices/${inv.InvoiceID}/pdf`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${inv.DocumentNumber}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download PDF')
    }
  }

  const confirmVoid = async (id: number) => {
    const reason = (await promptDialog('Enter the reason for voiding this invoice:'))?.trim()
    if (!reason) return
    setError('')
    try {
      await apiRequest(`/workflows/invoices/${id}/void`, {
        method: 'POST',
        body: JSON.stringify({ Reason: reason }),
      })
      setNotice('Invoice voided successfully.')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not void invoice')
    }
  }

  const startEmail = (inv: Invoice) => {
    setEmailingId(inv.InvoiceID)
    setEmailTo(inv.RecipientEmail || '')
    setEmailSubject(`${inv.DocumentType} ${inv.DocumentNumber}`)
  }

  const sendEmail = async () => {
    if (!emailingId || !emailTo.trim()) return
    setError('')
    try {
      await apiRequest(`/workflows/invoices/${emailingId}/email`, {
        method: 'POST',
        body: JSON.stringify({ To: emailTo.trim(), Subject: emailSubject }),
      })
      setNotice(`Invoice emailed to ${emailTo.trim()}.`)
      setEmailingId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send email. Check your SMTP configuration.')
    }
  }

  const inp = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100'

  return (
    <div className="page-stack">
      <PageHeader
        title="Invoices & Receipts"
        subtitle="All generated invoices and receipts across buildings and tenants."
      />

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700 flex justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        {[
          { label: 'Total documents', value: String(totals.count) },
          { label: 'Total amount', value: fmt(totals.total) },
          { label: 'Voided', value: String(totals.voided) },
        ].map(c => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{c.label}</p>
            <p className="mt-1 text-xl font-bold text-slate-800">{c.value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <h2 className="font-semibold text-slate-800">Documents</h2>
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div className="grid gap-3 p-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Status</span>
            <select className={inp} value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="issued">Issued</option>
              <option value="voided">Voided</option>
              <option value="draft">Draft</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Type</span>
            <select className={inp} value={filterType} onChange={e => setFilterType(e.target.value)}>
              <option value="all">All types</option>
              <option value="invoice">Invoice</option>
              <option value="receipt">Receipt</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Entity</span>
            <select className={inp} value={filterEntity} onChange={e => setFilterEntity(e.target.value)}>
              <option value="all">All</option>
              <option value="tenant">Tenant</option>
              <option value="building">Building</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">From date</span>
            <input type="date" className={inp} value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">To date</span>
            <input type="date" className={inp} value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </label>
          <label className="block" style={{ gridColumn: 'span 2' }}>
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Search</span>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
              <input className={`${inp} pl-9`} placeholder="Document number, recipient…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </label>
        </div>

        {/* Email form */}
        {emailingId !== null && (
          <div className="mx-4 mb-4 rounded-xl border border-green-200 bg-green-50 p-4">
            <h3 className="mb-3 text-sm font-bold text-slate-800">Email invoice</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">To *</span>
                <input type="email" className={inp} value={emailTo} onChange={e => setEmailTo(e.target.value)} placeholder="Recipient email" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Subject</span>
                <input className={inp} value={emailSubject} onChange={e => setEmailSubject(e.target.value)} />
              </label>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => void sendEmail()}
                disabled={!emailTo.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Mail size={13} /> Send
              </button>
              <button onClick={() => setEmailingId(null)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600">
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-sm">
            <thead>
              <tr className="bg-slate-100 text-left text-xs font-semibold uppercase text-slate-600">
                {['Document No.', 'Type', 'Entity', 'Recipient', 'Amount', 'Status', 'Created', 'Email', 'Actions'].map(h => (
                  <th key={h} className="whitespace-nowrap px-4 py-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">Loading…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">No invoices match the current filters.</td></tr>
              ) : filtered.map(inv => {
                const sc = statusColor(inv.Status)
                return (
                  <tr key={inv.InvoiceID} className={inv.Status === 'Voided' ? 'opacity-60' : 'hover:bg-sky-50/40'}>
                    <td className="whitespace-nowrap px-4 py-3">
                      <code className="rounded bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">{inv.DocumentNumber}</code>
                    </td>
                    <td className="px-4 py-3">{inv.DocumentType}</td>
                    <td className="px-4 py-3 capitalize">{inv.EntityType} #{inv.EntityID}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{inv.RecipientName || '—'}</div>
                      {inv.RecipientEmail && <div className="text-xs text-slate-400">{inv.RecipientEmail}</div>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">{fmt(inv.Subtotal, inv.Currency)}</td>
                    <td className="px-4 py-3">
                      <span style={{ background: sc.bg, color: sc.text }} className="rounded-full px-2.5 py-1 text-xs font-bold">
                        {inv.Status}
                      </span>
                      {inv.Status === 'Voided' && inv.VoidedReason && (
                        <div className="mt-1 text-xs text-red-500">{inv.VoidedReason}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                      <div>{inv.CreatedAt?.slice(0, 10)}</div>
                      <div>{inv.CreatedBy}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {inv.EmailStatus === 'Sent' ? (
                        <span className="text-green-600 font-semibold">✉ {inv.EmailSentAt?.slice(0, 10)}</span>
                      ) : inv.EmailStatus === 'Failed' ? (
                        <span className="text-red-500">Failed</span>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        {canDownload && inv.Status !== 'Voided' && (
                          <button
                            onClick={() => void downloadPdf(inv)}
                            title="Download PDF"
                            className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <Download size={12} /> PDF
                          </button>
                        )}
                        {canEmail && inv.Status !== 'Voided' && (
                          <button
                            onClick={() => startEmail(inv)}
                            title="Email invoice"
                            className="inline-flex items-center gap-1 rounded bg-green-50 px-2 py-1 text-xs font-semibold text-green-700 hover:bg-green-100"
                          >
                            <Mail size={12} /> Email
                          </button>
                        )}
                        {canVoid && inv.Status !== 'Voided' && (
                          <button
                            onClick={() => void confirmVoid(inv.InvoiceID)}
                            title="Void invoice"
                            className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-100"
                          >
                            <Trash2 size={12} /> Void
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
          Showing {filtered.length} of {invoices.length} documents
        </div>
      </section>
    </div>
  )
}
