import React from 'react'
import { LockKeyhole } from 'lucide-react'

interface Props {
  page?: string
  onBack?: () => void
}

export function PermissionDenied({ page, onBack }: Props) {
  return (
    <div
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        minHeight: '60vh', padding: 32, textAlign: 'center',
      }}
    >
      <div style={{ width: 72, height: 72, borderRadius: 20, background: '#fef2f2', display: 'grid', placeItems: 'center', marginBottom: 20, border: '1px solid #fecaca' }}>
        <LockKeyhole size={34} style={{ color: '#ef4444' }} />
      </div>
      <h2 style={{ margin: '0 0 10px', fontSize: 22, fontWeight: 800, color: '#1a3155' }}>Access denied</h2>
      <p style={{ margin: '0 0 6px', fontSize: 14, color: '#6b7280', maxWidth: 420 }}>
        You don't have permission to access{page ? ` "${page}"` : ' this page'}.
      </p>
      <p style={{ margin: '0 0 24px', fontSize: 13, color: '#9ca3af', maxWidth: 420 }}>
        If you believe this is an error, please contact your administrator to request the required role or permission.
      </p>
      {onBack && (
        <button
          onClick={onBack}
          style={{ padding: '10px 24px', background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
        >
          Go back
        </button>
      )}
    </div>
  )
}
