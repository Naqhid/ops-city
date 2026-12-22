/**
 * TenantStepperForm — 4-step wizard for creating a new tenant.
 * Step 1: Allocation (org, building, floor, unit)
 * Step 2: Identity & Contact
 * Step 3: Rental / Contract details
 * Step 4: Documents
 *
 * Calls the same backend endpoints as TenantsPage:
 *   POST /api/tenants            → create tenant
 *   POST /api/workflows/leases/tenant → create lease
 *   POST /api/tenant-files       → upload documents
 */
import React, { useEffect, useMemo, useState } from 'react'
import { countryOptions, ID_TYPES, TENANT_DOC_TYPES } from '../lib/countries'

// Same currency list as the unit rent grid on Manage Buildings.
const CURRENCIES = ['QAR', 'INR', 'AED', 'KWD', 'SAR', 'BHD', 'OMR', 'USD', 'SGD', 'AUD']
import { Building2, Check, ChevronLeft, ChevronRight, FileText, FileUp, Home, Trash2, User, X } from 'lucide-react'
import { PageHeader } from '../shared'
import { showToast } from '../lib/toasts'
import { apiRequest, apiUpload, createResource, listAll } from '../lib/api'

// ─── Types ──────────────────────────────────────────────────────────────────
type AnyRow = Record<string, any>
type StepId = 1 | 2 | 3 | 4

