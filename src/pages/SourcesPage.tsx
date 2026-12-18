import React, { useEffect, useState } from 'react'
import { listResource, createResource, updateResource } from '../lib/api'
import { Check, Pencil, Plus, Wallet, X } from 'lucide-react'
import { PageHeader, TableWrap, TableHead, Th, Field } from '../shared'

type SourceRow = { id?: number; code: string; description: string; status: string; date: string }

function SourceSection({ title, prefix, onEdit, refreshKey }: { title: string; prefix: 'CR' | 'DR'; onEdit: (row: SourceRow) => void; refreshKey: number }) {
  const [rows, setRows] = useState<SourceRow[]>([])
  const [apiMessage, setApiMessage] = useState('')
  useEffect(() => { let live = true; listResource('sources').then(data => { if(!live) return; setRows(data.map((r:any,i:number)=>({id:r.SourceID ? Number(r.SourceID) : undefined,code:String(r.SourceCode ?? r.ItemCode ?? r.SourceID ?? `${prefix}${String(i+1).padStart(6,'0')}`),description:String(r.Description ?? r.SourceName ?? r.Name ?? ''),status:String(r.Status ?? 'Active'),date:String(r.CreatedDate ?? r.Date ?? '')}))); }).catch((e:any)=>{if(live)setApiMessage(`Sources API: ${e.message}`)}); return ()=>{live=false}; }, [prefix, refreshKey])
  const [description, setDescription] = useState('')
  const [newStatus, setNewStatus] = useState('Active')
  const updateStatus = async (code: string, status: string) => { const row=rows.find(r=>r.code===code); setRows(current => current.map(row => row.code === code ? { ...row, status } : row)); try { if (!row?.id) throw new Error('Database ID missing'); await updateResource('sources', row.id, { Status: status }); } catch(e:any) { setApiMessage(`Could not save source status: ${e.message}`); } }
  const addRow = () => {
    const value = description.trim()
    if (!value) return
    const next = Math.max(0, ...rows.map(row => Number(row.code.slice(2)) || 0)) + 1
    const row={ code: `${prefix}${String(next).padStart(6, '0')}`, description: value, status: newStatus, date: new Date().toLocaleDateString('en-GB').replaceAll('/', '-') };
    createResource('sources', { SourceCode: row.code, Description: row.description, Status: row.status }).then(()=>setRows(current => [...current,row])).catch((e:any)=>setApiMessage(`Could not add source: ${e.message}`));
    setDescription('')
    setNewStatus('Active')
  }
  return <section className="bm-section">
    <header><span><Wallet size={18} /></span><div><h3>{title}</h3><p>{prefix === 'CR' ? 'Credit source codes and their status.' : 'Debit source codes and their status.'}</p></div></header>
    {apiMessage && <div role="alert" className="bm-message" style={{ marginBottom: 12 }}>{apiMessage}</div>}
    <TableWrap>
      <TableHead><Th>Source Code</Th><Th>Description</Th><Th>Status</Th><Th>Date</Th><Th>Action</Th></TableHead>
      <tbody>
        {rows.map(row => <tr key={row.code}>
          <td style={{ whiteSpace: 'nowrap' }}>{row.code}</td>
          <td>{row.description}</td>
          <td><select className="inline-select" aria-label={`Status for ${row.code}`} value={row.status} onChange={event => updateStatus(row.code, event.target.value)}><option>Active</option><option>Inactive</option></select></td>
          <td style={{ whiteSpace: 'nowrap' }}>{row.date}</td>
          <td><div className="bm-row-actions"><button title="Edit" aria-label="Edit" onClick={() => onEdit(row)}><Pencil size={14} /></button></div></td>
        </tr>)}
        <tr>
          <td></td>
          <td><textarea aria-label={`New ${prefix} source description`} value={description} onChange={event => setDescription(event.target.value)} rows={4} style={{ width: '100%', minWidth: 220, border: '1px solid var(--border, #dfe5ef)', borderRadius: 3, padding: 10, resize: 'vertical', background: 'transparent' }} /></td>
          <td><select className="inline-select" value={newStatus} onChange={event => setNewStatus(event.target.value)}><option>Active</option><option>Inactive</option></select></td>
          <td></td>
          <td><button className="primary-btn" onClick={addRow}><Plus size={15} /> Add</button></td>
        </tr>
      </tbody>
    </TableWrap>
  </section>
}

export function SourcesPage({ onEdit, onAdd, refreshKey = 0 }: { onEdit: (r: any) => void; onAdd: () => void; refreshKey?: number }) {
  return <div className="page-stack bm-root">
    <div className="panel" style={{ padding: 24 }}>
      <div style={{ maxWidth: 250 }}><Field label="Organization" type="select" value="Axiom" /></div>
    </div>
    <SourceSection title="Sources Of Credit" prefix="CR" onEdit={onEdit} refreshKey={refreshKey} />
    <SourceSection title="Sources Of Debit" prefix="DR" onEdit={onEdit} refreshKey={refreshKey} />
  </div>
}

export function SourceModal({ value, onClose, onSave }: { value: any; onClose: () => void; onSave: (description: string) => void }) {
  const [description, setDescription] = useState(value?.description || '')

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="source-modal-title"
        style={{ width: 'min(620px, 100%)', borderRadius: 12 }}
      >
        <div className="modal-head" style={{ alignItems: 'center', padding: '20px 24px' }}>
          <h2 id="source-modal-title" style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
            {value?.code === 'NEW' ? 'Add Source' : 'Update Source'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" style={{ padding: 4 }}>
            <X size={20} />
          </button>
        </div>
        <div className="modal-body" style={{ padding: '24px', gap: 10 }}>
          <label htmlFor="source-description" style={{ display: 'block', fontSize: 14, fontWeight: 600, color: '#344256' }}>
            Description <span style={{ color: '#d14343' }}>*</span>
          </label>
          <textarea
            id="source-description"
            value={description}
            onChange={event => setDescription(event.target.value)}
            rows={4}
            autoFocus
            placeholder="Enter source description"
            style={{
              display: 'block', width: '100%', minHeight: 130, boxSizing: 'border-box',
              padding: '13px 14px', border: '1px solid #cfd8e6', borderRadius: 8,
              background: '#fff', color: '#26364d', fontSize: 14, lineHeight: 1.5,
              resize: 'vertical', outlineOffset: 2
            }}
          />
          <p style={{ margin: 0, color: '#7a8799', fontSize: 12 }}>Update the description, then select Save.</p>
        </div>
        <div className="modal-foot" style={{ padding: '14px 24px', gap: 10 }}>
          <button type="button" className="primary-btn" onClick={() => onSave(description.trim())} disabled={!description.trim()}>
            <Check size={16} /> Save
          </button>
          <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

export function ConfirmModal({ onClose }: { onClose: () => void }) {
  return <div className="modal-backdrop"><div className="modal small"><div className="modal-head"><h2>Delete record?</h2><button onClick={onClose} aria-label="Close"><X /></button></div><div className="modal-body"><p>This action cannot be undone. Please confirm that you want to continue.</p></div><div className="modal-foot"><button className="secondary-btn" onClick={onClose}>Cancel</button><button className="danger-btn" onClick={onClose}>Delete</button></div></div></div>
}
