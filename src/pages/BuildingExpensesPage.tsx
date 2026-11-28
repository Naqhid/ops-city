import React, { useEffect, useMemo, useState } from 'react'
import { apiGet } from '../api/client'
import { Search, Plus, WalletCards } from 'lucide-react'
import { apiRequest } from '../lib/api'
import { PageHeader, TableWrap, TableHead, Th } from '../shared'

type AnyRow = Record<string, any>
type ExpenseRow = { id:number; year:string; month:string; date:string; type:string; electricityReading?:string; waterReading?:string; currency:string; totalAmount:string; payingAmount:string; balance:string; buildingId:string; isWorkflowExpense:boolean }
const val = (row: AnyRow, ...keys:string[]) => { const k=keys.find(key=>row?.[key]!==undefined&&row?.[key]!==null); return k ? row[k] : '' }
export function BuildingExpensesPage(props:{query?:string;setQuery?:(v:string)=>void}) {
  const [tab,setTab]=useState<'expenses'|'maintenance'>('expenses')
  const [unit,setUnit]=useState('')
  const [buildingId,setBuildingId]=useState('')
  const [search,setSearch]=useState(props.query||'')
  const [pageSize,setPageSize]=useState('25')
  const [page,setPage]=useState(1)
  const [records,setRecords]=useState<AnyRow[]>([])
  const [buildings,setBuildings]=useState<AnyRow[]>([])
  const [units,setUnits]=useState<AnyRow[]>([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [createOpen,setCreateOpen]=useState(false)
  const [draft,setDraft]=useState({buildingId:'',unitId:'',type:'Maintenance',description:'',date:new Date().toISOString().slice(0,10),amount:'',currency:'QAR'})
  const [paying,setPaying]=useState<ExpenseRow|null>(null)
  const [payment,setPayment]=useState({amount:'',date:new Date().toISOString().slice(0,10),method:'Bank Transfer',reference:'',comments:''})
  async function load() {
    setLoading(true);setError('')
    try {
      const [costResponse,workflowResponse,buildingResponse,unitResponse]=await Promise.all([
        apiGet<AnyRow[]>('/costs?limit=100'),
        apiRequest<{data:AnyRow[]}>('/workflows/expenses'),
        apiGet<AnyRow[]>('/buildings?limit=100'),
        apiGet<AnyRow[]>('/units?limit=100')
      ])
      setRecords([...(costResponse||[]),...(workflowResponse.data||[])]);setBuildings(buildingResponse||[]);setUnits(unitResponse||[])
    } catch(e) {setError(e instanceof Error?e.message:'Unable to load expense records.')}
    finally {setLoading(false)}
  }
  useEffect(()=>{void load()},[])
  const selectedBuilding=buildings.find(b=>String(val(b,'BuildingID','id'))===buildingId)
  const availableUnits=units.filter(u=>!buildingId||String(val(u,'BuildingCode'))===String(val(selectedBuilding||{},'BlCode','BuildingCode'))||String(val(u,'BuildingName'))===String(val(selectedBuilding||{},'BuildingName','Name')))
  const electricity=val(selectedBuilding||{},'ElectricityNumber')||''
  const water=val(selectedBuilding||{},'WaterNumber')||''
  const activeRows:ExpenseRow[]=useMemo(()=>records.filter(r=>{
    const type=String(val(r,'Type','type')).toLowerCase()
    return tab==='maintenance' ? type.includes('maint') : !type.includes('maint')
  }).filter(r=>{
    if(buildingId&&String(val(r,'BuildingID','buildingId'))!==buildingId)return false
    if(unit&&String(val(r,'UnitID','UnitCode','unitId','unitCode'))!==unit)return false
    return true
  }).map((r,i)=>{
    const date=String(val(r,'ExpenseDate','Date','date')||'')
    const d=date?new Date(date):null
    const amount=String(val(r,'Amount','amount')??'')
    return {id:Number(val(r,'CostID','ExpenseID','id')||i+1),year:d&&!Number.isNaN(d.getTime())?String(d.getFullYear()):'',month:d&&!Number.isNaN(d.getTime())?d.toLocaleString(undefined,{month:'long'}):'',date,type:String(val(r,'ExpenseType','Type','type')),currency:String(val(r,'Currency','currency')||''),totalAmount:amount,payingAmount:String(val(r,'PaidAmount','PayingAmount','payingAmount')||''),balance:String(val(r,'Balance','balance')||''),buildingId:String(val(r,'BuildingID','buildingId')||''),isWorkflowExpense:val(r,'ExpenseID')!==''}
  }),[records,tab,buildingId,unit])
  const filtered=useMemo(()=>activeRows.filter(row=>Object.values(row).join(' ').toLowerCase().includes(search.toLowerCase())),[activeRows,search])
  const visible=filtered.slice((page-1)*Number(pageSize),page*Number(pageSize))
  const updateSearch=(v:string)=>{setSearch(v);setPage(1);props.setQuery?.(v)}
  const createExpense=async(e:React.FormEvent)=>{e.preventDefault();setError('');try{await apiRequest('/workflows/expenses',{method:'POST',body:JSON.stringify({BuildingID:Number(draft.buildingId),UnitID:draft.unitId?Number(draft.unitId):null,ExpenseType:draft.type,Description:draft.description,ExpenseDate:draft.date,Amount:Number(draft.amount),Currency:draft.currency})});setCreateOpen(false);setDraft(v=>({...v,description:'',amount:''}));setMessage('Expense saved.');await load()}catch(e){setError(e instanceof Error?e.message:'Could not save expense')}}
  const recordPayment=async(e:React.FormEvent)=>{e.preventDefault();if(!paying)return;setError('');try{await apiRequest(`/workflows/expenses/${paying.id}/payments`,{method:'POST',body:JSON.stringify({Amount:Number(payment.amount),PaymentDate:payment.date,PaymentMethod:payment.method,Reference:payment.reference,Comments:payment.comments})});setPaying(null);setPayment({amount:'',date:new Date().toISOString().slice(0,10),method:'Bank Transfer',reference:'',comments:''});setMessage('Expense payment recorded.');await load()}catch(e){setError(e instanceof Error?e.message:'Could not record payment')}}
  const headers=['#','Year','Month','Date','Expense Type',...(tab==='expenses'?['Electricity Reading','Water Reading']:[]),'Currency','Total Amount','Paying Amount','Balance']
  const colCount=headers.length
  const pageCount=Math.max(1,Math.ceil(filtered.length/Number(pageSize)))
  return <div className="page-stack">
    {error&&<div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error} <button type="button" className="ml-3 underline" onClick={()=>void load()}>Retry</button></div>}
    {message&&<div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{message}</div>}
    <PageHeader title="Building Expenses" subtitle="Review W/E and maintenance expenses by building and unit."/>
    <div className="tabs" role="tablist" aria-label="Building expense sections">
      <button type="button" role="tab" aria-selected={tab==='expenses'} className={tab==='expenses'?'active':''} onClick={()=>{setTab('expenses');setPage(1)}}>W/E Expenses</button>
      <button type="button" role="tab" aria-selected={tab==='maintenance'} className={tab==='maintenance'?'active':''} onClick={()=>{setTab('maintenance');setPage(1)}}>Maintenance</button>
    </div>
    <section className="panel">
      <div className="panel-head"><div><h2>Expense records</h2><p>Utilities and maintenance costs for the selected property.</p></div><button type="button" className="primary-btn" onClick={()=>setCreateOpen(value=>!value)}><Plus size={16}/> Create expense</button></div>
      {createOpen&&<form onSubmit={createExpense} className="form-grid three" style={{marginTop:16,padding:16,border:'1px solid #dbe3ee',borderRadius:8}}>
        <label className="field-wrap"><span>Building *</span><select required value={draft.buildingId||buildingId} onChange={e=>setDraft(v=>({...v,buildingId:e.target.value,unitId:''}))}><option value="">Select building</option>{buildings.map(b=><option key={val(b,'BuildingID','id')} value={val(b,'BuildingID','id')}>{val(b,'BuildingName','Name','BlCode')}</option>)}</select></label>
        <label className="field-wrap"><span>Unit (optional)</span><select value={draft.unitId} onChange={e=>setDraft(v=>({...v,unitId:e.target.value}))}><option value="">Building level</option>{units.map(u=><option key={val(u,'UnitID','UnitCode')} value={val(u,'UnitID')}>{val(u,'UnitName','UnitCode')}</option>)}</select></label>
        <label className="field-wrap"><span>Expense type *</span><select value={draft.type} onChange={e=>setDraft(v=>({...v,type:e.target.value}))}><option>Maintenance</option><option>General Building Expense</option><option>Electricity</option><option>Water</option><option>Other</option></select></label>
        <label className="field-wrap"><span>Description *</span><input required value={draft.description} onChange={e=>setDraft(v=>({...v,description:e.target.value}))}/></label>
        <label className="field-wrap"><span>Expense date *</span><input required type="date" value={draft.date} onChange={e=>setDraft(v=>({...v,date:e.target.value}))}/></label>
        <label className="field-wrap"><span>Amount *</span><input required type="number" min="0.01" step="0.01" value={draft.amount} onChange={e=>setDraft(v=>({...v,amount:e.target.value}))}/></label>
        <label className="field-wrap"><span>Currency *</span><input required maxLength={10} value={draft.currency} onChange={e=>setDraft(v=>({...v,currency:e.target.value.toUpperCase()}))}/></label>
        <div><button type="submit" className="primary-btn">Save expense</button> <button type="button" className="secondary-btn" onClick={()=>setCreateOpen(false)}>Cancel</button></div>
      </form>}
      <div className="form-grid three" style={{marginTop:18}}>
        <label className="field-wrap"><span>Organization</span><input readOnly value={val(selectedBuilding||{},'OrganizationName')||'—'}/></label>
        <label className="field-wrap"><span>Building</span><input readOnly value={val(selectedBuilding||{},'BuildingName','Name')||'—'}/></label>
        <label className="field-wrap"><span>Owner ID</span><input readOnly value={val(selectedBuilding||{},'OwnerCode')||'—'}/></label>
      </div>
      <div className="form-grid four" style={{marginTop:16}}>
        <label className="field-wrap"><span>Electricity Number</span><input readOnly value={electricity}/></label>
        <label className="field-wrap"><span>Water Number</span><input readOnly value={water}/></label>
        <label className="field-wrap"><span>Building</span><select value={buildingId} onChange={e=>{setBuildingId(e.target.value);setUnit('');setPage(1)}}><option value="">Please Select</option>{buildings.map(b=><option key={val(b,'BuildingID','id')} value={val(b,'BuildingID','id')}>{val(b,'BuildingName','Name','BlCode')}</option>)}</select></label>
        <label className="field-wrap"><span>Unit</span><select value={unit} onChange={e=>{setUnit(e.target.value);setPage(1)}}><option value="">Please Select</option>{availableUnits.map(u=><option key={val(u,'UnitID','UnitCode')} value={val(u,'UnitID','UnitCode','UnitName')}>{val(u,'UnitCode','UnitName')}</option>)}</select></label>
      </div>
      {!unit&&<p role="alert" style={{margin:'6px 0 0',color:'#dc2626',fontSize:12,fontWeight:600}}>Please Select Unit!</p>}
      <div className="toolbar" style={{paddingBottom:0,marginTop:16}}>
        <label>Show <select value={pageSize} onChange={e=>{setPageSize(e.target.value);setPage(1)}}><option>10</option><option>25</option><option>50</option><option>100</option></select> entries</label>
        <label className="search"><Search size={15}/><input value={search} onChange={e=>updateSearch(e.target.value)} placeholder="Search expenses"/></label>
      </div>
      <div style={{marginTop:14}}>
        <TableWrap><TableHead>{headers.map(h=><Th key={h}>{h}</Th>)}<Th>Actions</Th></TableHead><tbody>
          {loading?<tr><td className="empty-row" colSpan={colCount+1}>Loading expense records…</td></tr>:visible.length===0?<tr><td className="empty-row" colSpan={colCount+1}>No data available in table</td></tr>:visible.map(row=><tr key={`${row.isWorkflowExpense?'w':'l'}-${row.id}`}><td>{row.id}</td><td>{row.year||'—'}</td><td>{row.month||'—'}</td><td>{row.date||'—'}</td><td>{row.type||'—'}</td>{tab==='expenses'&&<><td>{val(records.find(r=>Number(val(r,'CostID','ExpenseID','id'))===row.id)||{},'ElectricityReading')||'—'}</td><td>{val(records.find(r=>Number(val(r,'CostID','ExpenseID','id'))===row.id)||{},'WaterReading')||'—'}</td></>}<td>{row.currency||'—'}</td><td>{row.totalAmount||'—'}</td><td>{row.payingAmount||'—'}</td><td>{row.balance||'—'}</td><td>{row.isWorkflowExpense&&Number(row.balance)>0&&<button type="button" className="edit-btn" onClick={()=>{setPayment(p=>({...p,amount:row.balance}));setPaying(row)}}><WalletCards size={14}/> Record payment</button>}</td></tr>)}
        </tbody></TableWrap>
      </div>
      <div className="pagination" style={{paddingTop:15}}>
        <span>Showing {filtered.length?`${(page-1)*Number(pageSize)+1} to ${Math.min(page*Number(pageSize),filtered.length)} of ${filtered.length}`:'0 to 0 of 0'} entries</span>
        <div><button type="button" disabled={page===1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Previous</button><button type="button" className="current">{page}</button><button type="button" disabled={page>=pageCount} onClick={()=>setPage(p=>Math.min(pageCount,p+1))}>Next</button></div>
      </div>
    </section>
    {paying&&<div className="modal-backdrop"><form className="modal" onSubmit={recordPayment}><div className="modal-head"><h2>Record expense payment</h2><button type="button" onClick={()=>setPaying(null)} aria-label="Close">×</button></div><div className="modal-body" style={{display:'grid',gap:12}}>
      <label className="field-wrap"><span>Amount *</span><input required type="number" min="0.01" step="0.01" max={paying.balance} value={payment.amount} onChange={e=>setPayment(v=>({...v,amount:e.target.value}))}/></label>
      <label className="field-wrap"><span>Payment date *</span><input required type="date" value={payment.date} onChange={e=>setPayment(v=>({...v,date:e.target.value}))}/></label>
      <label className="field-wrap"><span>Method *</span><select required value={payment.method} onChange={e=>setPayment(v=>({...v,method:e.target.value}))}><option>Bank Transfer</option><option>Cash</option><option>Online</option><option>Cheque</option><option>Credit Card</option><option>Debit Card</option></select></label>
      <label className="field-wrap"><span>Reference</span><input value={payment.reference} onChange={e=>setPayment(v=>({...v,reference:e.target.value}))}/></label>
      <label className="field-wrap"><span>Comments</span><textarea value={payment.comments} onChange={e=>setPayment(v=>({...v,comments:e.target.value}))}/></label>
    </div><div className="modal-foot"><button type="button" className="secondary-btn" onClick={()=>setPaying(null)}>Cancel</button><button type="submit" className="primary-btn">Record payment</button></div></form></div>}
  </div>
}
export default BuildingExpensesPage
