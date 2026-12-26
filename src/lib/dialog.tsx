import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle, HelpCircle, X } from 'lucide-react'

/**
 * In-app replacements for window.confirm / window.prompt.
 *   if (!(await confirmDialog('Delete this file?'))) return
 *   const reason = (await promptDialog('Reason for voiding:'))?.trim()
 * <DialogViewport/> is mounted once in main.tsx.
 */
type Request =
  | { id: number; kind: 'confirm'; message: string; resolve: (v: boolean) => void }
  | { id: number; kind: 'prompt'; message: string; initial: string; resolve: (v: string | null) => void }

let queue: Request[] = []
let nextId = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function confirmDialog(message: string): Promise<boolean> {
  return new Promise(resolve => { queue = [...queue, { id: ++nextId, kind: 'confirm', message, resolve }]; emit() })
}
export function promptDialog(message: string, initial = ''): Promise<string | null> {
  return new Promise(resolve => { queue = [...queue, { id: ++nextId, kind: 'prompt', message, initial: String(initial ?? ''), resolve }]; emit() })
}

const DESTRUCTIVE = /^\s*(permanently\s+)?(delete|remove|archive|discard|deactivate|void)\b|cannot be undone|permanently/i

export function DialogViewport() {
  const [, force] = useState(0)
  useEffect(() => { const l = () => force(n => n + 1); listeners.add(l); return () => { listeners.delete(l) } }, [])
  const req = queue[0]
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!req) return
    if (req.kind === 'prompt') { setValue(req.initial); setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 0) }
    else setTimeout(() => okRef.current?.focus(), 0)
  }, [req?.id])
  if (!req) return null
  const close = (ok: boolean) => {
    queue = queue.slice(1)
    if (req.kind === 'confirm') req.resolve(ok)
    else req.resolve(ok ? value : null)
    emit()
  }
  const danger = req.kind === 'confirm' && DESTRUCTIVE.test(req.message)
  const title = req.kind === 'prompt' ? 'Enter details' : danger ? 'Please confirm' : 'Confirm'
  return <div className="modal-backdrop app-dialog-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) close(false) }}
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(false) } }}>
    <div className="modal small app-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`dlg-t-${req.id}`} aria-describedby={`dlg-m-${req.id}`}>
      <div className="modal-head">
        <div className="app-dialog-title"><span className={danger ? 'danger' : ''}>{danger ? <AlertTriangle size={18}/> : <HelpCircle size={18}/>}</span><h2 id={`dlg-t-${req.id}`}>{title}</h2></div>
        <button type="button" onClick={() => close(false)} aria-label="Close"><X size={18}/></button>
      </div>
      <form className="modal-body" onSubmit={e => { e.preventDefault(); close(true) }}>
        <p id={`dlg-m-${req.id}`} className="app-dialog-message">{req.message}</p>
        {req.kind === 'prompt' && <input ref={inputRef} className="app-dialog-input" value={value} onChange={e => setValue(e.target.value)} aria-label={req.message}/>}
        <div className="modal-foot app-dialog-foot">
          <button type="button" className="secondary-btn" onClick={() => close(false)}>Cancel</button>
          <button ref={okRef} type="submit" className={danger ? 'danger-btn' : 'primary-btn'}>{req.kind === 'prompt' ? 'OK' : danger ? 'Yes, continue' : 'OK'}</button>
        </div>
      </form>
    </div>
  </div>
}
