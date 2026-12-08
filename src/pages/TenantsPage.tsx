import React, { useEffect, useMemo, useState } from "react";
import { apiBlob, apiRequest as apiRequestWithToasts, apiUpload as apiUploadWithToasts, createResource, listAll, updateResource } from "../lib/api";
import { Download, Eye, Pencil, Trash2 } from "lucide-react";
import { DataTable } from "../shared";
import { TenantAgreementsTab } from "./TenantAgreementsTab";
import { InvoiceHistoryModal } from "./InvoiceHistoryModal";

function apiRequest<T>(path: string, init: RequestInit = {}) {
  return apiRequestWithToasts<T>(path, init, { notify: false });
}
function apiUpload<T>(path: string, form: FormData) {
  return apiUploadWithToasts<T>(path, form, { notify: false });
}

type Building = {
  id: string; recordId: string; organizationId: string; name: string; type: string; category: string; categoryName: string;
  address: string; latitude: string; longitude: string; status: string; electricity: string; water: string;
};
type Tenant = {
  id: number; name: string; type: string; status: string; floor: string; floorCode: string;
  unit: string; unitCode: string; buildingId: string; raw: Record<string, any>;
};
type RentRow = {
  id: number; year: number; month: string; date: string; type: string; method: string;
  description: string; currency: string; total: number; paid: number; balance: number;
  posted?: boolean;
};
type TenantDocument = { id: number; name: string; type: string; title: string; updatedDate: string };
type ActivityRow = { ActivityID: number; EntityType: string; EntityID: string; Action: string; Changes: unknown; ActorEmail: string; CreatedAt: string };

const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const inputClass = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";
const labelClass = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500";
const cardClass = "rounded-2xl border border-slate-200 bg-white shadow-sm";

function dateForInput(value: unknown): string {
  const text = String(value ?? "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const parsed = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text ? text : "";
  }
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  return match ? dateForInput(`${match[3]}-${match[2]}-${match[1]}`) : "";
}
function databaseDate(value: string): string {
  const iso = dateForInput(value);
  if (!iso) throw new Error("Enter a valid date.");
  return `${iso}T00:00:00`;
}
function tenantFromRow(row: Record<string, any>): Tenant {
  return {
    id: Number(row.TenantID),
    name: String(row.Name ?? "Tenant"),
    type: String(row.TenantType ?? row.Type ?? "Personal"),
    status: String(row.Status ?? "Active"),
    floor: String(row.FloorName ?? ""),
    floorCode: String(row.FloorID ?? ""),
    unit: String(row.UnitName ?? row.UnitNumber ?? row.UnitID ?? ""),
    unitCode: String(row.UnitID ?? ""),
    buildingId: String(row.BuildingID ?? ""),
    raw: row,
  };
}
function rentFromRow(row: Record<string, any>): RentRow {
  const due = dateForInput(row.DueDate);
  const [yearText, monthText] = due.split("-");
  const total = Number(row.ExpectedAmount);
  const paid = Number(row.PaidAmount);
  return {
    id: Number(row.ScheduleID),
    year: Number(yearText),
    month: months[Number(monthText) - 1] ?? "",
    date: due,
    type: String(row.ChargeType ?? ""),
    method: String(row.PaymentMethod ?? "â€”"),
    description: String(row.Description ?? ""),
    currency: String(row.Currency ?? ""),
    total,
    paid,
    balance: Number(row.Balance),
    posted: String(row.Status).toLowerCase() === "paid",
  };
}

