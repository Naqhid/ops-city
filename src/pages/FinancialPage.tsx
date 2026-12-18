import React, { useEffect, useMemo, useState } from "react";
import { BarChart3, Download, Filter, Table2 } from "lucide-react";
import { getResource } from "../api/client";
import { PageHeader } from "../shared";
import "../styles/reports.css";

type Transaction = {
  id: string; source: string; description: string; postedBy: string;
  amount: number; direction: "DB" | "CR"; currency: string; bankDetails: string;
  organization?: string; year?: string; month?: string; method?: string;
};
type DbRow = Record<string, unknown>;
function text(v: unknown, fallback: string | number = "") { return v == null ? String(fallback) : String(v); }
function number(v: unknown) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function exportCsv(rows: Transaction[]) {
  const header = ["Source", "Description", "Post/Pay by", "Amount", "DB/CR", "Currency", "Bank details"];
  const data = rows.map(r => [r.source, r.description, r.postedBy, r.amount.toFixed(2), r.direction, r.currency, r.bankDetails]);
  const csv = [header, ...data].map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a"); a.href = url; a.download = "financial-transactions.csv"; a.click(); URL.revokeObjectURL(url);
}
export default function Financial() {
  const [organization, setOrganization] = useState("All organizations");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [month, setMonth] = useState("All months");
  const [method, setMethod] = useState("All methods");
  const [bank, setBank] = useState("All bank accounts");
  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState<"all" | "DB" | "CR">("all");
  const [rows, setRows] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sort, setSort] = useState<keyof Transaction | "">("");
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    Promise.all([
      getResource<DbRow>("costs", { limit: 100 }),
      getResource<DbRow>("rentals", { limit: 100 }),
      getResource<DbRow>("investments", { limit: 100 }),
    ]).then(([costs, rentals, investments]) => {
      const mapped: Transaction[] = [
        ...costs.map((r, i) => ({ id: `cost-${text(r.CostID, i)}`, source: "Costing", description: text(r.Type, "Cost"), postedBy: text(r.Comments, "—"), amount: number(r.Amount), direction: "DB" as const, currency: "QAR", bankDetails: "—", organization: text(r.OrganizationName, "All organizations"), year: text(r.Date).slice(0,4), month: text(r.Date).slice(5,7), method: "—" })),
        ...rentals.map((r, i) => ({ id: `rent-${text(r.RentalID, i)}`, source: "Rental", description: text(r.BillType, "Rental"), postedBy: text(r.Comments, "—"), amount: number(r.PayingAmount ?? r.RentalAmount), direction: "CR" as const, currency: "QAR", bankDetails: "—", organization: text(r.OrganizationName, "All organizations"), year: text(r.Date).slice(0,4) || text(r.Year), month: text(r.Date).slice(5,7) || text(r.Month), method: "—" })),
        ...investments.map((r, i) => ({ id: `investment-${text(r.RelationID, i)}`, source: "Investment", description: text(r.Sattlement, "Investment"), postedBy: text(r.Comments, "—"), amount: number(r.InvestmentAmount), direction: "CR" as const, currency: "QAR", bankDetails: "—", organization: text(r.OrganizationName, "All organizations"), year: text(r.Date).slice(0,4), month: text(r.Date).slice(5,7), method: "—" })),
      ];
      if (active) setRows(mapped);
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Unable to load financial data"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = rows.filter(r =>
      (!q || [r.source, r.description, r.postedBy, r.bankDetails].some(v => v.toLowerCase().includes(q))) &&
      (direction === "all" || r.direction === direction) &&
      (bank === "All bank accounts" || r.bankDetails === bank) &&
      (organization === "All organizations" || r.organization === organization) &&
      (year === "All years" || !r.year || r.year === year) &&
      (month === "All months" || !r.month || r.month === String(["January","February","March","April","May","June","July","August","September","October","November","December"].indexOf(month)+1).padStart(2,"0")) &&
      (method === "All methods" || r.method === method));
    if (sort) result.sort((a, b) => typeof a[sort] === "number" && typeof b[sort] === "number" ? Number(a[sort])-Number(b[sort]) : String(a[sort] ?? "").localeCompare(String(b[sort] ?? "")));
    return result;
  }, [rows, search, direction, bank, organization, year, month, method, sort]);
  const credit = filtered.filter(r => r.direction === "CR").reduce((n, r) => n + r.amount, 0);
  const debit = filtered.filter(r => r.direction === "DB").reduce((n, r) => n + r.amount, 0);
  const currency = filtered[0]?.currency ?? "QAR";
  const fmt = (n: number) => `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  const select = (label: string, value: string, options: string[], change: (v: string) => void) => (
    <label className="bm-field" key={label}><span>{label}</span><select value={value} onChange={e => change(e.target.value)}>{options.map(o => <option key={o}>{o}</option>)}</select></label>
  );
  return <div className="page-stack bm-root">
    <PageHeader title="Financial" subtitle="Track monthly receipts, payments and account balances." />

    <section className="bm-section">
      <header><span><Filter size={18} /></span><div><h3>Filters</h3><p>Review and export your organization's activity</p></div></header>
      <div className="bm-fields rp-fields-5">
        {select("Organization", organization, ["All organizations", ...Array.from(new Set(rows.map(r=>r.organization).filter((v):v is string=>!!v)))], setOrganization)}
        {select("Financial year", year, ["All years", ...Array.from(new Set([String(new Date().getFullYear()), ...rows.map(r=>r.year||"")].filter(Boolean)))], setYear)}
        {select("Month", month, ["All months","January","February","March","April","May","June","July","August","September","October","November","December"], setMonth)}
        {select("Payment method", method, ["All methods", ...Array.from(new Set(rows.map(r=>r.method).filter((v):v is string=>!!v)))], setMethod)}
        {select("Bank details", bank, ["All bank accounts", ...Array.from(new Set(rows.map(r=>r.bankDetails).filter(v=>v && v!=="—")))], setBank)}
      </div>
      <div className="rp-toolbar rp-actions">
        <button className="secondary-btn" onClick={() => exportCsv(filtered)}><Download size={15} /> Export CSV</button>
      </div>
    </section>

    <section className="bm-section">
      <header><span><BarChart3 size={18} /></span><div><h3>Summary</h3><p>Totals reflect the currently displayed records.</p></div></header>
      <div className="rp-stats">
        <div className="rp-stat"><span>Records</span><b>{filtered.length}</b></div>
        <div className="rp-stat"><span>Total credit</span><b>{fmt(credit)}</b></div>
        <div className="rp-stat"><span>Total debit</span><b>{fmt(debit)}</b></div>
        <div className="rp-stat"><span>Net balance</span><b>{fmt(credit-debit)}</b></div>
      </div>
    </section>

    <section className="bm-section">
      <header><span><Table2 size={18} /></span><div><h3>Financial transactions</h3><p>Showing <strong>{filtered.length}</strong> transactions for {month} {year}</p></div></header>
      <div className="rp-toolbar">
        <label className="search"><input aria-label="Search transactions" placeholder="Search transactions..." value={search} onChange={e => setSearch(e.target.value)} /></label>
        <span className="tm-count">Records <b>{filtered.length}</b></span>
      </div>
      {error && <div role="alert" className="rp-error">{error}</div>}
      {loading && <p className="rp-muted">Loading financial records…</p>}
      <div className="bm-table-scroll">
        <table className="rp-table rp-compact"><thead><tr>{([["source","Source"],["description","Description"],["postedBy","Post / Pay by"],["amount","Amount"]] as [keyof Transaction,string][]).map(([key,label])=><th key={key}><button onClick={()=>setSort(sort===key?"":key)}>{label} ↕</button></th>)}<th><button onClick={()=>setDirection(direction==="all"?"CR":direction==="CR"?"DB":"all")}>DB / CR ↕</button></th><th>Currency</th><th>Bank details</th></tr></thead><tbody>
          {filtered.map(r=><tr key={r.id}><td><b>{r.source}</b></td><td>{r.description}</td><td>{r.postedBy}</td><td style={{textAlign:'right'}}><b>{r.amount.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})} {r.currency}</b></td><td><span className={`rp-pill ${r.direction==="CR"?"green":"red"}`}>{r.direction}</span></td><td>{r.currency}</td><td>{r.bankDetails}</td></tr>)}
          {!loading && !filtered.length && <tr><td className="rp-empty" colSpan={7}>{error ? "Could not load records." : "No transactions to display."}</td></tr>}
          <tr className="rp-total"><td colSpan={3}>Net balance</td><td style={{textAlign:'right'}}>{(credit-debit).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})} {currency}</td><td>—</td><td>{currency}</td><td>—</td></tr>
        </tbody></table>
      </div>
    </section>
  </div>;
}
