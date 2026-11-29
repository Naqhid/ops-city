import React, { useCallback, useEffect, useState } from 'react'
import { Download, Eye, FileText, Plus, RefreshCw } from 'lucide-react'
import { apiRequest, apiBlob } from '../lib/api'

type Template = { AgreementID: number; TemplateName: string; TemplateContent: string; UpdatedAt?: string }
type AgreementDoc = { DocumentID: number; DocumentNumber: string; TemplateName: string; LeaseID: number; CreatedBy: string; CreatedAt: string }

interface Props {
  tenantId: number
  leaseId: number | null
  organizationId: number | null
  hasPermission: (p: string) => boolean
}

export function TenantAgreementsTab({ tenantId, leaseId, organizationId, hasPermission }: Props) {
  const [templates, setTemplates] = useState<Template[]>([])
  const [docs, setDocs] = useState<AgreementDoc[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<number | ''>('')
  const [previewContent, setPreviewContent] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const canView = hasPermission('agreements.view')
  const canGenerate = hasPermission('agreements.generate')
  const canDownload = hasPermission('agreements.download')

  const loadTemplates = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Template[] }>('/agreements?limit=100')
      setTemplates(res.data)
      if (res.data.length && !selectedTemplate) setSelectedTemplate(res.data[0].AgreementID)
    } catch { /* ignore */ }
  }, [])

  const loadDocs = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: AgreementDoc[] }>(`/workflows/agreement-documents/tenant/${tenantId}`)
      setDocs(res.data)
    } catch { /* ignore */ }
  }, [tenantId])

  useEffect(() => {
    if (!canView) return
    setLoading(true)
    Promise.all([loadTemplates(), loadDocs()]).finally(() => setLoading(false))
  }, [canView, loadTemplates, loadDocs])

  const getPreview = () => {
    const tmpl = templates.find(t => t.AgreementID === Number(selectedTemplate))
    if (!tmpl) return
    setPreviewContent(tmpl.TemplateContent)
  }

  const generate = async () => {
    if (!selectedTemplate || !tenantId) { setNotice('Select a template first.'); return }
    if (!leaseId) { setNotice('Save a tenant lease before generating an agreement.'); return }
    setGenerating(true); setError('')
    try {
      const res = await apiRequest<{ data: { DocumentID: number; DocumentNumber: string; TemplateName: string } }>(
        '/workflows/agreements/generate',
        {
          method: 'POST',
          body: JSON.stringify({ EntityType: 'tenant', EntityID: tenantId, TemplateID: Number(selectedTemplate) }),
        }
      )
      setNotice(`Agreement ${res.data.DocumentNumber} generated and saved.`)
      await loadDocs()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate agreement')
    } finally {
      setGenerating(false)
    }
  }

  const downloadPdf = async (docId: number, docNumber: string) => {
    if (!canDownload) { setNotice('You do not have permission to download agreements.'); return }
    try {
      const blob = await apiBlob(`/workflows/agreement-documents/${docId}/pdf`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = `${docNumber}.pdf`; a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download PDF')
    }
  }

  if (!canView) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af' }}>
        You don't have permission to view agreements.
      </div>
    )
  }

  const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100'
  const labelCls = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500'

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {error && (
        <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '10px 14px', fontSize: 13, color: '#dc2626' }}>
          {error}
        </div>
      )}
      {notice && (
        <div role="status" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '10px 14px', fontSize: 13, color: '#16a34a' }}>
          {notice}
        </div>
      )}

      {/* Generate section */}
      {canGenerate && (
        <div style={{ background: '#f8fafc', border: '1px solid #e9eff7', borderRadius: 12, padding: 16 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: '#1e3a5f' }}>Generate agreement</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 10, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 4 }}>
              <span className={labelCls}>Agreement template</span>
              <select
                className={inputCls}
                value={selectedTemplate}
                onChange={e => setSelectedTemplate(e.target.value === '' ? '' : Number(e.target.value))}
              >
                <option value="">Select a template…</option>
                {templates.map(t => (
                  <option key={t.AgreementID} value={t.AgreementID}>{t.TemplateName}</option>
                ))}
              </select>
            </label>
            <button
              onClick={getPreview}
              disabled={!selectedTemplate}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 14px', border: '1px solid #e5e7eb', borderRadius: 10, background: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', color: '#374151', whiteSpace: 'nowrap' }}
            >
              <Eye size={14} /> Preview
            </button>
            <button
              onClick={generate}
              disabled={generating || !selectedTemplate || !leaseId}
              title={!leaseId ? 'Save a lease before generating an agreement' : undefined}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', background: generating || !selectedTemplate || !leaseId ? '#93c5fd' : '#3b82f6', color: '#fff', border: 'none', borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              <Plus size={14} /> {generating ? 'Generating…' : 'Generate PDF'}
            </button>
          </div>

          {!leaseId && (
            <p style={{ margin: '8px 0 0', fontSize: 11, color: '#f59e0b', fontWeight: 600 }}>
              ⚠ Save a tenant lease on the Transactions tab before generating an agreement.
            </p>
          )}

          {/* Template preview */}
          {previewContent !== null && (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#374151' }}>Template preview</span>
                <button onClick={() => setPreviewContent(null)} style={{ border: 'none', background: 'none', fontSize: 11, color: '#9ca3af', cursor: 'pointer' }}>Close</button>
              </div>
              <pre style={{ background: '#fff', border: '1px solid #e9eff7', borderRadius: 10, padding: 14, fontSize: 11, lineHeight: 1.7, overflowY: 'auto', maxHeight: 280, color: '#374151', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {previewContent}
              </pre>
              <p style={{ margin: '6px 0 0', fontSize: 11, color: '#9ca3af' }}>
                Tags like [TenantName], [MonthlyRent], [ContractStartDate] etc. will be replaced with the tenant's actual data when the PDF is generated.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Generated documents list */}
      <div style={{ background: '#fff', border: '1px solid #e3eaf5', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px 10px', borderBottom: '1px solid #f0f4fa', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#1e3a5f' }}>Generated agreements</span>
          <button onClick={() => { void loadDocs() }} style={{ display: 'flex', alignItems: 'center', gap: 5, border: '1px solid #e5e7eb', borderRadius: 8, padding: '5px 10px', background: '#fff', fontSize: 11, cursor: 'pointer', color: '#6b7280' }}>
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
        {loading ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>Loading…</div>
        ) : docs.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <FileText size={28} style={{ opacity: 0.3 }} />
            No agreements generated yet.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc' }}>
                {['Document #', 'Template', 'Lease', 'Created by', 'Date', 'Actions'].map(h => (
                  <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 10, fontWeight: 800, color: '#6b7280', borderBottom: '1px solid #e9eff7', textTransform: 'uppercase', letterSpacing: '.04em', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {docs.map(d => (
                <tr key={d.DocumentID} style={{ borderBottom: '1px solid #f4f7fb' }}>
                  <td style={{ padding: '10px 12px', fontWeight: 700, color: '#1e3a5f', fontFamily: 'monospace', fontSize: 11 }}>{d.DocumentNumber}</td>
                  <td style={{ padding: '10px 12px', color: '#374151' }}>{d.TemplateName}</td>
                  <td style={{ padding: '10px 12px', color: '#6b7280' }}>{d.LeaseID || '—'}</td>
                  <td style={{ padding: '10px 12px', color: '#6b7280' }}>{d.CreatedBy}</td>
                  <td style={{ padding: '10px 12px', color: '#6b7280' }}>{d.CreatedAt?.slice(0, 10)}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <button
                      onClick={() => void downloadPdf(d.DocumentID, d.DocumentNumber)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 12px', border: '1px solid #dbeafe', borderRadius: 7, background: '#eff6ff', color: '#2563eb', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                    >
                      <Download size={12} /> Download PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