interface Props {
  onCancel: () => void
  onComplete: (tenantId: number) => void
  initialAllocation?: { organizationId: number; buildingId: number; floorId: number; unitId: number } | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
const inp = 'tm-input'
const lbl = ''
const reqStar = <i className="tm-req">*</i>


function Field({
  label, value, onChange, type = 'text', required, options, placeholder, disabled,
}: {
  label: string; value?: string; onChange?: (v: string) => void; type?: string
  required?: boolean; options?: (string | { label: string; value: string })[]
  placeholder?: string; disabled?: boolean
}) {
  return (
    <label className="bm-field">
      <span className={lbl}>{label}{required && reqStar}</span>
      {options
        ? <select className={inp} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
            {options.map(o => typeof o === 'string'
              ? <option key={o} value={o}>{o}</option>
              : <option key={o.value} value={o.value}>{o.label}</option>
            )}
          </select>
        : <input
            className={inp}
            type={type} value={value ?? ''} placeholder={placeholder}
            disabled={disabled} onChange={e => onChange?.(e.target.value)}
          />
      }
    </label>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  const meta: [React.ReactNode, string] = title.startsWith('Allocation') ? [<Building2 key="i" />, 'Choose the building, floor and unit for this tenant.']
    : title.startsWith('Tenant Identity') ? [<User key="i" />, 'Identity, contact and employment details of the tenant.']
    : title.startsWith('Rental') ? [<Home key="i" />, 'Contract term, rent and responsibilities.']
    : [<FileText key="i" />, 'Attach the tenant documents. They upload when you click Complete.']
  return (
    <section className="bm-section">
      <header><span>{meta[0]}</span><div><h3>{title}</h3><p>{meta[1]}</p></div></header>
      {children}
    </section>
  )
}

const STEPS: { id: StepId; label: string }[] = [
  { id: 1, label: 'Allocation' },
  { id: 2, label: 'Identity & Contact' },
  { id: 3, label: 'Contract' },
  { id: 4, label: 'Documents' },
]

// ─── Component ───────────────────────────────────────────────────────────────
export default function TenantStepperForm({ onCancel, onComplete, initialAllocation }: Props) {
  const [step, setStep] = useState<StepId>(1)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { if (error) showToast(error, 'error') }, [error])

  // Data loaded from API
  const [buildings, setBuildings] = useState<AnyRow[]>([])
  const [floors, setFloors] = useState<AnyRow[]>([])
  const [units, setUnits] = useState<AnyRow[]>([])
  const [allTenants, setAllTenants] = useState<AnyRow[]>([])
  const [loadingData, setLoadingData] = useState(true)

  // Saved tenant id (set after step 2 save so we can upload documents)
  const [savedTenantId, setSavedTenantId] = useState<number | null>(null)

  // ── Step 1 — Allocation ───────────────────────────────────────────────────
  const [alloc, setAlloc] = useState({
    organizationId: initialAllocation ? String(initialAllocation.organizationId) : '', buildingId: initialAllocation ? String(initialAllocation.buildingId) : '', floorId: initialAllocation ? String(initialAllocation.floorId) : '', unitId: initialAllocation ? String(initialAllocation.unitId) : '',
    status: 'Active', type: 'Personal',
  })

  // ── Step 2 — Identity & Contact ──────────────────────────────────────────
  const [identity, setIdentity] = useState({
    name: '', idType: 'Identification (ID)', idNumber: '', idExpiry: '',
    nationality: '', contactNo: '', contactEmail: '',
    address1: '', address2: '', natureOfWork: 'Employed',
    company: '', companyContact: '', comments: '',
    gender: '', dateOfBirth: '', maritalStatus: '',
    passportNo: '', passportExpiry: '', visaNo: '', visaExpiry: '',
  })

  // ── Step 3 — Contract ────────────────────────────────────────────────────
  const [contract, setContract] = useState({
    isRentActive: 'Yes', contractStatus: 'Active',
    termYears: '', termMonths: '', termDays: '',
    start: '', end: '',
    noticePeriod: '', noticePeriodType: 'Months', noticeDate: '', renewalDate: '',
    monthlyRent: '', currency: 'QAR', paymentMethod: 'Bank Transfer',
    securityDeposit: '', maintenanceCost: '', parkingCost: '', miscCost: '',
    utilities: 'Personal', maintenance: 'Active',
  })
  // Set when the rent figures were copied from the unit's Active rent row (Manage Buildings > Lease/Rent details).
  const [rentSource, setRentSource] = useState('')

  // End date follows start date + term; notice date follows end date - notice period. Both stay editable.
  const termEnd = (start: string, y: string, m: string, d: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !(Number(y) || Number(m) || Number(d))) return ''
    const date = new Date(`${start}T00:00:00Z`)
    date.setUTCFullYear(date.getUTCFullYear() + (Number(y) || 0))
    date.setUTCMonth(date.getUTCMonth() + (Number(m) || 0))
    date.setUTCDate(date.getUTCDate() + (Number(d) || 0) - 1) // a 1-year term from 1 Jan ends on 31 Dec
    return date.toISOString().slice(0, 10)
  }
  const noticeFrom = (end: string, period: string, unit: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || !Number(period)) return ''
    const date = new Date(`${end}T00:00:00Z`), n = Number(period)
    if (unit === 'Years') date.setUTCFullYear(date.getUTCFullYear() - n)
    else if (unit === 'Months') date.setUTCMonth(date.getUTCMonth() - n)
    else date.setUTCDate(date.getUTCDate() - n)
    return date.toISOString().slice(0, 10)
  }
  const updateContract = (patch: Partial<typeof contract>) => setContract(c => {
    const next = { ...c, ...patch }
    if (['start', 'termYears', 'termMonths', 'termDays'].some(k => k in patch)) {
      const end = termEnd(next.start, next.termYears, next.termMonths, next.termDays)
      if (end) next.end = end
    }
    if (['start', 'end', 'termYears', 'termMonths', 'termDays', 'noticePeriod', 'noticePeriodType'].some(k => k in patch)) {
      const notice = noticeFrom(next.end, next.noticePeriod, next.noticePeriodType)
      if (notice) next.noticeDate = notice
    }
    return next
  })

  // Pre-fill rent figures from the unit's Active rent row when a unit is chosen.
  useEffect(() => {
    if (!alloc.unitId) { setRentSource(''); return }
    let alive = true
    listAll<AnyRow>('unit-rents').then(rows => {
      if (!alive) return
      const row = rows.find(r => String(r.UnitID) === String(alloc.unitId) && String(r.Status) === 'Active')
      if (!row) { setRentSource(''); return }
      const amount = (v: unknown) => v === null || v === undefined || v === '' ? '' : String(Number(v))
      setContract(c => ({
        ...c,
        currency: String(row.Currency || c.currency),
        securityDeposit: amount(row.LeaseAmount),
        monthlyRent: amount(row.BaseRent),
        maintenanceCost: amount(row.MaintenanceCost),
        parkingCost: amount(row.PrivParkingCost),
        miscCost: amount(row.MiscCost),
      }))
      setRentSource(`Rent details copied from the unit's Active rent row (${String(row.RentDate ?? '').slice(0, 10)}).`)
    }).catch(() => { if (alive) setRentSource('') })
    return () => { alive = false }
  }, [alloc.unitId])

  // ── Step 6 — Documents ───────────────────────────────────────────────────
  const [docTitle, setDocTitle] = useState('')
  const [docType, setDocType] = useState('Identification (ID)')
  const [docFiles, setDocFiles] = useState<{ file: File; title: string; type: string }[]>([])
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  // The document type follows the ID type chosen on the Identity & Contact step.
  useEffect(() => { if (step === 4 && identity.idType) setDocType(identity.idType) }, [step, identity.idType])

  // ─── Load data ────────────────────────────────────────────────────────────
  useEffect(() => {
    setLoadingData(true)
    Promise.all([
      listAll<AnyRow>('buildings'),
      listAll<AnyRow>('floors'),
      listAll<AnyRow>('units'),
      listAll<AnyRow>('tenants'),
    ]).then(([b, f, u, t]) => {
      setBuildings(b)
      setFloors(f)
      setUnits(u)
      setAllTenants(t)
    }).catch(e => setError(e instanceof Error ? e.message : 'Could not load data')).finally(() => setLoadingData(false))
  }, [])

  // ─── Derived: floors / units for selected building ────────────────────────
  const availableFloors = useMemo(() =>
    floors.filter(f => String(f.Building_BuildingID ?? f.BuildingID) === alloc.buildingId),
    [floors, alloc.buildingId]
  )
  const occupiedUnitIds = useMemo(() => {
    return new Set(allTenants
      .filter(t => !['inactive', 'vacated', 'terminated', 'closed'].includes(String(t.Status ?? '').toLowerCase()))
      .map(t => String(t.UnitID))
    )
  }, [allTenants])
  const availableUnits = useMemo(() =>
    units.filter(u =>
      String(u.Floor_FloorID) === alloc.floorId &&
      !occupiedUnitIds.has(String(u.UnitID))
    ),
    [units, alloc.floorId, occupiedUnitIds]
  )
  const selectedBuilding = buildings.find(b => String(b.BuildingID) === alloc.buildingId)

  // ─── Date helpers ─────────────────────────────────────────────────────────
  const toDbDate = (v: string) => v ? `${v}T00:00:00` : null

  // ─── Validation per step ─────────────────────────────────────────────────
  const validateStep = (s: StepId): string => {
    if (s === 1) {
      if (!alloc.buildingId) return 'Select a building.'
      if (!alloc.floorId) return 'Select a floor.'
      if (!alloc.unitId) return 'Select a unit.'
    }
    if (s === 2) {
      if (!identity.name.trim()) return 'Tenant name is required.'
      if (!identity.idType) return 'ID type is required.'
      if (!identity.idNumber.trim()) return 'ID / registration number is required.'
      if (!identity.idExpiry) return 'ID expiry date is required.'
      if (!identity.nationality.trim()) return 'Nationality is required.'
      if (!identity.contactEmail.trim()) return 'Contact email is required.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.contactEmail)) return 'Enter a valid email address.'
    }
    if (s === 3) {
      if (contract.isRentActive === 'Yes') {
        if (!contract.start) return 'Contract start date is required.'
        if (!contract.end) return 'Contract end date is required.'
        if (contract.start >= contract.end) return 'Contract end date must be after the start date.'
        if (!contract.monthlyRent || Number(contract.monthlyRent) <= 0) return 'Monthly rent must be greater than zero.'
        if (!contract.currency.trim()) return 'Currency is required.'
        const expectedEnd = termEnd(contract.start, contract.termYears, contract.termMonths, contract.termDays)
        if (expectedEnd && contract.end !== expectedEnd) return `Contract end date must match the term (${[contract.termYears && `${contract.termYears} year(s)`, contract.termMonths && `${contract.termMonths} month(s)`, contract.termDays && `${contract.termDays} day(s)`].filter(Boolean).join(', ')}): expected ${expectedEnd}. Change the term or the end date.`
        if (contract.noticeDate && (contract.noticeDate > contract.end || contract.noticeDate < contract.start)) return 'Notice date must fall between the contract start and end dates.'
        if (contract.renewalDate && (contract.renewalDate < contract.start || contract.renewalDate > contract.end)) return 'Renewal date must fall within the contract period.'
        for (const [label, v] of [['Lease amount / security deposit', contract.securityDeposit], ['Monthly maintenance', contract.maintenanceCost], ['Private parking cost', contract.parkingCost], ['Miscellaneous cost', contract.miscCost]] as const) {
          if (v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0)) return `${label} must be a non-negative amount.`
        }
      }
    }
    return ''
  }

  // ─── Save tenant (after step 2) ──────────────────────────────────────────
  const saveTenantRecord = async () => {
    if (savedTenantId) return savedTenantId // already saved
    const payload = {
      OrganizationID: Number(selectedBuilding?.Organization_OrganizationID ?? 0),
      BuildingID: Number(alloc.buildingId),
      FloorID: alloc.floorId ? Number(alloc.floorId) : null,
      UnitID: Number(alloc.unitId),
      Type: alloc.type, TenantType: alloc.type, Status: alloc.status,
      Name: identity.name.trim(),
      IDType: identity.idType,
      ID: identity.idNumber.trim(), IDRegistration: identity.idNumber.trim(),
      ExpiryDate: toDbDate(identity.idExpiry),
      Nationality: identity.nationality.trim(),
      Gender: identity.gender || null, DateOfBirth: identity.dateOfBirth ? toDbDate(identity.dateOfBirth) : null,
      MaritalStatus: identity.maritalStatus || null,
      ContactNo: identity.contactNo || null, ContactEmail: identity.contactEmail.trim(),
      NatureOfEmployement: identity.natureOfWork || null,
      EmployementOrganization: identity.company || null, CompanyContact: identity.companyContact || null,
      IsRent: contract.isRentActive === 'Yes' ? 1 : 0,
      UtilitiesResponsibility: contract.utilities || null,
      MaintenanceResponsibility: contract.maintenance || null,
    }
    const saved = await createResource<AnyRow>('tenants', payload)
    const id = Number(saved.TenantID ?? saved.id ?? 0)
    setSavedTenantId(id)
    await saveProfile(id)
    return id
  }

  // Nationality, gender, DOB etc. have no column in the Tenant table; they are kept in TenantProfileDetails.
  // Saved after step 2 and again after step 3 (utilities/maintenance are chosen on the contract step).
  const saveProfile = (id: number) => apiRequest(`/tenants/${id}/profile-details`, { method: 'PUT', body: JSON.stringify({
    Nationality: identity.nationality.trim(), Gender: identity.gender, MaritalStatus: identity.maritalStatus,
    DateOfBirth: identity.dateOfBirth ? String(toDbDate(identity.dateOfBirth)).slice(0, 10) : null,
    CompanyContact: identity.companyContact, UtilitiesResponsibility: contract.utilities, MaintenanceResponsibility: contract.maintenance,
  }) }, { notify: false }).catch(e => setError(`Tenant saved, but nationality/profile details were not saved: ${e instanceof Error ? e.message : 'request failed'}`))

  // ─── Save lease (after step 3) ───────────────────────────────────────────
  const saveLeaseRecord = async (tenantId: number) => {
    if (contract.isRentActive !== 'Yes') return
    await apiRequest('/workflows/leases/tenant', {
      method: 'POST',
      body: JSON.stringify({
        TenantID: tenantId,
        Status: contract.contractStatus,
        StartDate: contract.start,
        EndDate: contract.end,
        ContractTermYears: contract.termYears ? Number(contract.termYears) : null,
        ContractTermMonths: contract.termMonths ? Number(contract.termMonths) : null,
        ContractTermDays: contract.termDays ? Number(contract.termDays) : null,
        NoticePeriod: contract.noticePeriod ? Number(contract.noticePeriod) : null,
        NoticePeriodType: contract.noticePeriodType,
        NoticeDate: contract.noticeDate || null,
        MonthlyRent: Number(contract.monthlyRent),
        Currency: contract.currency,
        SecurityDeposit: Number(contract.securityDeposit || 0),
        MaintenanceCost: contract.maintenanceCost === '' ? null : Number(contract.maintenanceCost),
        PrivParkingCost: contract.parkingCost === '' ? null : Number(contract.parkingCost),
        MiscCost: contract.miscCost === '' ? null : Number(contract.miscCost),
        PaymentMethod: contract.paymentMethod,
        RenewalDate: contract.renewalDate || null,
      }),
    })
  }

  // ─── Upload all queued documents ─────────────────────────────────────────
  const uploadAllDocuments = async (tenantId: number) => {
    for (const doc of docFiles) {
      const form = new FormData()
      form.append('tenantId', String(tenantId))
      form.append('type', doc.type)
      form.append('title', doc.title || doc.file.name)
      form.append('file', doc.file)
      await apiUpload<unknown>('/tenant-files', form)
    }
  }

  // ─── Navigation ──────────────────────────────────────────────────────────
  const goNext = async () => {
    setError('')
    const err = validateStep(step)
    if (err) { setError(err); return }
    setSaving(true)
    try {
      if (step === 2) {
        // Save the tenant record as soon as we have identity data
        await saveTenantRecord()
        setNotice('Tenant draft saved.')
      }
      if (step === 3 && savedTenantId) {
        await saveLeaseRecord(savedTenantId)
        await saveProfile(savedTenantId)
        setNotice('Contract details saved.')
      }
      setStep(s => (s < 4 ? (s + 1) as StepId : s))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save data. Try again.')
    } finally { setSaving(false) }
  }

  const goBack = () => {
    setError('')
    setStep(s => (s > 1 ? (s - 1) as StepId : s))
  }

  const handleSaveDraft = async () => {
    if (!identity.name.trim()) { setError('Enter at least a tenant name before saving a draft.'); return }
    setSaving(true); setError('')
    try {
      const id = await saveTenantRecord()
      setNotice(`Draft saved — tenant ID ${id}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save draft.')
    } finally { setSaving(false) }
  }

  const handleComplete = async () => {
    setError('')
    const err = validateStep(step)
    if (err) { setError(err); return }
    setSaving(true)
    try {
      const tenantId = savedTenantId ?? await saveTenantRecord()
      if (contract.isRentActive === 'Yes' && !savedTenantId) {
        await saveLeaseRecord(tenantId)
      }
      if (docFiles.length) await uploadAllDocuments(tenantId)
      onComplete(tenantId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not complete tenant setup.')
    } finally { setSaving(false) }
  }

  const addPendingDoc = () => {
    if (!pendingFile) return
    setDocFiles(prev => [...prev, { file: pendingFile, title: docTitle || pendingFile.name, type: docType }])
    setPendingFile(null)
    setDocTitle('')
  }

  // ─── Progress bar ─────────────────────────────────────────────────────────
  const progress = ((step - 1) / (STEPS.length - 1)) * 100

  if (loadingData) {
    return (
      <div className="flex min-h-64 items-center justify-center text-slate-500 text-sm">
        Loading buildings and units…
      </div>
    )
  }

  return (
    <div className="page-stack bm-root pb-20">
      <PageHeader inTopbar title="Create New Tenant" subtitle={`Step ${step} of ${STEPS.length}: ${STEPS[step - 1].label}`} />
      <div className="bm-editor-card tm-steps">
        {/* Progress bar */}
        <div className="mt-3">
          <div className="mb-2 flex justify-between gap-1">
            {STEPS.map(s => (
              <button
                key={s.id}
                onClick={() => { if (s.id < step) setStep(s.id) }}
                className={`flex flex-1 flex-col items-center gap-1 text-[10px] font-semibold leading-tight transition ${s.id === step ? 'text-sky-700' : s.id < step ? 'text-emerald-600 cursor-pointer' : 'text-slate-400 cursor-default'}`}
              >
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold border-2 transition ${s.id === step ? 'border-sky-500 bg-sky-500 text-white' : s.id < step ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-white text-slate-400'}`}>
                  {s.id < step ? <Check size={12} /> : s.id}
                </span>
                <span className="hidden sm:block">{s.label}</span>
              </button>
            ))}
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100">
            <div
              className="h-1.5 rounded-full bg-sky-500 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>

      <div className="form-shell space-y-5">
        {/* Error / notice */}
        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex justify-between">
            <span>{error}</span>
            <button onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700 flex justify-between">
            <span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}

        {/* ── STEP 1: Allocation ────────────────────────────────────────── */}
        {step === 1 && (
          <Card title="Allocation">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <div>
                <label className="bm-field">
                  <span className={lbl}>Building{reqStar}</span>
                  <select
                    className={inp}
                    value={alloc.buildingId}
                    onChange={e => setAlloc(a => ({ ...a, buildingId: e.target.value, floorId: '', unitId: '' }))}
                  >
                    <option value="">Select building…</option>
                    {buildings.map(b => (
                      <option key={b.BuildingID} value={String(b.BuildingID)}>
                        {String(b.BuildingName ?? b.Name ?? b.BuildingID)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label className="bm-field">
                  <span className={lbl}>Floor{reqStar}</span>
                  <select
                    className={inp}
                    value={alloc.floorId}
                    disabled={!alloc.buildingId}
                    onChange={e => setAlloc(a => ({ ...a, floorId: e.target.value, unitId: '' }))}
                  >
                    <option value="">Select floor…</option>
                    {availableFloors.map(f => (
                      <option key={f.FloorID} value={String(f.FloorID)}>
                        {String(f.FloorName ?? f.FloorCode ?? f.FloorID)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <label className="bm-field">
                  <span className={lbl}>Unit (available only){reqStar}</span>
                  <select
                    className={inp}
                    value={alloc.unitId}
                    disabled={!alloc.floorId}
                    onChange={e => setAlloc(a => ({ ...a, unitId: e.target.value }))}
                  >
                    <option value="">Select unit…</option>
                    {availableUnits.map(u => (
                      <option key={u.UnitID} value={String(u.UnitID)}>
                        {String(u.UnitName ?? u.UnitCode ?? u.UnitID)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <Field label="Tenant status" value={alloc.status} onChange={v => setAlloc(a => ({ ...a, status: v }))} options={['Active', 'InActive']} />
              <Field label="Tenant type" value={alloc.type} onChange={v => setAlloc(a => ({ ...a, type: v }))} options={['Personal', 'Company']} />
            </div>
            {availableUnits.length === 0 && alloc.floorId && (
              <p className="mt-3 text-xs font-semibold text-amber-600">⚠ No available units on this floor. All units may be occupied or inactive.</p>
            )}
          </Card>
        )}

        {/* ── STEP 2: Identity & Contact ───────────────────────────────── */}
        {step === 2 && (
          <Card title="Tenant Identity and Contact">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {/* Same order as Tenant Details on the Tenants & Rentals page: name on its own row, then ID, personal, contact and work details. */}
              <Field label="Tenant name" value={identity.name} onChange={v => setIdentity(i => ({ ...i, name: v }))} required />
              <div className="md:col-start-1"><Field label="ID type" value={identity.idType} onChange={v => setIdentity(i => ({ ...i, idType: v }))} required options={ID_TYPES} /></div>
              <Field label="ID / Registration number" value={identity.idNumber} onChange={v => setIdentity(i => ({ ...i, idNumber: v }))} required />
              <Field label="ID expiry date" type="date" value={identity.idExpiry} onChange={v => setIdentity(i => ({ ...i, idExpiry: v }))} required />
              <Field label="Gender" value={identity.gender} onChange={v => setIdentity(i => ({ ...i, gender: v }))} options={['', 'Male', 'Female', 'Other']} />
              <Field label="Date of birth" type="date" value={identity.dateOfBirth} onChange={v => setIdentity(i => ({ ...i, dateOfBirth: v }))} />
              <Field label="Marital status" value={identity.maritalStatus} onChange={v => setIdentity(i => ({ ...i, maritalStatus: v }))} options={['', 'Single', 'Married', 'Divorced', 'Widowed']} />
              <Field label="Nationality / Country" value={identity.nationality} onChange={v => setIdentity(i => ({ ...i, nationality: v }))} required options={countryOptions(identity.nationality)} />
              <Field label="Contact phone" value={identity.contactNo} onChange={v => setIdentity(i => ({ ...i, contactNo: v }))} />
              <Field label="Contact email" type="email" value={identity.contactEmail} onChange={v => setIdentity(i => ({ ...i, contactEmail: v }))} required />
              <Field label="Nature of work" value={identity.natureOfWork} onChange={v => setIdentity(i => ({ ...i, natureOfWork: v }))} options={['Employed', 'Self Employed', 'Business', 'Other']} />
              <Field label="Employer / company name" value={identity.company} onChange={v => setIdentity(i => ({ ...i, company: v }))} />
              <Field label="Company contact" value={identity.companyContact} onChange={v => setIdentity(i => ({ ...i, companyContact: v }))} />
              <div className="md:col-span-2 xl:col-span-3">
                <label className="bm-field"><span className={lbl}>General comments</span><textarea className={inp} rows={2} value={identity.comments} onChange={e => setIdentity(i => ({ ...i, comments: e.target.value }))} /></label>
              </div>
            </div>
          </Card>
        )}

        {/* ── STEP 3: Contract ─────────────────────────────────────────── */}
        {step === 3 && (
          <Card title="Rental / Contract Details">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Field label="Is rental active?" value={contract.isRentActive} onChange={v => setContract(c => ({ ...c, isRentActive: v }))} options={['Yes', 'No']} />
              <Field label="Contract status" value={contract.contractStatus} onChange={v => setContract(c => ({ ...c, contractStatus: v }))} options={['Active', 'Inactive', 'Draft']} />
              {contract.isRentActive === 'Yes' && <>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Term — years" type="number" value={contract.termYears} onChange={v => updateContract({ termYears: v })} />
                  <Field label="Months" type="number" value={contract.termMonths} onChange={v => updateContract({ termMonths: v })} />
                  <Field label="Days" type="number" value={contract.termDays} onChange={v => updateContract({ termDays: v })} />
                </div>
                <Field label="Contract start date" type="date" value={contract.start} onChange={v => updateContract({ start: v })} required />
                <Field label="Contract end date" type="date" value={contract.end} onChange={v => updateContract({ end: v })} required />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Notice period" type="number" value={contract.noticePeriod} onChange={v => updateContract({ noticePeriod: v })} />
                  <Field label="Unit" value={contract.noticePeriodType} onChange={v => updateContract({ noticePeriodType: v })} options={['Days', 'Months', 'Years']} />
                </div>
                <Field label="Notice date" type="date" value={contract.noticeDate} onChange={v => updateContract({ noticeDate: v })} />
                <Field label="Renewal date" type="date" value={contract.renewalDate} onChange={v => updateContract({ renewalDate: v })} />
                {rentSource && <p className="md:col-span-2 xl:col-span-3 text-xs font-semibold text-sky-700">{rentSource}</p>}
                <Field label="Currency" value={contract.currency} onChange={v => setContract(c => ({ ...c, currency: v }))} required options={contract.currency && !CURRENCIES.includes(contract.currency) ? [contract.currency, ...CURRENCIES] : CURRENCIES} />
                <Field label="Lease amount / security deposit" type="number" value={contract.securityDeposit} onChange={v => setContract(c => ({ ...c, securityDeposit: v }))} />
                <Field label="Monthly rent (base rent)" type="number" value={contract.monthlyRent} onChange={v => setContract(c => ({ ...c, monthlyRent: v }))} required />
                <Field label="Monthly maintenance" type="number" value={contract.maintenanceCost} onChange={v => setContract(c => ({ ...c, maintenanceCost: v }))} />
                <Field label="Private parking cost" type="number" value={contract.parkingCost} onChange={v => setContract(c => ({ ...c, parkingCost: v }))} />
                <Field label="Miscellaneous cost" type="number" value={contract.miscCost} onChange={v => setContract(c => ({ ...c, miscCost: v }))} />
                <Field label="Payment method" value={contract.paymentMethod} onChange={v => setContract(c => ({ ...c, paymentMethod: v }))} options={['Bank Transfer', 'Cash', 'Online', 'Credit Card', 'Debit Card', 'Cheque', 'Cash Deposit']} />
              </>}
              <Field label="Electricity / water responsibility" value={contract.utilities} onChange={v => setContract(c => ({ ...c, utilities: v }))} options={['Personal', 'Company', 'Included']} />
              <Field label="Maintenance responsibility" value={contract.maintenance} onChange={v => setContract(c => ({ ...c, maintenance: v }))} options={['Active', 'InActive']} />
            </div>
          </Card>
        )}

        {/* ── STEP 6: Documents ────────────────────────────────────────── */}
        {step === 4 && (
          <Card title="Documents">
            {/* Upload area */}
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 mb-5">
              <div className="grid gap-3 sm:grid-cols-3 mb-3">
                <label className="bm-field">
                  <span className={lbl}>Document type</span>
                  <select className={inp} value={docType} onChange={e => setDocType(e.target.value)}>
                    {TENANT_DOC_TYPES.map(t => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label className="bm-field">
                  <span className={lbl}>Title</span>
                  <input className={inp} value={docTitle} onChange={e => setDocTitle(e.target.value)} placeholder="Optional title" />
                </label>
                <label className="bm-field cursor-pointer">
                  <span className={lbl}>File</span>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-500">
                    <FileUp size={15} />
                    <span className="truncate">{pendingFile ? pendingFile.name : 'Choose file…'}</span>
                  </div>
                  <input type="file" className="sr-only" onChange={e => { const f = e.target.files?.[0] ?? null; setPendingFile(f); setDocTitle(f ? f.name : '') }} />
                </label>
              </div>
              <button
                type="button"
                onClick={addPendingDoc}
                disabled={!pendingFile}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                <FileUp size={14} /> Add to upload queue
              </button>
            </div>

            {/* Queue */}
            {docFiles.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-4">No documents queued yet. Documents will be uploaded when you click Complete.</p>
            ) : (
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100 text-left text-xs font-semibold uppercase text-slate-600">
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Title</th>
                    <th className="px-3 py-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {docFiles.map((d, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-medium">{d.file.name}</td>
                      <td className="px-3 py-2">{d.type}</td>
                      <td className="px-3 py-2">{d.title}</td>
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => setDocFiles(prev => prev.filter((_, j) => j !== i))} className="text-rose-500 hover:text-rose-700" aria-label="Remove">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {savedTenantId && (
              <p className="mt-3 text-xs text-slate-400">Tenant ID {savedTenantId} is ready. Documents will be uploaded when you click Complete.</p>
            )}
          </Card>
        )}

        {/* ── Footer navigation ─────────────────────────────────────────── */}
        <div className="fixed bottom-4 left-[258px] right-4 z-40 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-5 py-4 shadow-[0_-4px_20px_rgba(15,23,42,0.12)] max-sm:left-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            {step >= 2 && (
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={saving}
                className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
              >
                Save draft
              </button>
            )}
          </div>
          <div className="flex gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={goBack}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                <ChevronLeft size={16} /> Back
              </button>
            )}
            {step < 4 ? (
              <button
                type="button"
                onClick={goNext}
                disabled={saving}
                className="inline-flex min-w-28 items-center justify-center gap-2 rounded-lg border-2 border-blue-700 bg-blue-600 px-6 py-3 text-sm font-bold text-white shadow-md hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Next'} <ChevronRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleComplete}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Complete'} <Check size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
