import React, { useCallback, useEffect, useState } from 'react'
import { Download, Mail, RefreshCw, Trash2, X } from 'lucide-react'
import { apiBlob, apiRequest } from '../lib/api'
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
}

interface Props {
  entityType: 'tenant' | 'building'
  entityId: number
  hasPermission: (p: string) => boolean
  onClose: () => void
}

function fmt(n: number, currency = 'QAR') {
  return `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function InvoiceHistoryModal({ entityType, entityId, hasPermission, onClose }: Props) {
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [voidingId, setVoidingId] = useState<number | null>(null)
  const [emailingId, setEmailingId] = useState<number | null>(null)
  const [emailTo, setEmailTo] = useState('')
  const [emailSubject, setEmailSubject] = useState('')

  const canVoid = hasPermission('finance.post')
  const canEmail = hasPermission('tenant_leases.invoice') || hasPermission('building_leases.invoice')
  const canDownload = hasPermission('tenant_leases.invoice') || hasPermission('building_leases.invoice')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const qs = new URLSearchParams({ entityType, entityId: String(entityId) })
      const res = await apiRequest<{ data: Invoice[] }>(`/workflows/invoices?${qs}`)
      setInvoices(res.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load invoices')
    } finally {
      setLoading(false)
    }
  }, [entityType, entityId])

  useEffect(() => { void load() }, [load])

  const downloadPdf = async (invoice: Invoice) => {
    try {
      const blob = await apiBlob(`/workflows/invoices/${invoice.InvoiceID}/pdf`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `${invoice.DocumentNumber}.pdf`; a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download PDF')
    }
  }

  const startVoid = (id: number) => setVoidingId(id)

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
      setVoidingId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not void invoice')
    }
  }

  const startEmail = (invoice: Invoice) => {
    setEmailingId(invoice.InvoiceID)
    setEmailTo(invoice.RecipientEmail || '')
    setEmailSubject(`${invoice.DocumentType} ${invoice.DocumentNumber}`)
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

  const statusColor = (s: string) => {
    if (s === 'Voided') return { bg: '#fef2f2', text: '#dc2626' }
    if (s === 'Issued') return { bg: '#eff6ff', text: '#2563eb' }
    return { bg: '#f3f4f6', text: '#6b7280' }
  }

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: '#0007', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div style={{ background: '#fff', borderRadius: 16, width: 'min(820px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 80px #1c3f7540' }}>
        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #f0f4fa', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#1a3155' }}>Invoice & Receipt History</h2>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#9ca3af' }}>{entityType} ID {entityId}</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => void load()} style={{ display: 'flex', alignItems: 'center', gap: 5, border: '1px solid #e5e7eb', borderRadius: 9, padding: '7px 12px', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', color: '#374151' }}>
              <RefreshCw size={13} /> Refresh
            </button>
            <button onClick={onClose} style={{ display: 'flex', alignItems: 'center', border: '1px solid #e5e7eb', borderRadius: 9, padding: 8, background: '#fff', cursor: 'pointer', color: '#6b7280' }} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>
          {error && <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#dc2626' }}>{error}</div>}
          {notice && <div role="status" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#16a34a', display: 'flex', justifyContent: 'space-between' }}>{notice}<button onClick={() => setNotice('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#16a34a' }}><X size={14} /></button></div>}

          {/* Email form */}
          {emailingId !== null && (
            <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 12, padding: 16, marginBottom: 16 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700 }}>Email invoice</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: 11 }}>
                  <span style={{ fontWeight: 700, color: '#374151' }}>To *</span>
                  <input type="email" value={emailTo} onChange={e => setEmailTo(e.target.value)} style={{ border: '1px solid #d1fae5', borderRadius: 8, padding: '7px 10px', fontSize: 12 }} placeholder="Recipient email" />
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: 11 }}>
                  <span style={{ fontWeight: 700, color: '#374151' }}>Subject</span>
                  <input value={emailSubject} onChange={e => setEmailSubject(e.target.value)} style={{ border: '1px solid #d1fae5', borderRadius: 8, padding: '7px 10px', fontSize: 12 }} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => void sendEmail()} disabled={!emailTo.trim()} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 16px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: 9, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Mail size={13} /> Send email
                </button>
                <button onClick={() => setEmailingId(null)} style={{ padding: '8px 14px', border: '1px solid #e5e7eb', borderRadius: 9, background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', color: '#374151' }}>Cancel</button>
              </div>
            </div>
          )}

          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>Loading invoices…</div>
          ) : invoices.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>No invoices or receipts found.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {invoices.map(inv => {
                const sc = statusColor(inv.Status)
                return (
                  <div key={inv.InvoiceID} style={{ border: '1px solid #e9eff7', borderRadius: 12, padding: 16, background: inv.Status === 'Voided' ? '#fafafa' : '#fff', opacity: inv.Status === 'Voided' ? 0.75 : 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <code style={{ fontSize: 12, fontWeight: 800, color: '#1e3a5f', background: '#f1f5fb', padding: '2px 8px', borderRadius: 6 }}>{inv.DocumentNumber}</code>
                          <span style={{ background: sc.bg, color: sc.text, padding: '2px 10px', borderRadius: 20, fontSize: 10, fontWeight: 700 }}>{inv.Status}</span>
                          <span style={{ fontSize: 11, color: '#9ca3af' }}>{inv.DocumentType}</span>
                        </div>
                        <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700, color: '#1e3a5f' }}>{fmt(inv.Subtotal, inv.Currency)}</div>
                        <div style={{ marginTop: 3, fontSize: 11, color: '#9ca3af' }}>
                          Recipient: {inv.RecipientName || '—'}{inv.RecipientEmail ? ` <${inv.RecipientEmail}>` : ''}
                        </div>
                        <div style={{ marginTop: 2, fontSize: 11, color: '#9ca3af' }}>
                          Created by {inv.CreatedBy} on {inv.CreatedAt?.slice(0, 10)}
                        </div>
                        {inv.Status === 'Voided' && (
                          <div style={{ marginTop: 4, fontSize: 11, color: '#dc2626', fontWeight: 600 }}>
                            Voided by {inv.VoidedBy} on {inv.VoidedAt?.slice(0, 10)} — {inv.VoidedReason}
                          </div>
                        )}
                        {inv.EmailStatus === 'Sent' && (
                          <div style={{ marginTop: 2, fontSize: 11, color: '#16a34a', fontWeight: 600 }}>
                            ✉ Emailed to {inv.EmailRecipient} on {inv.EmailSentAt?.slice(0, 10)}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {canDownload && inv.Status !== 'Voided' && (
                          <button
                            onClick={() => void downloadPdf(inv)}
                            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #dbeafe', borderRadius: 8, background: '#eff6ff', color: '#2563eb', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            <Download size={12} /> PDF
                          </button>
                        )}
                        {canEmail && inv.Status !== 'Voided' && (
                          <button
                            onClick={() => startEmail(inv)}
                            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #d1fae5', borderRadius: 8, background: '#f0fdf4', color: '#16a34a', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            <Mail size={12} /> Email
                          </button>
                        )}
                        {canVoid && inv.Status !== 'Voided' && (
                          <button
                            onClick={() => void confirmVoid(inv.InvoiceID)}
                            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', border: '1px solid #fee2e2', borderRadius: 8, background: '#fef2f2', color: '#dc2626', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            <Trash2 size={12} /> Void
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
