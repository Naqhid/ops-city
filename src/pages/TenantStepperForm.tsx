/**
 * TenantStepperForm — 6-step wizard for creating a new tenant.
 * Step 1: Allocation (org, building, floor, unit)
 * Step 2: Identity & Contact
 * Step 3: Rental / Contract details
 * Step 4: Previous landlord / lease details
 * Step 5: Referee, settlement, broker
 * Step 6: Documents
 *
 * Calls the same backend endpoints as TenantsPage:
 *   POST /api/tenants            → create tenant
 *   POST /api/workflows/leases/tenant → create lease
 *   POST /api/tenant-files       → upload documents
 */
import React, { useEffect, useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, FileUp, Trash2, X } from 'lucide-react'
import { apiRequest, apiUpload, createResource, listAll } from '../lib/api'

// ─── Types ──────────────────────────────────────────────────────────────────
type AnyRow = Record<string, any>
type StepId = 1 | 2 | 3 | 4 | 5 | 6

interface Props {
  onCancel: () => void
  onComplete: (tenantId: number) => void
  initialAllocation?: { organizationId: number; buildingId: number; floorId: number; unitId: number } | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
const inp =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100'
const lbl = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500'
const reqStar = <span className="ml-0.5 text-rose-500">*</span>

function Field({
  label, value, onChange, type = 'text', required, options, placeholder, disabled,
}: {
  label: string; value?: string; onChange?: (v: string) => void; type?: string
  required?: boolean; options?: (string | { label: string; value: string })[]
  placeholder?: string; disabled?: boolean
}) {
  return (
    <label className="block min-w-0">
      <span className={lbl}>{label}{required && reqStar}</span>
      {options
        ? <select className={inp} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
            {options.map(o => typeof o === 'string'
              ? <option key={o} value={o}>{o}</option>
              : <option key={o.value} value={o.value}>{o.label}</option>
            )}
          </select>
        : <input
            className={`${inp} ${disabled ? 'bg-slate-100 text-slate-400' : ''}`}
            type={type} value={value ?? ''} placeholder={placeholder}
            disabled={disabled} onChange={e => onChange?.(e.target.value)}
          />
      }
    </label>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <h3 className="font-semibold text-slate-800">{title}</h3>
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

const STEPS: { id: StepId; label: string }[] = [
  { id: 1, label: 'Allocation' },
  { id: 2, label: 'Identity & Contact' },
  { id: 3, label: 'Contract' },
  { id: 4, label: 'Previous Lease' },
  { id: 5, label: 'Referee & Broker' },
  { id: 6, label: 'Documents' },
]

// ─── Component ───────────────────────────────────────────────────────────────
export default function TenantStepperForm({ onCancel, onComplete, initialAllocation }: Props) {
  const [step, setStep] = useState<StepId>(1)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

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
    monthlyRent: '', currency: 'QAR', paymentMethod: 'Bank Transfer', rentReference: '',
    securityDeposit: '', securityDepositCurrency: 'QAR', securityDepositMethod: 'Cash Deposit', securityDepositRef: '',
    utilities: 'Personal', maintenance: 'Active',
  })

  // ── Step 4 — Previous landlord ───────────────────────────────────────────
  const [previous, setPrevious] = useState({
    building: '', address: '', start: '', end: '', noticePeriod: '', noticeDate: '',
    renewalDate: '', currency: 'QAR', amount: '', paymentMethod: 'Cheque', reference: '', comments: '',
  })

  // ── Step 5 — Referee, settlement, broker ─────────────────────────────────
  const [referee, setReferee] = useState({
    name: '', address: '', id: '', phone: '', company: '', email: '', comments: '',
  })
  const [settlement, setSettlement] = useState({
    amount: '', date: '', paymentMethod: 'Cheque', reference: '', comments: '',
  })
  const [broker, setBroker] = useState({
    name: '', id: '', cost: '', paymentMethod: 'Cheque', payDate: '', reference: '',
  })

  // ── Step 6 — Documents ───────────────────────────────────────────────────
  const [docTitle, setDocTitle] = useState('')
  const [docType, setDocType] = useState('Identification')
  const [docFiles, setDocFiles] = useState<{ file: File; title: string; type: string }[]>([])
  const [pendingFile, setPendingFile] = useState<File | null>(null)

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
      AddressLine1: identity.address1 || null, AddressLine2: identity.address2 || null,
      NatureOfEmployement: identity.natureOfWork || null,
      EmployementOrganization: identity.company || null, CompanyContact: identity.companyContact || null,
      PassportNo: identity.passportNo || null,
      PassportExpiry: identity.passportExpiry ? toDbDate(identity.passportExpiry) : null,
      VisaNo: identity.visaNo || null,
      VisaExpiry: identity.visaExpiry ? toDbDate(identity.visaExpiry) : null,
      IsRent: contract.isRentActive === 'Yes' ? 1 : 0,
      UtilitiesResponsibility: contract.utilities || null,
      MaintenanceResponsibility: contract.maintenance || null,
      RefereeName: referee.name || null, RefereeAddress: referee.address || null,
      RefereeID: referee.id || null, RefereePhone: referee.phone || null,
      RefereeCompany: referee.company || null, RefereeEmail: referee.email || null,
      RefereeComments: referee.comments || null,
      PreviousBuilding: previous.building || null, PreviousAddress: previous.address || null,
      PreviousStartDate: previous.start ? toDbDate(previous.start) : null,
      PreviousEndDate: previous.end ? toDbDate(previous.end) : null,
      PreviousComments: previous.comments || null,
      BrokerName: broker.name || null, BrokerID: broker.id || null,
      BrokerCost: broker.cost || null, BrokerPayMethod: broker.paymentMethod || null,
      BrokerDate: broker.payDate ? toDbDate(broker.payDate) : null,
      BrokerReference: broker.reference || null,
    }
    const saved = await createResource<AnyRow>('tenants', payload)
    const id = Number(saved.TenantID ?? saved.id ?? 0)
    setSavedTenantId(id)
    return id
  }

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
        PaymentMethod: contract.paymentMethod,
        Reference: contract.rentReference || null,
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
        setNotice('Contract details saved.')
      }
      setStep(s => (s < 6 ? (s + 1) as StepId : s))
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
    <div className="min-h-screen bg-slate-50 pb-20">
      {/* Header */}
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-6 py-4 shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-sky-600">Create New Tenant</div>
            <h1 className="mt-0.5 text-lg font-bold text-slate-900">
              Step {step} of {STEPS.length}: {STEPS[step - 1].label}
            </h1>
          </div>
          <button onClick={onCancel} className="rounded-full border border-slate-200 p-2 text-slate-400 hover:bg-slate-100" aria-label="Cancel">
            <X size={18} />
          </button>
        </div>
        {/* Progress bar */}
        <div className="mx-auto mt-3 max-w-5xl">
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

      <div className="mx-auto max-w-5xl px-4 py-6 space-y-5">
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
          <Card title="Allocation — Where will this tenant live?">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <div>
                <label className="block min-w-0">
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
                <label className="block min-w-0">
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
                <label className="block min-w-0">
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
              <Field label="Tenant name" value={identity.name} onChange={v => setIdentity(i => ({ ...i, name: v }))} required />
              <Field label="ID type" value={identity.idType} onChange={v => setIdentity(i => ({ ...i, idType: v }))} required options={['Identification (ID)', 'Driving License', 'Passport', 'Commercial Registration No.', 'Residence Permit']} />
              <Field label="ID / Registration number" value={identity.idNumber} onChange={v => setIdentity(i => ({ ...i, idNumber: v }))} required />
              <Field label="ID expiry date" type="date" value={identity.idExpiry} onChange={v => setIdentity(i => ({ ...i, idExpiry: v }))} required />
              <Field label="Nationality / Country" value={identity.nationality} onChange={v => setIdentity(i => ({ ...i, nationality: v }))} required />
              <Field label="Gender" value={identity.gender} onChange={v => setIdentity(i => ({ ...i, gender: v }))} options={['', 'Male', 'Female', 'Other']} />
              <Field label="Date of birth" type="date" value={identity.dateOfBirth} onChange={v => setIdentity(i => ({ ...i, dateOfBirth: v }))} />
              <Field label="Marital status" value={identity.maritalStatus} onChange={v => setIdentity(i => ({ ...i, maritalStatus: v }))} options={['', 'Single', 'Married', 'Divorced', 'Widowed']} />
              <Field label="Contact phone" value={identity.contactNo} onChange={v => setIdentity(i => ({ ...i, contactNo: v }))} />
              <Field label="Contact email" type="email" value={identity.contactEmail} onChange={v => setIdentity(i => ({ ...i, contactEmail: v }))} required />
              <Field label="Address line 1" value={identity.address1} onChange={v => setIdentity(i => ({ ...i, address1: v }))} />
              <Field label="Address line 2" value={identity.address2} onChange={v => setIdentity(i => ({ ...i, address2: v }))} />
              <Field label="Nature of work" value={identity.natureOfWork} onChange={v => setIdentity(i => ({ ...i, natureOfWork: v }))} options={['Employed', 'Self Employed', 'Business', 'Other']} />
              <Field label="Employer / company name" value={identity.company} onChange={v => setIdentity(i => ({ ...i, company: v }))} />
              <Field label="Company contact" value={identity.companyContact} onChange={v => setIdentity(i => ({ ...i, companyContact: v }))} />
              <Field label="Passport number" value={identity.passportNo} onChange={v => setIdentity(i => ({ ...i, passportNo: v }))} />
              <Field label="Passport expiry" type="date" value={identity.passportExpiry} onChange={v => setIdentity(i => ({ ...i, passportExpiry: v }))} />
              <Field label="Visa number" value={identity.visaNo} onChange={v => setIdentity(i => ({ ...i, visaNo: v }))} />
              <Field label="Visa expiry" type="date" value={identity.visaExpiry} onChange={v => setIdentity(i => ({ ...i, visaExpiry: v }))} />
              <div className="md:col-span-2 xl:col-span-3">
                <label className="block"><span className={lbl}>General comments</span><textarea className={inp} rows={2} value={identity.comments} onChange={e => setIdentity(i => ({ ...i, comments: e.target.value }))} /></label>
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
                  <Field label="Term — years" type="number" value={contract.termYears} onChange={v => setContract(c => ({ ...c, termYears: v }))} />
                  <Field label="Months" type="number" value={contract.termMonths} onChange={v => setContract(c => ({ ...c, termMonths: v }))} />
                  <Field label="Days" type="number" value={contract.termDays} onChange={v => setContract(c => ({ ...c, termDays: v }))} />
                </div>
                <Field label="Contract start date" type="date" value={contract.start} onChange={v => setContract(c => ({ ...c, start: v }))} required />
                <Field label="Contract end date" type="date" value={contract.end} onChange={v => setContract(c => ({ ...c, end: v }))} required />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Notice period" type="number" value={contract.noticePeriod} onChange={v => setContract(c => ({ ...c, noticePeriod: v }))} />
                  <Field label="Unit" value={contract.noticePeriodType} onChange={v => setContract(c => ({ ...c, noticePeriodType: v }))} options={['Days', 'Months', 'Years']} />
                </div>
                <Field label="Notice date" type="date" value={contract.noticeDate} onChange={v => setContract(c => ({ ...c, noticeDate: v }))} />
                <Field label="Renewal date" type="date" value={contract.renewalDate} onChange={v => setContract(c => ({ ...c, renewalDate: v }))} />
                <Field label="Monthly rent" type="number" value={contract.monthlyRent} onChange={v => setContract(c => ({ ...c, monthlyRent: v }))} required />
                <Field label="Currency" value={contract.currency} onChange={v => setContract(c => ({ ...c, currency: v.toUpperCase() }))} required />
                <Field label="Payment method" value={contract.paymentMethod} onChange={v => setContract(c => ({ ...c, paymentMethod: v }))} options={['Bank Transfer', 'Cash', 'Online', 'Credit Card', 'Debit Card', 'Cheque', 'Cash Deposit']} />
                <Field label="Rent reference" value={contract.rentReference} onChange={v => setContract(c => ({ ...c, rentReference: v }))} />
                <Field label="Security deposit amount" type="number" value={contract.securityDeposit} onChange={v => setContract(c => ({ ...c, securityDeposit: v }))} />
                <Field label="Security deposit currency" value={contract.securityDepositCurrency} onChange={v => setContract(c => ({ ...c, securityDepositCurrency: v.toUpperCase() }))} />
                <Field label="Security deposit method" value={contract.securityDepositMethod} onChange={v => setContract(c => ({ ...c, securityDepositMethod: v }))} options={['Cash Deposit', 'Cheque', 'Bank Transfer', 'Amanah/Trust Deposit']} />
                <Field label="Security deposit reference" value={contract.securityDepositRef} onChange={v => setContract(c => ({ ...c, securityDepositRef: v }))} />
              </>}
              <Field label="Electricity / water responsibility" value={contract.utilities} onChange={v => setContract(c => ({ ...c, utilities: v }))} options={['Personal', 'Company', 'Included']} />
              <Field label="Maintenance responsibility" value={contract.maintenance} onChange={v => setContract(c => ({ ...c, maintenance: v }))} options={['Active', 'InActive']} />
            </div>
          </Card>
        )}

        {/* ── STEP 4: Previous landlord ────────────────────────────────── */}
        {step === 4 && (
          <Card title="Previous Landlord / Lease Details (optional)">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Field label="Previous building / landlord" value={previous.building} onChange={v => setPrevious(p => ({ ...p, building: v }))} />
              <Field label="Previous address" value={previous.address} onChange={v => setPrevious(p => ({ ...p, address: v }))} />
              <Field label="Lease start date" type="date" value={previous.start} onChange={v => setPrevious(p => ({ ...p, start: v }))} />
              <Field label="Lease end date" type="date" value={previous.end} onChange={v => setPrevious(p => ({ ...p, end: v }))} />
              <Field label="Notice period" value={previous.noticePeriod} onChange={v => setPrevious(p => ({ ...p, noticePeriod: v }))} />
              <Field label="Notice date" type="date" value={previous.noticeDate} onChange={v => setPrevious(p => ({ ...p, noticeDate: v }))} />
              <Field label="Renewal date" type="date" value={previous.renewalDate} onChange={v => setPrevious(p => ({ ...p, renewalDate: v }))} />
              <Field label="Currency" value={previous.currency} onChange={v => setPrevious(p => ({ ...p, currency: v.toUpperCase() }))} />
              <Field label="Lease amount" type="number" value={previous.amount} onChange={v => setPrevious(p => ({ ...p, amount: v }))} />
              <Field label="Payment method" value={previous.paymentMethod} onChange={v => setPrevious(p => ({ ...p, paymentMethod: v }))} options={['Cheque', 'Bank Transfer', 'Cash', 'Online']} />
              <Field label="Reference" value={previous.reference} onChange={v => setPrevious(p => ({ ...p, reference: v }))} />
              <div className="md:col-span-2 xl:col-span-3">
                <label className="block"><span className={lbl}>Comments</span><textarea className={inp} rows={2} value={previous.comments} onChange={e => setPrevious(p => ({ ...p, comments: e.target.value }))} /></label>
              </div>
            </div>
          </Card>
        )}

        {/* ── STEP 5: Referee, settlement, broker ──────────────────────── */}
        {step === 5 && (
          <>
            <Card title="Reference / Referee">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Referee name" value={referee.name} onChange={v => setReferee(r => ({ ...r, name: v }))} />
                <Field label="Referee address" value={referee.address} onChange={v => setReferee(r => ({ ...r, address: v }))} />
                <Field label="Referee ID" value={referee.id} onChange={v => setReferee(r => ({ ...r, id: v }))} />
                <Field label="Referee phone" value={referee.phone} onChange={v => setReferee(r => ({ ...r, phone: v }))} />
                <Field label="Referee company" value={referee.company} onChange={v => setReferee(r => ({ ...r, company: v }))} />
                <Field label="Referee email" type="email" value={referee.email} onChange={v => setReferee(r => ({ ...r, email: v }))} />
                <div className="md:col-span-2 xl:col-span-3">
                  <label className="block"><span className={lbl}>Comments</span><textarea className={inp} rows={2} value={referee.comments} onChange={e => setReferee(r => ({ ...r, comments: e.target.value }))} /></label>
                </div>
              </div>
            </Card>
            <Card title="Settlement">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Settlement amount" type="number" value={settlement.amount} onChange={v => setSettlement(s => ({ ...s, amount: v }))} />
                <Field label="Settlement date" type="date" value={settlement.date} onChange={v => setSettlement(s => ({ ...s, date: v }))} />
                <Field label="Payment method" value={settlement.paymentMethod} onChange={v => setSettlement(s => ({ ...s, paymentMethod: v }))} options={['Cheque', 'Bank Transfer', 'Cash']} />
                <Field label="Reference" value={settlement.reference} onChange={v => setSettlement(s => ({ ...s, reference: v }))} />
                <div className="md:col-span-2 xl:col-span-3">
                  <label className="block"><span className={lbl}>Comments</span><textarea className={inp} rows={2} value={settlement.comments} onChange={e => setSettlement(s => ({ ...s, comments: e.target.value }))} /></label>
                </div>
              </div>
            </Card>
            <Card title="Broker">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Broker name" value={broker.name} onChange={v => setBroker(b => ({ ...b, name: v }))} />
                <Field label="Broker ID" value={broker.id} onChange={v => setBroker(b => ({ ...b, id: v }))} />
                <Field label="Broker fee / cost" type="number" value={broker.cost} onChange={v => setBroker(b => ({ ...b, cost: v }))} />
                <Field label="Payment method" value={broker.paymentMethod} onChange={v => setBroker(b => ({ ...b, paymentMethod: v }))} options={['Cheque', 'Bank Transfer', 'Cash']} />
                <Field label="Payment date" type="date" value={broker.payDate} onChange={v => setBroker(b => ({ ...b, payDate: v }))} />
                <Field label="Reference" value={broker.reference} onChange={v => setBroker(b => ({ ...b, reference: v }))} />
              </div>
            </Card>
          </>
        )}

        {/* ── STEP 6: Documents ────────────────────────────────────────── */}
        {step === 6 && (
          <Card title="Documents">
            {/* Upload area */}
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 mb-5">
              <div className="grid gap-3 sm:grid-cols-3 mb-3">
                <label className="block">
                  <span className={lbl}>Document type</span>
                  <select className={inp} value={docType} onChange={e => setDocType(e.target.value)}>
                    {['Identification', 'Contract', 'Passport Copy', 'Visa', 'Registration', 'Invoice', 'Payment Receipt', 'Other'].map(t => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className={lbl}>Title</span>
                  <input className={inp} value={docTitle} onChange={e => setDocTitle(e.target.value)} placeholder="Optional title" />
                </label>
                <label className="block cursor-pointer">
                  <span className={lbl}>File</span>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-500">
                    <FileUp size={15} />
                    <span className="truncate">{pendingFile ? pendingFile.name : 'Choose file…'}</span>
                  </div>
                  <input type="file" className="sr-only" onChange={e => setPendingFile(e.target.files?.[0] ?? null)} />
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
            {step < 6 ? (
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