function Field({ label, value, onChange, required, type = "text", disabled, options, placeholder }: {
  label: string; value?: string; onChange?: (v: string) => void; required?: boolean; type?: string;
  disabled?: boolean; options?: (string | { label: string; value: string })[]; placeholder?: string;
}) {
  return <label className="block min-w-0">
    <span className={labelClass}>{label}{required && <span className="ml-1 text-rose-500">*</span>}</span>
    {options ? <select className={inputClass} value={value ?? ""} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
      {options.map(o => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select> : <input className={`${inputClass} ${disabled ? "bg-slate-100 text-slate-400" : ""}`} type={type} value={value ?? ""} placeholder={placeholder} disabled={disabled} onChange={e => onChange?.(e.target.value)} />}
  </label>;
}
function Section({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return <section className={`${cardClass} ${className}`}>
    <div className="border-b border-slate-100 px-5 py-4"><h3 className="font-semibold text-slate-800">{title}</h3></div>
    <div className="p-5">{children}</div>
  </section>;
}
function SimpleTable({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return <div className="w-full overflow-x-auto rounded-xl border border-slate-200">
    <table className="w-full border-collapse text-sm">
      <thead><tr>{headers.map((h, i) => <th key={i} className="whitespace-nowrap border-b border-slate-200 bg-slate-100 px-4 py-3 text-left font-semibold text-slate-700">{h}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>;
}
function Button({ children, onClick, tone = "primary", type = "button", disabled = false, title }: { children: React.ReactNode; onClick?: () => void; title?: string; tone?: "primary" | "dark" | "success" | "warning" | "danger" | "light"; type?: "button" | "submit"; disabled?: boolean }) {
  const tones = {
    primary: "bg-sky-600 text-white hover:bg-sky-700",
    dark: "bg-slate-800 text-white hover:bg-slate-900",
    success: "bg-emerald-600 text-white hover:bg-emerald-700",
    warning: "bg-amber-500 text-white hover:bg-amber-600",
    danger: "bg-rose-600 text-white hover:bg-rose-700",
    light: "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
  };
  return <button type={type} onClick={onClick} disabled={disabled} title={title} aria-label={title} className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${tones[tone]}`}>{children}</button>;
}
function IconButton({ children, onClick, tone = "success", title }: { children: React.ReactNode; onClick?: () => void; tone?: "success" | "danger" | "primary"; title?: string }) {
  const tones = {
    primary: "bg-sky-600 text-white hover:bg-sky-700",
    success: "bg-emerald-500 text-white hover:bg-emerald-600",
    danger: "bg-rose-500 text-white hover:bg-rose-600",
  };
  return <button type="button" title={title} onClick={onClick} className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-sm shadow-sm transition ${tones[tone]}`}>{children}</button>;
}

export default function TenantsAndRentalsPage(_props: { query?: string; setQuery?: (v: string) => void; onNewTenant?: () => void; initialBuildingId?: number } = {}) {
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [unitRows, setUnitRows] = useState<Record<string, any>[]>([]);
  const [floorRows, setFloorRows] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [leaseLoading, setLeaseLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const loadDirectory = async () => {
    setLoading(true);
    setApiError("");
    try {
    const [bRows,tenantDirectory,fRows,uRows] = await Promise.all([listAll<Record<string, any>>("buildings"), apiRequest<{data: Record<string, any>[]}>("/workflows/tenant-directory"), listAll<Record<string, any>>("floors"), listAll<Record<string, any>>("units")]);
    const tRows = tenantDirectory.data;
    setBuildings(bRows.map((r,i)=>({id:String(r.BuildingCode ?? r.BuildingID ?? r.ItemCode ?? i+1), recordId:String(r.BuildingID ?? ""), organizationId:String(r.Organization_OrganizationID ?? ""), name:String(r.BuildingName ?? r.Name ?? r.Description ?? "Building"), type:String(r.BuildingType ?? r.Type ?? ""), category:String(r.Category ?? ""), categoryName:String(r.CategoryName ?? ""), address:String(r.Address ?? r.Address1 ?? ""), latitude:String(r.Latitude ?? ""), longitude:String(r.Longitude ?? ""), status:String(r.Status ?? "Active"), electricity:String(r.ElectricityNumber ?? ""), water:String(r.WaterNumber ?? "")})));
    const unitsById = new Map(uRows.map(unit => [String(unit.UnitID), unit]));
    const floorsById = new Map(fRows.map(floor => [String(floor.FloorID), floor]));
    setTenants(tRows.map(row => {
      const unit = unitsById.get(String(row.UnitID));
      const floor = floorsById.get(String(row.FloorID ?? unit?.Floor_FloorID));
      return tenantFromRow({...row, UnitName: unit?.UnitName, FloorName: floor?.FloorName});
    }));
    setFloorRows(fRows);
    setUnitRows(uRows);
  } catch(e) { setApiError(e instanceof Error ? e.message : "Could not load tenants and buildings."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void loadDirectory(); }, []);
  const [selectedBuilding, setSelectedBuilding] = useState<Building | null>(null);
  useEffect(() => { if (_props.initialBuildingId && buildings.length && !selectedBuilding) { const building = buildings.find(row => Number(row.recordId) === _props.initialBuildingId); if (building) setSelectedBuilding(building); } }, [_props.initialBuildingId, buildings, selectedBuilding]);
  const [selectedTenant, setSelectedTenant] = useState<Tenant | null>(null);
  const [tab, setTab] = useState<"Tenant" | "Other Details" | "Transactions" | "Close Out" | "Lease Versions" | "Agreements" | "History">("Tenant");
  const [buildingSearch, setBuildingSearch] = useState("");
  const [tenantSearch, setTenantSearch] = useState("");
  const [tenantStatusFilter, setTenantStatusFilter] = useState("");
  const [tenantTypeFilter, setTenantTypeFilter] = useState("");
  const [tenantNationalityFilter, setTenantNationalityFilter] = useState("");
  const [tenantLeaseStatusFilter, setTenantLeaseStatusFilter] = useState("");
  const [tenantOccupancyFilter, setTenantOccupancyFilter] = useState("");
  const [tenantPaymentFilter, setTenantPaymentFilter] = useState("");
  const [tenantRenewalFilter, setTenantRenewalFilter] = useState(false);
  const [tenantExpiredIdFilter, setTenantExpiredIdFilter] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [rentRows, setRentRows] = useState<RentRow[]>([]);
  const [rentSearch, setRentSearch] = useState("");
  const [transactionFrom, setTransactionFrom] = useState("");
  const [transactionTo, setTransactionTo] = useState("");
  const [tenantLease, setTenantLease] = useState<Record<string, any> | null>(null);
  const [renewalLeaseId, setRenewalLeaseId] = useState<number | null>(null);
  const [activityRows, setActivityRows] = useState<ActivityRow[]>([]);
  const [showRentModal, setShowRentModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<number[]>([]);
  const [generatedInvoice, setGeneratedInvoice] = useState<{id: number; number: string; type: 'Invoice' | 'Receipt'} | null>(null);
  const [generatedPdfUrl, setGeneratedPdfUrl] = useState('');
  const [activeRentId, setActiveRentId] = useState<number | null>(null);
  const [toast, setToast] = useState("");
  const [rentForm, setRentForm] = useState({ year: String(new Date().getUTCFullYear()), month: months[new Date().getUTCMonth()], date: new Date().toISOString().slice(0, 10), paymentFor: "Monthly Rent", currency: "QAR", amount: "", payingAmount: "0" });
  const [paymentForm, setPaymentForm] = useState({ amount: "", method: "Cheque", itemType: "", bank: "", debitCredit: "Monthly Rent", reference: "", date: new Date().toISOString().slice(0, 10) });
  const [schedule, setSchedule] = useState({ years: "", months: "", days: "", start: "", end: "", status: "Draft", noticePeriod: "", noticeUnit: "Months", noticeDate: "", monthlyRent: "", method: "Cheque", currency: "QAR", securityDeposit: "" });
  const [attachments, setAttachments] = useState<TenantDocument[]>([]);
  const [attachmentTitle, setAttachmentTitle] = useState("");
  const [attachmentType, setAttachmentType] = useState("Identification");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);

  const filteredBuildings = useMemo(() => buildings.filter(b => `${b.id} ${b.name} ${b.type} ${b.category} ${b.status}`.toLowerCase().includes(buildingSearch.toLowerCase())), [buildings, buildingSearch]);
  const filteredTenants = useMemo(() => tenants.filter(t => {
    const row = t.raw;
    const searchMatch = `${t.name} ${t.type} ${t.status} ${t.floor} ${t.unit} ${JSON.stringify(row)}`.toLowerCase().includes(tenantSearch.toLowerCase());
    const nationality = String(row.Nationality ?? row.Country ?? "");
    const leaseStatus = String(row.ContractStatus ?? row.LeaseStatus ?? "");
    const occupancy = String(row.OccupancyStatus ?? row.UnitStatus ?? (t.status.toLowerCase() === "active" ? "Occupied" : "Available"));
    const paymentStatus = String(row.PaymentStatus ?? row.RentStatus ?? "");
    const renewalDate = dateForInput(row.RenewalDate ?? row.ContractRenewalDate);
    const idExpiry = dateForInput(row.IDExpiryDate ?? row.IdExpiryDate ?? row.IdentificationExpiryDate);
    const today = new Date().toISOString().slice(0, 10);
    const renewalHorizon = new Date(); renewalHorizon.setUTCDate(renewalHorizon.getUTCDate() + 90);
    const renewalCutoff = renewalHorizon.toISOString().slice(0, 10);
    return t.buildingId === selectedBuilding?.recordId && searchMatch &&
      (!tenantStatusFilter || t.status === tenantStatusFilter) &&
      (!tenantTypeFilter || t.type === tenantTypeFilter) &&
      (!tenantNationalityFilter || nationality === tenantNationalityFilter) &&
      (!tenantLeaseStatusFilter || leaseStatus === tenantLeaseStatusFilter) &&
      (!tenantOccupancyFilter || occupancy === tenantOccupancyFilter) &&
      (!tenantPaymentFilter || paymentStatus === tenantPaymentFilter) &&
      (!tenantRenewalFilter || (!!renewalDate && renewalDate >= today && renewalDate <= renewalCutoff)) &&
      (!tenantExpiredIdFilter || (!!idExpiry && idExpiry < today));
  }), [tenants, selectedBuilding, tenantSearch, tenantStatusFilter, tenantTypeFilter, tenantNationalityFilter, tenantLeaseStatusFilter, tenantOccupancyFilter, tenantPaymentFilter, tenantRenewalFilter, tenantExpiredIdFilter]);
  const exportTenantDirectory = () => {
    const fields = ['tenant_id', 'name', 'type', 'status', 'organization', 'building', 'floor', 'unit', 'email', 'phone', 'lease_end'];
    const quote = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [fields.map(quote).join(','), ...filteredTenants.map(t => [t.id, t.name, t.type, t.status, selectedBuilding?.organizationId, selectedBuilding?.name, t.floor, t.unit, t.raw.Email || t.raw.ContactEmail || t.raw.TenantEmail, t.raw.Phone || t.raw.ContactNo || t.raw.ContactNumber, t.raw.ContractEndDate || t.raw.EndDate].map(quote).join(','))].join('\r\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv'})); link.download = 'tenants.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  const filteredRentRows = useMemo(() => rentRows.filter(row => {
    const text = `${row.year} ${row.month} ${row.date} ${row.type} ${row.method} ${row.description} ${row.currency}`.toLowerCase();
    return text.includes(rentSearch.toLowerCase()) && (!transactionFrom || row.date >= transactionFrom) && (!transactionTo || row.date <= transactionTo);
  }), [rentRows, rentSearch, transactionFrom, transactionTo]);
  const availableUnits = useMemo(() => {
    if (!selectedBuilding) return [];
    const floorIds = new Set(floorRows.filter(f => String(f.Building_BuildingID ?? f.BuildingID) === selectedBuilding.recordId).map(f => String(f.FloorID)));
    const occupiedIds = new Set(tenants.filter(t => t.id !== selectedTenant?.id && !["inactive", "vacated", "terminated", "closed"].includes(t.status.toLowerCase())).map(t => t.unitCode));
    return unitRows.filter(u => floorIds.has(String(u.Floor_FloorID)) && !occupiedIds.has(String(u.UnitID)))
      .map(u => ({label: `${String(u.UnitName ?? `Unit ${u.UnitID}`)}${u.UnitCode ? ` (${u.UnitCode})` : ""}`, value: String(u.UnitID)}));
  }, [floorRows, unitRows, selectedBuilding, selectedTenant, tenants]);

  const [showInvoiceHistory, setShowInvoiceHistory] = useState(false);
  // Close-out form state
  const [closeOutDate, setCloseOutDate] = useState("");
  const [closeOutReason, setCloseOutReason] = useState("");
  const [closeOutLines, setCloseOutLines] = useState<{id: number; type: string; description: string; amount: string}[]>([]);
  const [settlementPreview, setSettlementPreview] = useState<{deposits: number; outstanding: number; finalLines: number; estimatedNet: number} | null>(null);
  // Lease versions
  const [leaseVersions, setLeaseVersions] = useState<Record<string, any>[]>([]);
  // Waive state
  const [waivingId, setWaivingId] = useState<number | null>(null);
  const [waiveReason, setWaiveReason] = useState("");

  // Unsaved-changes guard
  const [isDirty, setIsDirty] = useState(false);
  const updateForm = (key: string, value: string) => { setForm(prev => ({ ...prev, [key]: value })); setIsDirty(true); };
  const handleBackToTenants = () => {
    if (isDirty && !window.confirm("You have unsaved changes. Discard and go back?")) return;
    setSelectedTenant(null);
    setIsDirty(false);
  };

  // Permission helper based on user stored in localStorage
  const hasPermission = (p: string) => {
    try {
      const user = JSON.parse(localStorage.getItem('cityapp_user') || 'null');
      return !!(user?.permissions?.some((v: string) => v === '*' || v === p));
    } catch { return false; }
  };

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2800); };

  const loadTenantLease = async (tenantId: number) => {
    setLeaseLoading(true);
    try {
    const response = await apiRequest<{data: Record<string, any>[]}>(
        `/workflows/leases/tenant?tenantId=${encodeURIComponent(String(tenantId))}`
      );
    const current = response.data.find(row => row.Status === "Active") ?? response.data[0] ?? null;
    setTenantLease(current);
    if (!current) {
      setRentRows([]);
      return;
    }
    setSchedule({
      years: String(current.ContractTermYears ?? ""),
      months: String(current.ContractTermMonths ?? ""),
      days: String(current.ContractTermDays ?? ""),
      start: dateForInput(current.StartDate),
      end: dateForInput(current.EndDate),
      status: String(current.Status),
      noticePeriod: String(current.NoticePeriod ?? ""),
      noticeUnit: String(current.NoticePeriodType ?? "Months"),
      noticeDate: dateForInput(current.NoticeDate),
      monthlyRent: String(current.MonthlyRent ?? ""),
      method: String(current.PaymentMethod ?? "Cheque"),
      currency: String(current.Currency ?? "QAR"),
      securityDeposit: String(current.SecurityDeposit ?? ""),
    });
    const schedules = await apiRequest<{data: Record<string, any>[]}>(
      `/workflows/leases/${current.LeaseID}/schedules`
    );
    setRentRows(schedules.data.map(rentFromRow));
    } finally { setLeaseLoading(false); }
  };
  const loadTenantHistory = async (tenantId: number) => {
    const response = await apiRequest<{data: ActivityRow[]}>(`/activity?entityType=tenant-history&entityId=${tenantId}&limit=100`);
    setActivityRows(response.data);
  };
  const loadLeaseVersions = async (tenantId: number) => {
    try {
      const response = await apiRequest<{data: Record<string, any>[]}>(`/workflows/leases/tenant?tenantId=${encodeURIComponent(String(tenantId))}`);
      setLeaseVersions(response.data);
    } catch { /* ignore */ }
  };
  const openTenant = (tenant: Tenant) => {
    setSelectedTenant(tenant); setTab("Tenant");
    setIsDirty(false);
    const row = tenant.raw;
    setForm({
      organization: "", building: selectedBuilding?.name ?? "", buildingNumber: "", zone: "", street: "", address1: "", address2: "", city: "",
      unit: tenant.unit, unitId: tenant.unitCode, floorId: tenant.floorCode,
      status: tenant.status.toLowerCase() === "inactive" ? "InActive" : tenant.status, type: tenant.type, tenantName: tenant.name, idType: String(row.IDType ?? ""), idNumber: String(row.ID ?? ""), idExpiry: dateForInput(row.ExpiryDate),
      nationality: String(row.Nationality ?? ""), contactNo: String(row.ContactNo ?? ""), contactEmail: String(row.ContactEmail ?? ""), natureOfWork: String(row.NatureOfEmployement ?? ""), company: String(row.EmployementOrganization ?? ""), companyContact: String(row.CompanyContact ?? ""), rent: row.IsRent ? "Yes" : "No", utilities: String(row.UtilitiesResponsibility ?? ""), maintenance: String(row.MaintenanceResponsibility ?? ""),
      gender: String(row.Gender ?? ""), dateOfBirth: dateForInput(row.DateOfBirth), maritalStatus: String(row.MaritalStatus ?? ""), passportNo: String(row.PassportNo ?? ""), passportExpiry: dateForInput(row.PassportExpiry), visaNo: String(row.VisaNo ?? ""), visaExpiry: dateForInput(row.VisaExpiry),
      referenceName: String(row.RefereeName ?? ""), referenceAddress: String(row.RefereeAddress ?? ""), referenceId: String(row.RefereeID ?? ""), referencePhone: String(row.RefereePhone ?? ""), referenceCompany: String(row.RefereeCompany ?? ""), referenceEmail: String(row.RefereeEmail ?? ""), referenceComments: String(row.RefereeComments ?? ""),
      previousBuilding: String(row.PreviousBuilding ?? ""), previousAddress: String(row.PreviousAddress ?? ""), previousStart: dateForInput(row.PreviousStartDate), previousEnd: dateForInput(row.PreviousEndDate), previousComments: String(row.PreviousComments ?? ""),
      brokerName: String(row.BrokerName ?? ""), brokerPaymentMethod: String(row.BrokerPayMethod ?? "Cheque"), brokerId: String(row.BrokerID ?? ""), brokerPayDate: dateForInput(row.BrokerDate), brokerCost: String(row.BrokerCost ?? ""), brokerReference: String(row.BrokerReference ?? ""),
    });
    setTenantLease(null);
    setRenewalLeaseId(null);
    setActivityRows([]);
    setLeaseVersions([]);
    setCloseOutLines([]);
    setCloseOutDate("");
    setCloseOutReason("");
    setSchedule({years:"",months:"",days:"",start:"",end:"",status:"Draft",noticePeriod:"",noticeUnit:"Months",noticeDate:"",monthlyRent:"",method:"Cheque",currency:"QAR",securityDeposit:""});
    setRentRows([]);
    setAttachments([]);
    if (tenant.id > 0) {
      void loadTenantLease(tenant.id).catch(e => notify(`Could not load tenant lease: ${e instanceof Error ? e.message : "request failed"}`));
      void loadLeaseVersions(tenant.id).catch(() => {});
      void apiRequest<{data: Record<string, any>[]}>(`/tenant-files?tenantId=${tenant.id}`)
        .then(response => setAttachments(response.data.map(row => ({
          id: Number(row.ID),
          name: String(row.Name ?? ""),
          type: ({1:"Identification",2:"Contract",3:"Receipt",4:"Other",5:"Close-out"} as Record<number,string>)[Number(row.TypeID)] ?? "Other",
          title: String(row.Title ?? row.Name ?? ""),
          updatedDate: dateForInput(row.UpdatedDate),
        }))))
        .catch(e => notify(`Could not load tenant documents: ${e instanceof Error ? e.message : "request failed"}`));
      void loadTenantHistory(tenant.id).catch(e => notify(`Could not load tenant history: ${e instanceof Error ? e.message : "request failed"}`));
    }
  };
  const startNewTenant = () => {
    const tenant: Tenant = {id: 0, name: "New Tenant", type: "Personal", status: "Active", floor: "", floorCode: "", unit: "", unitCode: "", buildingId: selectedBuilding?.recordId ?? "", raw: {}};
    openTenant(tenant);
    const firstUnit = availableUnits[0];
    if (firstUnit) {
      const unit = unitRows.find(row => String(row.UnitID) === firstUnit.value);
      setForm(prev => ({...prev, unitId: firstUnit.value, unit: firstUnit.label, floorId: String(unit?.Floor_FloorID ?? "")}));
    }
  };
  const saveTenant = async (): Promise<Tenant | null> => {
    if (!selectedBuilding?.recordId || !form.tenantName?.trim() || !form.idType?.trim() || !form.idNumber?.trim() || !form.idExpiry || !form.nationality?.trim() || !form.contactEmail?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail) || !form.unitId) {
      notify("Complete the required tenant identity, contact, and unit fields.");
      return null;
    }
    try {
      const payload = {
        OrganizationID: Number(selectedBuilding.organizationId),
        BuildingID: Number(selectedBuilding.recordId),
        FloorID: form.floorId ? Number(form.floorId) : null,
        UnitID: Number(form.unitId),
        Type: form.type || "Personal",
        TenantType: form.type || "Personal",
        Status: form.status || "Active",
        ID: form.idNumber.trim(),
        IDType: form.idType,
        Name: form.tenantName.trim(),
        IDRegistration: form.idNumber.trim(),
        ExpiryDate: databaseDate(form.idExpiry),
        Nationality: form.nationality.trim(),
        AddressLine1: form.address1 || null,
        AddressLine2: form.address2 || null,
        City: form.city || null,
        Gender: form.gender || null,
        DateOfBirth: form.dateOfBirth ? databaseDate(form.dateOfBirth) : null,
        MaritalStatus: form.maritalStatus || null,
        ContactNo: form.contactNo || null,
        ContactEmail: form.contactEmail.trim(),
        NatureOfEmployement: form.natureOfWork || null,
        EmployementOrganization: form.company || null,
        CompanyContact: form.companyContact || null,
        UtilitiesResponsibility: form.utilities || null,
        MaintenanceResponsibility: form.maintenance || null,
        PassportNo: form.passportNo || null,
        PassportExpiry: form.passportExpiry ? databaseDate(form.passportExpiry) : null,
        VisaNo: form.visaNo || null,
        VisaExpiry: form.visaExpiry ? databaseDate(form.visaExpiry) : null,
        ContractTermYears: schedule.years ? Number(schedule.years) : null,
        ContractTermMonths: schedule.months ? Number(schedule.months) : null,
        ContractTermDays: schedule.days ? Number(schedule.days) : null,
        LDStartDate: schedule.start ? databaseDate(schedule.start) : null,
        LDEndDate: schedule.end ? databaseDate(schedule.end) : null,
        LDNoticePeriod: schedule.noticePeriod || null,
        LDNoticeDate: schedule.noticeDate ? databaseDate(schedule.noticeDate) : null,
        LDLeaseAmount: schedule.monthlyRent || null,
        LDPayMethod: schedule.method || null,
        RefereeName: form.referenceName || null,
        RefereeAddress: form.referenceAddress || null,
        RefereeID: form.referenceId || null,
        RefereePhone: form.referencePhone || null,
        RefereeCompany: form.referenceCompany || null,
        RefereeEmail: form.referenceEmail || null,
        RefereeComments: form.referenceComments || null,
        PreviousBuilding: form.previousBuilding || null,
        PreviousAddress: form.previousAddress || null,
        PreviousStartDate: form.previousStart ? databaseDate(form.previousStart) : null,
        PreviousEndDate: form.previousEnd ? databaseDate(form.previousEnd) : null,
        PreviousComments: form.previousComments || null,
        BrokerName: form.brokerName || null,
        BrokerID: form.brokerId || null,
        BrokerCost: form.brokerCost || null,
        BrokerPayMethod: form.brokerPaymentMethod || null,
        BrokerDate: form.brokerPayDate ? databaseDate(form.brokerPayDate) : null,
        BrokerReference: form.brokerReference || null,
        IsRent: form.rent === "Yes" ? 1 : 0,
      };
      const saved = selectedTenant?.id
        ? await updateResource<Record<string, any>>("tenants", selectedTenant.id, payload, { notify: false })
        : await createResource<Record<string, any>>("tenants", payload, { notify: false });
      const unit = unitRows.find(row => String(row.UnitID) === String(saved.UnitID));
      const floor = floorRows.find(row => String(row.FloorID) === String(saved.FloorID ?? unit?.Floor_FloorID));
      const tenant = {...tenantFromRow(saved), unit: String(unit?.UnitName ?? saved.UnitID), floor: String(floor?.FloorName ?? ""), floorCode: String(saved.FloorID ?? unit?.Floor_FloorID ?? "")};
      setTenants(prev => prev.some(t => t.id === tenant.id) ? prev.map(t => t.id === tenant.id ? tenant : t) : [...prev, tenant]);
      setSelectedTenant(tenant);
      notify("Tenant saved to backend.");
      return tenant;
    } catch(e) { notify(`Tenant API error: ${e instanceof Error ? e.message : "request failed"}`); return null; }
  };
  const saveTenantLease = async (tenant: Tenant): Promise<Record<string, any> | null> => {
    if (leaseLoading) throw new Error("Wait for the current lease to finish loading.");
    if (!schedule.start || !schedule.end || !schedule.monthlyRent) return null;
    if (Number(schedule.monthlyRent) <= 0) throw new Error("Monthly rent must be greater than zero.");
    const body = {
      TenantID: tenant.id,
      Status: schedule.status,
      StartDate: dateForInput(schedule.start),
      EndDate: dateForInput(schedule.end),
      NoticePeriod: schedule.noticePeriod ? Number(schedule.noticePeriod) : null,
      NoticePeriodType: schedule.noticeUnit,
      NoticeDate: schedule.noticeDate ? dateForInput(schedule.noticeDate) : null,
      MonthlyRent: Number(schedule.monthlyRent),
      Currency: schedule.currency,
      SecurityDeposit: Number(schedule.securityDeposit || 0),
      PaymentMethod: schedule.method,
    };
    const sameAsCurrent = tenantLease
      && tenantLease.Status === body.Status
      && dateForInput(tenantLease.StartDate) === body.StartDate
      && dateForInput(tenantLease.EndDate) === body.EndDate
      && Number(tenantLease.NoticePeriod ?? 0) === Number(body.NoticePeriod ?? 0)
      && String(tenantLease.NoticePeriodType ?? "") === String(body.NoticePeriodType ?? "")
      && dateForInput(tenantLease.NoticeDate) === String(body.NoticeDate ?? "")
      && Number(tenantLease.MonthlyRent) === body.MonthlyRent
      && String(tenantLease.Currency) === body.Currency
      && Number(tenantLease.SecurityDeposit) === body.SecurityDeposit
      && String(tenantLease.PaymentMethod ?? "") === body.PaymentMethod;
    if (sameAsCurrent) return tenantLease;
    const result = await apiRequest<{data: Record<string, any>}>(
      renewalLeaseId
        ? `/workflows/leases/${renewalLeaseId}/renew`
        : tenantLease
          ? `/workflows/leases/${tenantLease.LeaseID}`
          : "/workflows/leases/tenant",
      {method: tenantLease && !renewalLeaseId ? "PUT" : "POST", body: JSON.stringify(body)}
    );
    setTenantLease(result.data);
    setRenewalLeaseId(null);
    return result.data;
  };
  const saveAll = async () => {
    const tenant = await saveTenant();
    if (!tenant) return;
    try {
      const lease = await saveTenantLease(tenant);
      if (lease) notify("Tenant and lease saved.");
    } catch (e) { notify(`Tenant saved, but lease was not saved: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const addRental = async () => {
    if (!tenantLease) { notify("Save the tenant lease before adding a charge."); return; }
    try {
      const dueDate = dateForInput(rentForm.date);
      if (!dueDate) throw new Error("Enter a valid due date.");
      const amount = Number(rentForm.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Charge amount must be greater than zero.");
      const editing = activeRentId !== null;
      await apiRequest<{data: Record<string, any>}>(
        editing ? `/workflows/schedules/${activeRentId}` : `/workflows/leases/${tenantLease.LeaseID}/schedules`,
        {method: editing ? "PUT" : "POST", body: JSON.stringify({
          ChargeType: rentForm.paymentFor,
          Description: rentForm.paymentFor,
          DueDate: dueDate,
          ExpectedAmount: amount,
          Currency: rentForm.currency,
          InitialPayment: editing ? 0 : Number(rentForm.payingAmount || 0),
          PaymentDate: dueDate,
          PaymentMethod: schedule.method,
        })}
      );
      const rows = await apiRequest<{data: Record<string, any>[]}>(`/workflows/leases/${tenantLease.LeaseID}/schedules`);
      setRentRows(rows.data.map(rentFromRow));
      setShowRentModal(false);
      setActiveRentId(null);
      notify("Rental charge saved.");
    } catch (e) { notify(`Could not save rental charge: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const postPayment = async () => {
    if (!activeRentId) return;
    try {
      const amount = Number(paymentForm.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a payment amount greater than zero.");
      await apiRequest(`/workflows/schedules/${activeRentId}/payments`, {
        method: "POST",
        body: JSON.stringify({Amount: amount, PaymentDate: dateForInput(paymentForm.date), PaymentMethod: paymentForm.method, BankAccount: paymentForm.bank || null, DebitCreditItem: paymentForm.debitCredit || null, Reference: paymentForm.reference || null}),
      });
      if (tenantLease) {
        const rows = await apiRequest<{data: Record<string, any>[]}>(`/workflows/leases/${tenantLease.LeaseID}/schedules`);
        setRentRows(rows.data.map(rentFromRow));
      }
      setShowPaymentModal(false);
      notify("Payment recorded.");
    } catch (e) { notify(`Could not record payment: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const generateRentSchedule = async () => {
    const tenant = await saveTenant();
    if (!tenant) return;
    try {
      const lease = await saveTenantLease(tenant);
      if (!lease) throw new Error("Enter the lease dates and monthly rent, then save the lease.");
      const preview = await apiRequest<{data: {count: number; total: number; currency: string}}>(
        `/workflows/leases/${lease.LeaseID}/schedules/generate`,
        {method: "POST", body: JSON.stringify({preview: true})}
      );
      if (!window.confirm(`Generate ${preview.data.count} monthly rent rows totalling ${preview.data.currency} ${preview.data.total.toFixed(2)}?`)) return;
      await apiRequest(`/workflows/leases/${lease.LeaseID}/schedules/generate`, {method: "POST", body: JSON.stringify({})});
      const rows = await apiRequest<{data: Record<string, any>[]}>(`/workflows/leases/${lease.LeaseID}/schedules`);
      setRentRows(rows.data.map(rentFromRow));
      notify(`${preview.data.count} monthly rent rows generated.`);
    } catch (e) { notify(`Could not generate rent schedule: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const renewLease = () => {
    if (!tenantLease) { notify("Save a current lease before creating a renewal."); return; }
    const nextStart = new Date(`${dateForInput(tenantLease.EndDate)}T00:00:00Z`);
    nextStart.setUTCDate(nextStart.getUTCDate() + 1);
    const nextEnd = new Date(nextStart);
    nextEnd.setUTCFullYear(nextEnd.getUTCFullYear() + 1);
    setRenewalLeaseId(Number(tenantLease.LeaseID));
    setTenantLease(null);
    setSchedule(prev => ({...prev, start: nextStart.toISOString().slice(0, 10), end: nextEnd.toISOString().slice(0, 10), status: "Draft"}));
    notify("Renewal draft prepared. Save the tenant to create the next lease version.");
  };
  const closeOutTenant = async () => {
    if (!tenantLease) { notify("There is no saved lease to close."); return; }
    if (!closeOutDate) { notify("Enter a closure date."); return; }
    if (!closeOutReason.trim()) { notify("Enter a closure reason."); return; }
    if (closeOutLines.some(line => !line.type || !line.description.trim() || !Number.isFinite(Number(line.amount)) || Number(line.amount) <= 0)) {
      notify("Complete each final line with a type, description, and positive amount, or remove the blank line."); return;
    }
    try {
      await apiRequest(`/workflows/leases/${tenantLease.LeaseID}/close-out`, {
        method: "POST",
        body: JSON.stringify({
          ClosureDate: closeOutDate,
          ClosureReason: closeOutReason.trim(),
          FinalLines: closeOutLines
            .filter(l => Number(l.amount) > 0 && l.type)
            .map(l => ({ ChargeType: l.type, Description: l.description, Amount: Number(l.amount) })),
        }),
      });
      setTenantLease({...tenantLease, Status: "Closing"});
      if (tenantLease) await loadTenantLease(selectedTenant!.id).catch(() => {});
      notify("Close-out started. Settle all outstanding rows before completing.");
    } catch (e) { notify(`Could not start close-out: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const addCloseOutLine = () => { setSettlementPreview(null); setCloseOutLines(l => [...l, {id: Date.now(), type: "", description: "", amount: ""}]); };
  const calculateSettlement = () => {
    const deposits = rentRows.filter(row => /deposit/i.test(row.type)).reduce((sum, row) => sum + row.paid, 0);
    const outstanding = rentRows.reduce((sum, row) => sum + Math.max(0, row.balance), 0);
    const finalLines = closeOutLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
    setSettlementPreview({deposits, outstanding, finalLines, estimatedNet: deposits - outstanding - finalLines});
  };
  const updateCloseOutLine = (id: number, patch: Partial<{type:string;description:string;amount:string}>) =>
    { setSettlementPreview(null); setCloseOutLines(l => l.map(x => x.id === id ? {...x, ...patch} : x)); };
  const removeCloseOutLine = (id: number) => { setSettlementPreview(null); setCloseOutLines(l => l.filter(x => x.id !== id)); };
  const waiveLine = async (scheduleId: number, reason: string) => {
    try {
      await apiRequest(`/workflows/schedules/${scheduleId}/waive`, {
        method: "POST",
        body: JSON.stringify({ Reason: reason }),
      });
      if (tenantLease) {
        const rows = await apiRequest<{data: Record<string, any>[]}>(`/workflows/leases/${tenantLease.LeaseID}/schedules`);
        setRentRows(rows.data.map(rentFromRow));
      }
      notify("Line waived.");
    } catch (e) { notify(`Could not waive: ${e instanceof Error ? e.message : "request failed"}`); }
    setWaivingId(null);
    setWaiveReason("");
  };
  const generateTenantDocument = async (documentType: "Invoice" | "Receipt") => {
    if (!tenantLease || !rentRows.length) { notify("Save a lease and add schedule rows before generating a document."); return; }
    if (!selectedScheduleIds.length) { notify("Select one or more schedule rows first."); return; }
    try {
      const result = await apiRequest<{data: Record<string, any>}>("/workflows/invoices", {
        method: "POST",
        body: JSON.stringify({
          EntityType: "tenant",
          EntityID: selectedTenant?.id,
          OrganizationID: tenantLease.OrganizationID,
          DocumentType: documentType,
          ScheduleIDs: selectedScheduleIds,
          RecipientName: form.tenantName,
          RecipientEmail: form.contactEmail,
        }),
      });
      setGeneratedInvoice({id: Number(result.data.InvoiceID), number: String(result.data.DocumentNumber), type: documentType});
      setShowReceiptModal(true);
      setSelectedScheduleIds([]);
      notify(`${documentType} ${String(result.data.DocumentNumber)} generated and saved.`);
    } catch (e) { notify(`Could not generate ${documentType.toLowerCase()}: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const loadGeneratedInvoicePdf = async () => {
    if (!generatedInvoice) return;
    try {
      const blob = await apiBlob(`/workflows/invoices/${generatedInvoice.id}/pdf`);
      if (generatedPdfUrl) URL.revokeObjectURL(generatedPdfUrl);
      setGeneratedPdfUrl(URL.createObjectURL(blob));
    } catch (e) { notify(`Could not load PDF: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const completeCloseOut = async () => {
    if (!tenantLease) return;
    try {
      await apiRequest(`/workflows/leases/${tenantLease.LeaseID}/complete-close-out`, {method: "POST", body: JSON.stringify({})});
      setTenantLease({...tenantLease, Status: "Closed"});
      setForm(prev => ({...prev, status: "InActive"}));
      setTenants(prev => prev.map(item => item.id === selectedTenant?.id ? {...item, status: "Inactive", raw: {...item.raw, Status: "Inactive"}} : item));
      notify("Tenant lease closed.");
    } catch (e) { notify(`Could not complete close-out: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const deleteRental = async (scheduleId: number) => {
    if (!window.confirm("Delete this unpaid schedule line? Its history will be retained.")) return;
    try {
      await apiRequest(`/workflows/schedules/${scheduleId}`, {method: "DELETE"});
      if (tenantLease) {
        const rows = await apiRequest<{data: Record<string, any>[]}>(`/workflows/leases/${tenantLease.LeaseID}/schedules`);
        setRentRows(rows.data.map(rentFromRow));
      }
      notify("Unpaid schedule line deleted.");
    } catch (e) { notify(`Could not delete schedule line: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const uploadAttachment = async () => {
    if (!attachmentFile) { notify("Choose a file first."); return; }
    const tenant = selectedTenant?.id ? selectedTenant : await saveTenant();
    if (!tenant) return;
    try {
      const body = new FormData();
      body.append("tenantId", String(tenant.id));
      body.append("type", attachmentType);
      body.append("title", attachmentTitle || attachmentFile.name);
      body.append("file", attachmentFile);
      const result = await apiUpload<{data: Record<string, any>}>("/tenant-files", body);
      const row = result.data;
      setAttachments(prev => [{
        id: Number(row.ID),
        name: String(row.Name ?? attachmentFile.name),
        type: attachmentType,
        title: String(row.Title ?? attachmentTitle ?? attachmentFile.name),
        updatedDate: dateForInput(row.UpdatedDate),
      }, ...prev]);
      setAttachmentFile(null);
      setAttachmentTitle("");
      notify("Tenant document uploaded.");
    } catch (e) { notify(`Tenant document upload failed: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const removeAttachment = async (documentId: number) => {
    if (!window.confirm("Remove this tenant document? The deletion will be recorded in history.")) return;
    try {
      await apiRequest(`/tenant-files/${documentId}`, {method: "DELETE"});
      setAttachments(prev => prev.filter(document => document.id !== documentId));
      notify("Tenant document removed.");
    } catch (e) { notify(`Could not remove tenant document: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const replaceAttachment = async (document: TenantDocument) => {
    const input=window.document.createElement("input");
    input.type="file";
    input.onchange=async()=>{const file=input.files?.[0];if(!file)return;try{const body=new FormData();body.append("file",file);const result=await apiUpload<{data:Record<string,any>}>(`/tenant-files/${document.id}/replace`,body);const row=result.data;setAttachments(prev=>prev.map(item=>item.id===document.id?{...item,name:String(row.Name||file.name),title:String(row.Title||item.title),updatedDate:dateForInput(row.UpdatedDate)}:item));notify("Tenant document replacement saved as a new version.")}catch(e){notify(`Could not replace tenant document: ${e instanceof Error?e.message:"request failed"}`)}};input.click();
  };
  const editAttachmentMetadata=async(document:TenantDocument)=>{
    const title=window.prompt("Document title",document.title||document.name)?.trim();
    if(title===undefined)return;
    const description=window.prompt("Document description","")?.trim()||null;
    const effectiveDate=window.prompt("Effective date (YYYY-MM-DD)","");
    const expiryDate=window.prompt("Expiry date (YYYY-MM-DD)","");
    if((effectiveDate&&!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate))||(expiryDate&&!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate))){notify("Document dates must use YYYY-MM-DD.");return}
    try{await apiRequest(`/tenant-files/${document.id}`,{method:"PUT",body:JSON.stringify({Title:title||document.name,Description:description,EffectiveDate:effectiveDate||null,ExpiryDate:expiryDate||null,VisibilityLevel:"Organization"})});setAttachments(prev=>prev.map(item=>item.id===document.id?{...item,title:title||document.name}:item));notify("Tenant document metadata updated.");}catch(e){notify(`Could not update tenant document: ${e instanceof Error?e.message:"request failed"}`)}
  };
  const downloadAttachment = async (document: TenantDocument) => {
    try {
      const blob = await apiBlob(`/tenant-files/${document.id}/download`);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = document.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { notify(`Could not download tenant document: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const previewAttachment = async (document: TenantDocument) => {
    try { const blob = await apiBlob(`/tenant-files/${document.id}/download`); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); window.setTimeout(() => URL.revokeObjectURL(url), 60000); }
    catch (e) { notify(`Could not preview tenant document: ${e instanceof Error ? e.message : "request failed"}`); }
  };
  const showForm = (key: string, label: string, required = false, options?: (string | {label: string; value: string})[], disabled = false) => <Field label={label} value={form[key] ?? ""} onChange={v => updateForm(key, v)} required={required} options={options} disabled={disabled} />;
  const showSchedule = (key: keyof typeof schedule, label: string, options?: string[], type = "text") => <Field label={label} type={type} value={schedule[key]} onChange={v => setSchedule(p => ({ ...p, [key]: v }))} options={options} />;

  return <div className="min-h-screen bg-slate-100 text-slate-800">
    {apiError && <div role="alert" className="m-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">Backend: {apiError}</div>}
    <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-slate-200 bg-white px-5 shadow-sm">
      <div className="flex items-center gap-4"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600 text-lg font-black text-white">CA</div><div><div className="text-sm font-bold tracking-wide text-slate-800">CITYAPP</div><div className="text-[11px] text-slate-400">Property Management</div></div></div>
      <div className="hidden text-sm text-slate-500 md:block">Tenant Management <span className="mx-2 text-slate-300">/</span> <span className="font-semibold text-slate-700">Tenants and Rentals</span></div>
      <button onClick={() => { setSelectedBuilding(null); setSelectedTenant(null); }} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200">MN <span className="hidden sm:inline"> Admin</span></button>
    </header>

    <div className="mx-auto max-w-[1600px] px-4 py-6 lg:px-8">
      {!selectedBuilding ? <>
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><div className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-sky-600">Tenant Management</div><h1 className="text-2xl font-bold tracking-tight text-slate-900">Tenants and Rentals</h1><p className="mt-1 text-sm text-slate-500">Choose a building to view its tenants, rental agreements, and transactions.</p></div>
          <div className="flex gap-3"><div className="rounded-xl border border-slate-200 bg-white px-4 py-3"><div className="text-xs text-slate-500">Buildings</div><div className="text-xl font-bold">{buildings.length}</div></div><div className="rounded-xl border border-slate-200 bg-white px-4 py-3"><div className="text-xs text-slate-500">Tenants</div><div className="text-xl font-bold">{tenants.length}</div></div></div>
        </div>
        <div className={cardClass}>
          <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold text-slate-800">Buildings</h2><p className="mt-1 text-xs text-slate-500">Select a building code to open its tenant list.</p></div><div className="flex gap-2"><input className={`${inputClass} sm:max-w-xs`} placeholder="Search buildings..." value={buildingSearch} onChange={e => setBuildingSearch(e.target.value)}/><Button tone="light" onClick={() => void loadDirectory()}>Refresh</Button></div></div>
          {loading ? <p className="p-5 text-sm text-slate-500">Loading buildings and tenantsâ€¦</p> : <DataTable data={filteredBuildings} columns={[{key:'id',label:'Building',render:(val,row)=>(<button className="font-semibold text-sky-700 underline-offset-4 hover:underline" onClick={()=>{setSelectedBuilding(row);setTenantSearch("")}}>{val}</button>)},{key:'name',label:'Building Name'},{key:'type',label:'Building Type'},{key:'category',label:'Category'},{key:'categoryName',label:'Category Name',render:(val)=>val||'â€”'},{key:'address',label:'Address',render:(val)=>val||'â€”'},{key:'latitude',label:'Latitude',render:(val)=>val||'â€”'},{key:'longitude',label:'Longitude',render:(val)=>val||'â€”'},{key:'status',label:'Status',render:(val)=>(<span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{val}</span>)},{key:'electricity',label:'Electricity Number',render:(val)=>val||'â€”'},{key:'water',label:'Water Number',render:(val)=>val||'â€”'}]} pageSize={25} emptyMessage="No buildings found" onRowClick={(row)=>{setSelectedBuilding(row);setTenantSearch("")}}/>}
        </div>
      </> : !selectedTenant ? <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4"><div><button onClick={() => setSelectedBuilding(null)} className="mb-3 text-sm font-semibold text-sky-700 hover:underline">â† All buildings</button><h1 className="text-2xl font-bold text-slate-900">Tenants</h1><p className="mt-1 text-sm text-slate-500">{selectedBuilding.name} <span className="mx-2">â€¢</span>{selectedBuilding.id}</p></div><div className="flex gap-2"><Button onClick={()=>_props.onNewTenant ? _props.onNewTenant() : startNewTenant()}>ï¼‹ Create New</Button></div></div>
        <div className={cardClass}><div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">Tenant directory</h2><p className="mt-1 text-xs text-slate-500">Click a tenant name to open the tenant setup tabs.</p></div><div className="flex flex-wrap items-center gap-2"><input className={`${inputClass} sm:max-w-xs`} placeholder="Search tenants..." value={tenantSearch} onChange={e => setTenantSearch(e.target.value)}/><select aria-label="Filter tenant status" className={inputClass} value={tenantStatusFilter} onChange={e=>setTenantStatusFilter(e.target.value)}><option value="">All statuses</option>{[...new Set(tenants.filter(t=>t.buildingId===selectedBuilding?.recordId).map(t=>t.status))].map(value=><option key={value}>{value}</option>)}</select><select aria-label="Filter tenant type" className={inputClass} value={tenantTypeFilter} onChange={e=>setTenantTypeFilter(e.target.value)}><option value="">All types</option>{[...new Set(tenants.filter(t=>t.buildingId===selectedBuilding?.recordId).map(t=>t.type))].map(value=><option key={value}>{value}</option>)}</select><Button tone="light" onClick={exportTenantDirectory} disabled={!filteredTenants.length}><Download size={14}/> Export</Button><Button tone="light" onClick={() => void loadDirectory()}>Refresh</Button></div></div>
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4">
            <select aria-label="Filter nationality" className={inputClass} value={tenantNationalityFilter} onChange={e=>setTenantNationalityFilter(e.target.value)}><option value="">All nationalities</option>{[...new Set(tenants.filter(t=>t.buildingId===selectedBuilding?.recordId).map(t=>String(t.raw.Nationality??t.raw.Country??"")).filter(Boolean))].map(value=><option key={value}>{value}</option>)}</select>
            <select aria-label="Filter lease status" className={inputClass} value={tenantLeaseStatusFilter} onChange={e=>setTenantLeaseStatusFilter(e.target.value)}><option value="">All lease statuses</option>{[...new Set(tenants.filter(t=>t.buildingId===selectedBuilding?.recordId).map(t=>String(t.raw.ContractStatus??t.raw.LeaseStatus??"")).filter(Boolean))].map(value=><option key={value}>{value}</option>)}</select>
            <select aria-label="Filter occupancy" className={inputClass} value={tenantOccupancyFilter} onChange={e=>setTenantOccupancyFilter(e.target.value)}><option value="">All occupancy</option>{[...new Set(tenants.filter(t=>t.buildingId===selectedBuilding?.recordId).map(t=>String(t.raw.OccupancyStatus??t.raw.UnitStatus??(t.status.toLowerCase()==="active"?"Occupied":"Available"))))].map(value=><option key={value}>{value}</option>)}</select>
            <select aria-label="Filter payment status" className={inputClass} value={tenantPaymentFilter} onChange={e=>setTenantPaymentFilter(e.target.value)}><option value="">All payment statuses</option>{[...new Set(tenants.filter(t=>t.buildingId===selectedBuilding?.recordId).map(t=>String(t.raw.PaymentStatus??t.raw.RentStatus??"")).filter(Boolean))].map(value=><option key={value}>{value}</option>)}</select>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><input type="checkbox" checked={tenantRenewalFilter} onChange={e=>setTenantRenewalFilter(e.target.checked)}/> Renewal due in 90 days</label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><input type="checkbox" checked={tenantExpiredIdFilter} onChange={e=>setTenantExpiredIdFilter(e.target.checked)}/> Expired ID</label>
          </div>
          {loading ? <p className="p-5 text-sm text-slate-500">Loading tenantsâ€¦</p> : <DataTable data={filteredTenants.map(t=>({...t,tenantId:String(t.id),phone:String(t.raw.Phone||t.raw.ContactNo||t.raw.ContactNumber||""),email:String(t.raw.Email||t.raw.ContactEmail||t.raw.TenantEmail||""),leaseEnd:String(t.raw.ContractEndDate||t.raw.EndDate||"").slice(0,10)}))} columns={[{key:"tenantId",label:"Tenant ID"},{key:"name",label:"Tenant Name",render:(val,row)=>(<button className="font-semibold text-sky-700 hover:underline" onClick={()=>openTenant(row)}>{val}</button>)},{key:"type",label:"Tenant Type"},{key:"status",label:"Tenant Status",render:(val)=>(<span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${val === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{val}</span>)},{key:"floor",label:"Floor"},{key:"unit",label:"Unit"},{key:"phone",label:"Phone"},{key:"email",label:"Email"},{key:"leaseEnd",label:"Lease end date"}]} pageSize={25} emptyMessage="No tenants found" onRowClick={(row)=>openTenant(row)}/> }
        </div>
      </> : <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><button onClick={handleBackToTenants} className="mb-2 text-sm font-semibold text-sky-700 hover:underline">â† Back to tenants</button><h1 className="text-2xl font-bold text-slate-900">{selectedTenant.name}</h1><p className="mt-1 text-sm text-slate-500">{selectedBuilding.name} / {selectedTenant.floor} / Unit {selectedTenant.unit}</p></div><div className="flex gap-2"><Button tone="light" onClick={handleBackToTenants}>Close</Button><Button onClick={saveAll}>Save changes</Button></div></div>
        <div className="mb-5 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
          {(["Tenant", "Other Details", "Transactions", "Close Out", "Lease Versions", "Agreements", "History"] as const).map(t => <button key={t} onClick={() => { setTab(t as any); if (t === "History" && selectedTenant.id > 0) void loadTenantHistory(selectedTenant.id).catch(() => {}); if (t === "Lease Versions" && selectedTenant.id > 0) void loadLeaseVersions(selectedTenant.id).catch(() => {}); }} className={`rounded-lg px-5 py-3 text-sm font-semibold transition ${tab === t ? "bg-slate-900 text-white shadow" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"}`}>{t}</button>)}
        </div>

        {tab === "Tenant" && <div className="form-shell space-y-5">
          <Section title="Building">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Field label="Organization ID" value={selectedBuilding.organizationId} disabled/>
              <Field label="Building" value={selectedBuilding.name} disabled/>
              {showForm("buildingNumber", "Building Number", false, undefined, true)}
              {showForm("zone", "Zone", false, undefined, true)}
              {showForm("street", "Street", false, undefined, true)}
              {showForm("address1", "Address 1")}
              {showForm("address2", "Address 2")}
              {showForm("city", "City")}
              <Field label="Floor ID" value={form.floorId ?? ""} disabled/>
              <Field label="Unit" value={form.unitId ?? ""} required options={availableUnits} onChange={value => {
                const unit = unitRows.find(row => String(row.UnitID) === value);
                setForm(prev => ({...prev, unitId: value, unit: String(unit?.UnitName ?? value), floorId: String(unit?.Floor_FloorID ?? "")}));
              }}/>
            </div>
          </Section>
          <Section title="Tenant Details">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {showForm("status", "Status", true, ["Active", "InActive"])}
              {showForm("type", "Type", true, ["Personal", "Company"])}
              {showForm("tenantName", "Tenant Name", true)}
              {showForm("idType", "ID Type", true, ["Identification (ID)", "Passport", "Residence Permit"])}
              {showForm("idNumber", "ID / Reg Number", true)}
              <Field label="ID Expiry Date" type="date" value={form.idExpiry ?? ""} onChange={v => updateForm("idExpiry", v)} required/>
              {showForm("gender", "Gender", false, ["Male", "Female", "Other"])}
              <Field label="Date of Birth" type="date" value={form.dateOfBirth ?? ""} onChange={v => updateForm("dateOfBirth", v)}/>
              {showForm("maritalStatus", "Marital Status", false, ["Single", "Married", "Divorced", "Widowed"])}
              {showForm("nationality", "Nationality", true)}
              {showForm("contactNo", "Contact No")}
              <Field label="Contact Email" type="email" value={form.contactEmail ?? ""} onChange={v => updateForm("contactEmail", v)} required/>
              {showForm("natureOfWork", "Nature of Work", true, ["Employed", "Self Employed", "Business", "Other"])}
              {showForm("company", "Company")}
              {showForm("companyContact", "Company Contact")}
              {showForm("passportNo", "Passport Number")}
              <Field label="Passport Expiry" type="date" value={form.passportExpiry ?? ""} onChange={v => updateForm("passportExpiry", v)}/>
              {showForm("visaNo", "Visa Number")}
              <Field label="Visa Expiry" type="date" value={form.visaExpiry ?? ""} onChange={v => updateForm("visaExpiry", v)}/>
              {showForm("rent", "Tenant Type â€” Rent", false, ["Yes", "No"])}
              {showForm("utilities", "E & W", false, ["Personal", "Company", "Included"])}
              {showForm("maintenance", "Maintenance", false, ["Active", "InActive"])}
            </div>
          </Section>
          <Section title="Rent Details">
            <div className="mb-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {showSchedule("years", "Contract Term â€” Years")}
              {showSchedule("months", "Contract Term â€” Months")}
              {showSchedule("days", "Contract Term â€” Days")}
              {showSchedule("start", "Start Date", undefined, "date")}
              {showSchedule("end", "End Date", undefined, "date")}
              {showSchedule("monthlyRent", "Monthly Rent")}
              {showSchedule("currency", "Currency", ["QAR", "INR", "USD", "AED"])}
              {showSchedule("securityDeposit", "Security Deposit")}
              {showSchedule("method", "Payment Method", ["Bank Transfer", "Cash", "Online", "Credit Card", "Debit Card", "Cheque"])}
              {showSchedule("status", "Lease Status", ["Draft", "Active", "Inactive", "Expired", "Closed"])}
              {showSchedule("noticePeriod", "Notice Period")}
              {showSchedule("noticeUnit", "Notice Period Unit", ["Days", "Months", "Years"])}
              {showSchedule("noticeDate", "Notice Date", undefined, "date")}
            </div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h4 className="font-semibold text-slate-700">Rental payment schedule</h4><Button tone="light" onClick={() => tenantLease ? void loadTenantLease(selectedTenant.id) : notify("Save a lease before refreshing its schedule.")}>â†» Refresh</Button></div>
            <SimpleTable headers={["Type", "Description", "Amount", "Pay Date", "Paid", "Balance", "Status"]}>
              {rentRows.map(r => <tr key={r.id}><td className="px-3 py-2">{r.type}</td><td className="px-3 py-2">{r.description}</td><td className="px-3 py-2">{r.currency} {r.total.toLocaleString()}</td><td className="px-3 py-2">{r.date}</td><td className="px-3 py-2">{r.paid.toLocaleString()}</td><td className="px-3 py-2">{r.balance.toLocaleString()}</td><td className="px-3 py-2">{r.posted ? "Paid" : r.paid > 0 ? "Partially Paid" : "Pending"}</td></tr>)}
              {rentRows.length === 0 && <tr><td className="px-3 py-3 text-slate-500" colSpan={7}>No persisted schedule rows.</td></tr>}
            </SimpleTable>
            <div className="mt-6 grid gap-5 lg:grid-cols-2">
              <div className="rounded-xl border border-dashed border-slate-300 p-4">
                <h4 className="mb-4 font-semibold text-slate-700">Supporting Documents</h4>
                <div className="grid gap-3 sm:grid-cols-2"><Field label="Type" value={attachmentType} onChange={setAttachmentType} options={["Identification", "Contract", "Receipt", "Close-out", "Other"]}/><Field label="Title" value={attachmentTitle} onChange={setAttachmentTitle}/></div>
                <label className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center hover:border-sky-400"><span className="text-2xl text-slate-400">â‡§</span><span className="mt-2 text-sm font-medium text-slate-600">{attachmentFile ? attachmentFile.name : "Drag and drop a file or click to browse"}</span><input type="file" className="hidden" onChange={e => setAttachmentFile(e.target.files?.[0] ?? null)} /></label>
                <Button onClick={uploadAttachment} >Upload</Button>
                {attachments.length > 0 && <div className="mt-3 space-y-2">{attachments.map(document => <div key={document.id} className="flex items-center justify-between rounded-lg bg-slate-50 p-2 text-xs"><span>{document.title} <span className="text-slate-400">({document.type})</span></span><div className="flex gap-3"><button className="text-sky-700" onClick={() => void downloadAttachment(document)}>Download</button><button className="text-rose-600" title="Delete" aria-label="Delete" onClick={() => void removeAttachment(document.id)}><Trash2 size={14}/></button></div></div>)}</div>}
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <h4 className="mb-4 font-semibold text-slate-700">Rent actions</h4><p className="mb-4 text-sm leading-6 text-slate-500">Save the lease, preview its monthly schedule, then generate persisted rent rows. Agreement generation is available in the Agreements tab.</p>
                <div className="flex flex-wrap gap-2"><Button tone="success" onClick={() => void generateRentSchedule()}>Generate Rents</Button><Button tone="warning" onClick={() => setTab("Agreements")}>Generate Contract</Button></div>
              </div>
            </div>
          </Section>
          <Section title="Reference">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{showForm("referenceName", "Name")}{showForm("referenceAddress", "Address")}{showForm("referenceId", "ID")}{showForm("referencePhone", "Phone")}{showForm("referenceCompany", "Company")}{showForm("referenceEmail", "Email")}<div className="md:col-span-2 xl:col-span-3">{showForm("referenceComments", "Comments")}</div></div>
          </Section>
          <Section title="Previous Tenancy Detail">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{showForm("previousBuilding", "Building")}{showForm("previousAddress", "Address")}<Field label="Start Date" type="date" value={form.previousStart ?? ""} onChange={v => updateForm("previousStart", v)}/><Field label="End Date" type="date" value={form.previousEnd ?? ""} onChange={v => updateForm("previousEnd", v)}/>{showForm("previousComments", "Comments")}</div>
          </Section>
          <Section title="Broker Details">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{showForm("brokerName", "Name")}{showForm("brokerPaymentMethod", "Payment Method", false, ["Cheque", "Cash", "Bank Transfer"])}{showForm("brokerId", "ID")}{showForm("brokerPayDate", "Pay Date")}{showForm("brokerCost", "Cost")}{showForm("brokerReference", "Reference")}</div>
          </Section>
          <div className="flex flex-wrap justify-end gap-2"><Button tone="light" onClick={handleBackToTenants}>Return</Button><Button tone="light" onClick={() => setShowInvoiceHistory(true)}>Invoice History</Button>{tenantLease?.Status === "Closing" ? <Button tone="dark" onClick={() => void completeCloseOut()}>Complete Close Out</Button> : <Button tone="warning" onClick={() => setTab("Close Out")}>Close Out</Button>}<Button tone="warning" onClick={renewLease}>Renew</Button><Button onClick={saveAll}>Save</Button></div>
        </div>}

        {tab === "Other Details" && <div className="form-shell space-y-5">
          <Section title="Reference"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{showForm("referenceName", "Name")}{showForm("referenceAddress", "Address")}{showForm("referenceId", "ID")}{showForm("referencePhone", "Phone")}{showForm("referenceCompany", "Company")}{showForm("referenceEmail", "Email")}<div className="md:col-span-2 xl:col-span-3">{showForm("referenceComments", "Comments")}</div></div></Section>
          <Section title="Previous Tenancy Detail"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{showForm("previousBuilding", "Building")}{showForm("previousAddress", "Address")}<Field label="Start Date" type="date" value={form.previousStart ?? ""} onChange={v => updateForm("previousStart", v)}/><Field label="End Date" type="date" value={form.previousEnd ?? ""} onChange={v => updateForm("previousEnd", v)}/><div className="md:col-span-2 xl:col-span-3">{showForm("previousComments", "Comments")}</div></div></Section>
          <Section title="Broker Details"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{showForm("brokerName", "Name")}{showForm("brokerPaymentMethod", "Payment Method", false, ["Cheque", "Cash", "Bank Transfer"])}{showForm("brokerId", "ID")}{showForm("brokerPayDate", "Pay Date")}{showForm("brokerCost", "Cost")}{showForm("brokerReference", "Reference")}</div></Section>
          <Section title="Attachment Files">
            <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
              <div className="space-y-4">
                <Field label="Type" value={attachmentType} onChange={setAttachmentType} options={["Identification", "Contract", "Receipt", "Other"]}/>
                <Field label="Title" value={attachmentTitle} onChange={setAttachmentTitle}/>
                <Button onClick={uploadAttachment}>Upload</Button>
              </div>
              <label className="flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center hover:border-sky-400">
                <span className="text-3xl text-slate-400">â‡§</span><span className="mt-2 text-sm text-slate-600">{attachmentFile ? attachmentFile.name : "Drag and drop a file here or click"}</span>
                <input type="file" className="hidden" onChange={e => setAttachmentFile(e.target.files?.[0] ?? null)} />
              </label>
            </div>
            <div className="mt-5"><SimpleTable headers={["Attachment", "Title", "Type", "Uploaded", "Actions"]}>
              {attachments.map(document => <tr key={document.id}><td className="px-4 py-3">{document.name}</td><td className="px-4 py-3">{document.title}</td><td className="px-4 py-3">{document.type}</td><td className="px-4 py-3">{document.updatedDate || "â€”"}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-2"><Button tone="light" title="View" onClick={() => void previewAttachment(document)}><Eye size={14}/></Button><Button tone="light" onClick={() => void downloadAttachment(document)}>Download</Button><Button tone="light" onClick={() => void replaceAttachment(document)}>Replace</Button><Button tone="light" title="Edit" onClick={() => void editAttachmentMetadata(document)}><Pencil size={14}/></Button><Button tone="danger" onClick={() => void removeAttachment(document.id)}>Archive</Button></div></td></tr>)}
            </SimpleTable>{attachments.length === 0 && <p className="px-3 py-3 text-sm text-slate-500">No documents attached.</p>}</div>
          </Section>
          <div className="flex justify-end"><Button onClick={saveAll}>Save changes</Button></div>
        </div>}

        {tab === "Transactions" && <div className={cardClass}>
          <div className="border-b border-slate-100 p-5"><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">{[["Organization ID", selectedBuilding.organizationId || "â€”"], ["Building", selectedBuilding.name], ["Floor", selectedTenant.floor || selectedTenant.floorCode], ["Unit", selectedTenant.unit], ["Tenant", selectedTenant.name]].map(([k, v]) => <div key={k}><div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{k}</div><div className="mt-1 font-semibold text-slate-800">{v}</div></div>)}</div></div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-5"><div className="flex flex-wrap items-end gap-2"><Field label="From" type="date" value={transactionFrom} onChange={setTransactionFrom}/><Field label="To" type="date" value={transactionTo} onChange={setTransactionTo}/></div><div className="flex flex-wrap gap-2"><Button tone="success" onClick={() => { setActiveRentId(null); setRentForm({year:String(new Date().getUTCFullYear()),month:months[new Date().getUTCMonth()],date:new Date().toISOString().slice(0,10),paymentFor:"Monthly Rent",currency:schedule.currency,amount:"",payingAmount:"0"}); setShowRentModal(true); }}>ï¼‹ Add Rental</Button><Button tone="light" onClick={() => setShowInvoiceHistory(true)}>Invoice History</Button><Button tone="light" onClick={() => void generateTenantDocument("Receipt")}>Receipt</Button><Button tone="dark" onClick={() => void generateTenantDocument("Invoice")}>Invoice</Button></div></div>
          <div className="px-5 pb-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div className="text-sm text-slate-500">{filteredRentRows.length} rent entries</div><input className={`${inputClass} sm:max-w-xs`} placeholder="Search transactions..." value={rentSearch} onChange={e => setRentSearch(e.target.value)} /></div>
            <SimpleTable headers={["", "Year", "Month", "Date", "Rent Type", "Payment Method", "Description", "Currency", "Total Amount", "Paying Amount", "Balance", "Actions"]}>
              {filteredRentRows.map(r => <tr key={r.id} data-rent-row><td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${r.type} due ${r.date}`} checked={selectedScheduleIds.includes(r.id)} onChange={e => setSelectedScheduleIds(ids => e.target.checked ? [...new Set([...ids, r.id])] : ids.filter(id => id !== r.id))} /></td><td className="px-4 py-3">{r.year}</td><td className="px-4 py-3">{r.month}</td><td className="whitespace-nowrap px-4 py-3">{r.date}</td><td className="px-4 py-3">{r.type}</td><td className="px-4 py-3">{r.method}</td><td className="px-4 py-3">{r.description}</td><td className="px-4 py-3">{r.currency}</td><td className="px-4 py-3 font-semibold">{r.total.toLocaleString()}</td><td className="px-4 py-3">{r.paid.toLocaleString()}</td><td className="px-4 py-3">{r.balance.toLocaleString()}</td><td className="whitespace-nowrap px-4 py-3"><div className="flex items-center gap-1.5">{r.posted ? <IconButton tone="success" title="View invoice history" onClick={() => setShowInvoiceHistory(true)}><Eye size={16} /></IconButton> : <><button type="button" onClick={() => { setActiveRentId(r.id); setPaymentForm({amount:String(r.balance),method:"Cheque",itemType:"",bank:"",debitCredit:r.type,reference:"",date:new Date().toISOString().slice(0,10)}); setShowPaymentModal(true); }} style={{ backgroundColor: "#0284c7", color: "#ffffff" }} className="inline-flex items-center whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold shadow-sm transition hover:brightness-110">Pay/Post</button>{r.balance > 0 && hasPermission("tenant_leases.edit") && <button type="button" title="Waive line (requires permission)" onClick={() => { setWaivingId(r.id); setWaiveReason(""); }} style={{ backgroundColor: "#f59e0b", color: "#fff" }} className="rounded-md px-2 py-1.5 text-xs font-semibold">Waive</button>}{hasPermission("tenant_leases.edit") && <button type="button" title="Add debit or credit adjustment" onClick={async()=>{const amount=window.prompt("Enter adjustment amount (use negative for credit):");if(!amount)return;const reason=window.prompt("Enter adjustment reason:")?.trim();if(!reason)return;try{await apiRequest(`/workflows/schedules/${r.id}/adjustments`,{method:"POST",body:JSON.stringify({Amount:Number(amount),Reason:reason})});notify("Adjustment recorded.");if(tenantLease){const rows=await apiRequest<{data:Record<string,any>[]}>(`/workflows/leases/${tenantLease.LeaseID}/schedules`);setRentRows(rows.data.map(rentFromRow))}}catch(e){notify(e instanceof Error?e.message:"Could not record adjustment.")}}} style={{ backgroundColor:"#7c3aed",color:"#fff" }} className="rounded-md px-2 py-1.5 text-xs font-semibold">Adjust</button>}{r.paid === 0 && <><IconButton tone="success" title="Edit unpaid schedule line" onClick={() => { setActiveRentId(r.id); setRentForm({ year: String(r.year), month: r.month, date: r.date, paymentFor: r.type, currency: r.currency, amount: String(r.total), payingAmount: "0" }); setShowRentModal(true); }}><Pencil size={16} /></IconButton><IconButton tone="danger" title="Delete unpaid schedule line" onClick={() => void deleteRental(r.id)}><Trash2 size={16} /></IconButton></>}</>}</div></td></tr>)}
            </SimpleTable>
          </div>
        </div>}
        {tab === "History" && <Section title="Activity and history">
          <div className="mb-4 flex justify-end"><Button tone="light" onClick={() => void loadTenantHistory(selectedTenant.id).catch(e => notify(`Could not load tenant history: ${e instanceof Error ? e.message : "request failed"}`))}>Refresh history</Button></div>
          {activityRows.length ? <ol className="space-y-3">{activityRows.map(row => <li key={row.ActivityID} className="rounded-lg border border-slate-200 p-4">
            <div className="flex flex-wrap justify-between gap-2"><strong className="text-sm text-slate-800">{row.Action.replaceAll("_", " ")}</strong><time className="text-xs text-slate-500">{String(row.CreatedAt).replace("T", " ").slice(0, 19)}</time></div>
            <div className="mt-1 text-xs text-slate-500">{row.EntityType} #{row.EntityID} Â· {row.ActorEmail}</div>
            {row.Changes != null && <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3 text-xs text-slate-600">{typeof row.Changes === "string" ? row.Changes : JSON.stringify(row.Changes, null, 2)}</pre>}
          </li>)}</ol> : <p className="text-sm text-slate-500">No recorded activity for this tenant.</p>}
        </Section>}

        {tab === "Close Out" && <div className="form-shell space-y-5">
          <Section title="Lease close-out">
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Starting a close-out sets the lease to <strong>Closing</strong>. Settle, waive, or approve all outstanding rows, then click <strong>Complete close-out</strong>.
              {tenantLease?.Status === "Closing" && <span className="ml-2 font-bold text-amber-900">â€” Close-out already in progress.</span>}
              {tenantLease?.Status === "Closed" && <span className="ml-2 font-bold text-emerald-700">â€” Lease is closed.</span>}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Closure date *" type="date" value={closeOutDate} onChange={setCloseOutDate} required />
              <Field label="Closure reason *" value={closeOutReason} onChange={setCloseOutReason} required placeholder="Enter reason for close-out" />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button tone="light" onClick={calculateSettlement}>Calculate settlement</Button>
              {settlementPreview && <div role="status" className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                Deposits held: <strong>{form.currency} {settlementPreview.deposits.toFixed(2)}</strong> · Outstanding rent/charges: <strong>{form.currency} {settlementPreview.outstanding.toFixed(2)}</strong> · Final lines: <strong>{form.currency} {settlementPreview.finalLines.toFixed(2)}</strong> · Estimated refundable balance: <strong>{form.currency} {settlementPreview.estimatedNet.toFixed(2)}</strong>
                <div className="mt-1 text-xs text-slate-500">Estimate from saved schedule payments and entered final lines. Record and settle each final transaction before completing close-out.</div>
              </div>}
            </div>
            <div className="mt-4">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="font-semibold text-slate-700">Final charges / refunds</h4>
                <Button tone="light" onClick={addCloseOutLine}>+ Add line</Button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-sm">
                  <thead><tr>{["Type", "Description", "Amount", ""].map(h => <th key={h} className="border-b border-slate-200 bg-slate-100 px-4 py-3 text-left font-semibold text-slate-700">{h}</th>)}</tr></thead>
                  <tbody>
                    {closeOutLines.map(l => <tr key={l.id}>
                      <td className="p-2"><select className={inputClass} value={l.type} onChange={e => updateCloseOutLine(l.id, {type: e.target.value})}>
                        <option value="">Select type</option>
                        {["Monthly Rent","Security Deposit Refund","Electricity & Water Deposit","Maintenance Deposit","Defect Civil","Defect Materials","Defect Plumbing","Defect Electrical","Miscellaneous","Other"].map(o => <option key={o}>{o}</option>)}
                      </select></td>
                      <td className="p-2"><input className={inputClass} placeholder="Description" value={l.description} onChange={e => updateCloseOutLine(l.id, {description: e.target.value})} /></td>
                      <td className="p-2"><input className={inputClass} type="number" min="0" step="0.01" placeholder="0.00" value={l.amount} onChange={e => updateCloseOutLine(l.id, {amount: e.target.value})} /></td>
                      <td className="p-2"><button onClick={() => removeCloseOutLine(l.id)} className="rounded bg-rose-500 p-2 text-white"><Trash2 size={14} /></button></td>
                    </tr>)}
                    {closeOutLines.length === 0 && <tr><td colSpan={4} className="px-4 py-3 text-sm text-slate-500">No final lines added. Add a line for each charge or refund.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {tenantLease?.Status !== "Closing" && tenantLease?.Status !== "Closed" && (
                <Button tone="warning" onClick={() => void closeOutTenant()}>Start close-out</Button>
              )}
              {tenantLease?.Status === "Closing" && (
                <Button tone="dark" onClick={() => void completeCloseOut()}>Complete close-out</Button>
              )}
            </div>
          </Section>
          {tenantLease?.Status === "Closing" && rentRows.some(r => r.balance > 0) && (
            <Section title="Outstanding items â€” must be settled before completion">
              <SimpleTable headers={["Type", "Description", "Due Date", "Expected", "Paid", "Balance", "Currency", "Actions"]}>
                {rentRows.filter(r => r.balance > 0).map(r => <tr key={r.id}>
                  <td className="px-3 py-2">{r.type}</td><td className="px-3 py-2">{r.description}</td>
                  <td className="px-3 py-2">{r.date}</td><td className="px-3 py-2">{r.total.toLocaleString()}</td>
                  <td className="px-3 py-2">{r.paid.toLocaleString()}</td><td className="px-3 py-2 font-semibold text-rose-600">{r.balance.toLocaleString()}</td>
                  <td className="px-3 py-2">{r.currency}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div className="flex gap-1">
                      <button type="button" onClick={() => { setActiveRentId(r.id); setPaymentForm({amount:String(r.balance),method:"Cheque",itemType:"",bank:"",debitCredit:r.type,reference:"",date:new Date().toISOString().slice(0,10)}); setShowPaymentModal(true); }} style={{backgroundColor:"#0284c7",color:"#fff"}} className="rounded-md px-2 py-1.5 text-xs font-semibold">Pay</button>
                      <button type="button" onClick={() => { setWaivingId(r.id); setWaiveReason(""); }} style={{backgroundColor:"#f59e0b",color:"#fff"}} className="rounded-md px-2 py-1.5 text-xs font-semibold">Waive</button>
                    </div>
                  </td>
                </tr>)}
              </SimpleTable>
            </Section>
          )}
        </div>}

        {tab === "Lease Versions" && <Section title="Lease version history">
          <div className="mb-4 flex justify-end"><Button tone="light" onClick={() => void loadLeaseVersions(selectedTenant.id)}>Refresh</Button></div>
          <SimpleTable headers={["Version", "Status", "Start Date", "End Date", "Monthly Rent", "Currency", "Security Deposit", "Notice Date", "Created By", ""]}>
            {leaseVersions.map(l => <tr key={l.LeaseID} className={l.Status === "Active" ? "bg-emerald-50" : ""}>
              <td className="px-3 py-2 font-semibold">{l.Version}</td>
              <td className="px-3 py-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${l.Status === "Active" ? "bg-emerald-100 text-emerald-700" : l.Status === "Closed" ? "bg-slate-100 text-slate-500" : "bg-amber-50 text-amber-700"}`}>{l.Status}</span></td>
              <td className="px-3 py-2">{String(l.StartDate).slice(0,10)}</td>
              <td className="px-3 py-2">{String(l.EndDate).slice(0,10)}</td>
              <td className="px-3 py-2">{Number(l.MonthlyRent).toLocaleString()}</td>
              <td className="px-3 py-2">{l.Currency}</td>
              <td className="px-3 py-2">{Number(l.SecurityDeposit).toLocaleString()}</td>
              <td className="px-3 py-2">{l.NoticeDate ? String(l.NoticeDate).slice(0,10) : "â€”"}</td>
              <td className="px-3 py-2 text-xs text-slate-500">{l.CreatedBy}</td>
              <td className="px-3 py-2">
                {l.Status !== "Active" && <Button tone="light" onClick={() => { setRenewalLeaseId(Number(l.LeaseID)); const d = new Date(`${String(l.EndDate).slice(0,10)}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+1); const e = new Date(d); e.setUTCFullYear(e.getUTCFullYear()+1); setTenantLease(null); setSchedule(p => ({...p, start: d.toISOString().slice(0,10), end: e.toISOString().slice(0,10), status: "Draft", monthlyRent: String(l.MonthlyRent), currency: l.Currency})); setTab("Tenant"); notify("Renewal draft from version " + l.Version + " ready. Save to create a new lease version."); }}>Renew from this</Button>}
              </td>
            </tr>)}
            {leaseVersions.length === 0 && <tr><td colSpan={10} className="px-4 py-4 text-sm text-slate-500">No lease versions found.</td></tr>}
          </SimpleTable>
        </Section>}

        {tab === "Agreements" && selectedTenant.id > 0 && <TenantAgreementsTab
          tenantId={selectedTenant.id}
          leaseId={tenantLease ? Number(tenantLease.LeaseID) : null}
          organizationId={selectedBuilding?.organizationId ? Number(selectedBuilding.organizationId) : null}
          hasPermission={hasPermission}
        />}
        {tab === "Agreements" && !selectedTenant.id && <Section title="Agreements"><p className="text-sm text-slate-500">Save the tenant first before generating agreements.</p></Section>}
      </>}
    </div>

    <footer className="mt-8 border-t border-slate-200 bg-white px-5 py-5 text-center text-xs text-slate-400">Â© 2026 Wiremelts Technologies Â· CityApp. All rights reserved.</footer>

    {toast && <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 px-5 py-3 text-sm font-medium text-white shadow-xl">{toast}</div>}

    {(showRentModal || showPaymentModal || showReceiptModal) && <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4" onClick={() => { setShowRentModal(false); setShowPaymentModal(false); setShowReceiptModal(false); }}>
      <div className="my-8 w-full max-w-xl rounded-2xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4"><h3 className="text-lg font-bold">{showRentModal ? "Rent Setup" : showPaymentModal ? "Pay Details" : (generatedInvoice?.type ?? "Document")}</h3><button className="text-2xl text-slate-400 hover:text-slate-700" onClick={() => { setShowRentModal(false); setShowPaymentModal(false); setShowReceiptModal(false); }}>Ã—</button></div>
        {showRentModal && <div className="grid gap-4 p-6 sm:grid-cols-2"><Field label="Due Date" type="date" value={rentForm.date} onChange={v => setRentForm(p => ({ ...p, date: v }))} required/><Field label="Charge Type" value={rentForm.paymentFor} onChange={v => setRentForm(p => ({ ...p, paymentFor: v }))} options={["Monthly Rent", "Security Deposit", "Utilities", "Maintenance Deposit", "Miscellaneous", "Other"]} required/><Field label="Currency" value={rentForm.currency} onChange={v => setRentForm(p => ({ ...p, currency: v }))} options={["QAR", "INR", "USD", "AED"]}/><Field label="Amount" value={rentForm.amount} onChange={v => setRentForm(p => ({ ...p, amount: v }))} required/><Field label="Initial Payment" value={rentForm.payingAmount} onChange={v => setRentForm(p => ({ ...p, payingAmount: v }))}/><div className="flex items-end justify-end gap-2 sm:col-span-2"><Button tone="light" onClick={() => {setShowRentModal(false);setActiveRentId(null)}}>Close</Button><Button onClick={addRental}>{activeRentId ? "Update schedule line" : "Save rental"}</Button></div></div>}
        {showPaymentModal && <div className="grid gap-4 p-6">
          <Field label="Payment Amount" value={paymentForm.amount} onChange={v => setPaymentForm(p => ({ ...p, amount: v }))} required/>
          <Field label="Payment Method" value={paymentForm.method} onChange={v => setPaymentForm(p => ({ ...p, method: v }))} options={["Please Select", "Bank Transfer", "Cash", "Online", "Credit Card", "Debit Card", "Cheque"]} required/>
          <Field label="Item Type" value={paymentForm.itemType} onChange={v => setPaymentForm(p => ({ ...p, itemType: v }))} options={["Please Select", "BNK000001", "BNK000002"]} required/>
          <Field label="Bank Details" value={paymentForm.bank} onChange={v => setPaymentForm(p => ({ ...p, bank: v }))}/>
          <Field label="Debit/Credit" value={paymentForm.debitCredit} onChange={v => setPaymentForm(p => ({ ...p, debitCredit: v }))} required/>
          <Field label="Reference" value={paymentForm.reference} onChange={v => setPaymentForm(p => ({ ...p, reference: v }))}/>
          <Field label="Payment Date" type="date" value={paymentForm.date} onChange={v => setPaymentForm(p => ({ ...p, date: v }))} required/>
          <div className="flex justify-end gap-2"><Button tone="light" onClick={() => setShowPaymentModal(false)}>Close</Button><Button onClick={postPayment}>Yes</Button></div>
        </div>}
        {showReceiptModal && <div className="p-6"><p className="mb-3 text-sm text-slate-600">{generatedInvoice ? `${generatedInvoice.type} ${generatedInvoice.number} is saved.` : "Select schedule rows to create an invoice or receipt."}</p><div className="mb-4 flex flex-wrap gap-2"><Button tone="light" onClick={() => void loadGeneratedInvoicePdf()} disabled={!generatedInvoice}>Preview PDF</Button><Button tone="light" onClick={() => { if(!generatedPdfUrl||!generatedInvoice)return; const link=document.createElement("a"); link.href=generatedPdfUrl; link.download=`${generatedInvoice.number}.pdf`; link.click(); }}>Download PDF</Button><Button tone="light" onClick={() => { if(generatedPdfUrl)window.open(generatedPdfUrl,"_blank","noopener,noreferrer") }}>Print</Button><Button tone="light" onClick={() => { setShowReceiptModal(false); if(generatedPdfUrl)URL.revokeObjectURL(generatedPdfUrl); setGeneratedPdfUrl(""); }}>Close</Button></div>{generatedPdfUrl&&<iframe title="Invoice or receipt PDF preview" src={generatedPdfUrl} className="h-[65vh] w-full rounded border" />}</div>}
      </div>
    </div>}
  </div>;
}
