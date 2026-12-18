import React from 'react'
import { ArrowLeft, Lock } from 'lucide-react'
import { PageHeader } from '../shared'
import '../styles/org-profile.css'

interface Props {
  page?: string
  onBack?: () => void
}

export function PermissionDenied({ page, onBack }: Props) {
  return (
    <div className="page-stack bm-root">
      <PageHeader title="Access denied" subtitle={`You do not have permission to view ${page || 'this page'}.`} />
      <section className="bm-section perm-denied">
        <header>
          <span><Lock /></span>
          <div>
            <h3>Access denied</h3>
            <p>Your role does not include the permission required for this page.</p>
          </div>
        </header>
        <p>You don't have permission to access{page ? ` "${page}"` : ' this page'}.</p>
        <p className="muted">
          If you believe this is an error, please contact your administrator to request the required role or permission.
        </p>
        {onBack && (
          <div className="bm-actions">
            <button className="secondary-btn" onClick={onBack}><ArrowLeft size={15} /> Go back</button>
          </div>
        )}
      </section>
    </div>
  )
}
