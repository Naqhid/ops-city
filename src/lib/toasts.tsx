import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'

type ToastKind = 'success' | 'error'
type ToastItem = { id: number; message: string; kind: ToastKind }

const EVENT_NAME = 'cityapp:toast'
let nextToastId = 0

export function showToast(message: string, kind: ToastKind = 'success') {
  const text = message.trim()
  if (!text) return
  window.dispatchEvent(new CustomEvent<ToastItem>(EVENT_NAME, {
    detail: { id: ++nextToastId, message: text, kind },
  }))
}

function isPreviewBody(body: unknown) {
  if (typeof body !== 'string') return false
  try {
    return JSON.parse(body)?.preview === true
  } catch {
    return false
  }
}

export async function withMutationToast<T>(
  method: string,
  path: string,
  body: unknown,
  request: () => Promise<T>,
  notify = true,
): Promise<T> {
  const verb = method.toUpperCase()
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(verb)
  if (!notify || !isMutation || /\/auth(?:\/|$)/.test(path) || isPreviewBody(body)) return request()

  try {
    const result = await request()
    showToast(verb === 'DELETE' ? 'Deleted successfully.' : verb === 'POST' ? 'Saved successfully.' : 'Changes saved successfully.')
    return result
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Request failed. Please try again.', 'error')
    throw error
  }
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timeout = window.setTimeout(() => onDismiss(item.id), 4500)
    return () => window.clearTimeout(timeout)
  }, [item.id, onDismiss])

  const isError = item.kind === 'error'
  return <div
    className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg ${isError ? 'border-red-200 text-red-800' : 'border-emerald-200 text-emerald-800'}`}
    role={isError ? 'alert' : 'status'}
    aria-live={isError ? 'assertive' : 'polite'}
  >
    {isError ? <AlertCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={19} className="mt-0.5 shrink-0" />}
    <p className="m-0 flex-1 text-sm font-medium">{item.message}</p>
    <button type="button" className="shrink-0 opacity-60 hover:opacity-100" onClick={() => onDismiss(item.id)} aria-label="Dismiss notification">
      <X size={17} />
    </button>
  </div>
}

export function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([])
  const dismiss = useCallback((id: number) => setItems(current => current.filter(item => item.id !== id)), [])

  useEffect(() => {
    const receive = (event: Event) => {
      const item = (event as CustomEvent<ToastItem>).detail
      if (!item || typeof item.message !== 'string') return
      setItems(current => [...current, item].slice(-4))
    }
    window.addEventListener(EVENT_NAME, receive)
    return () => window.removeEventListener(EVENT_NAME, receive)
  }, [])

  return <div className="pointer-events-none fixed right-4 top-4 z-[100] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2">
    {items.map(item => <ToastCard key={item.id} item={item} onDismiss={dismiss} />)}
  </div>
}
