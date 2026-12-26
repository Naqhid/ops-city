import React, { useEffect, useMemo, useState } from 'react'
import { listResource, createResource, updateResource, deleteResource } from '../lib/api'
import { Plus, Search, Pencil, Eye, Trash2, X, Building2, Users, Wallet, FileText, Upload, ArrowLeft } from 'lucide-react'
import { PageHeader, TableWrap, TableHead, Th, Pagination } from '../shared'
import { showToast } from '../lib/toasts'
import { confirmDialog, promptDialog } from '../lib/dialog'


type Relation = { id:string; name:string; investorId:string; status:string; date:string; amount:number; currency:string; pl:number; transactionDate:string }
type Cost = { id:string; type:string; date:string; currency:string; amount:number; transactionDate:string }
type Attachment = { id:string; type:string; title:string; file:string }
const seedRelations:Relation[]=[
 {id:'1',name:'Suleman',investorId:'PER0000001',status:'Withdraw/Discontinued',date:'11/12/2023',amount:535,currency:'EUR',pl:3,transactionDate:'11/12/2023'},
 {id:'2',name:'Suleman',investorId:'PER0000001',status:'Active',date:'11/12/2023',amount:7878,currency:'EUR',pl:98,transactionDate:'11/12/2023'}]
const seedCosts:Cost[]=[{id:'1',type:'Building Maintenance/ Mechanical',date:'11/12/2023',currency:'EUR',amount:64363,transactionDate:'11/12/2023'}]
const seedAttachments:Attachment[]=[{id:'1',type:'Miscellaneous',title:'company-23',file:'company-23.png'}]
const blankRelation:Relation={id:'',name:'',investorId:'',status:'Active',date:'',amount:0,currency:'QAR',pl:0,transactionDate:''}
const blankCost:Cost={id:'',type:'',date:'',currency:'QAR',amount:0,transactionDate:''}
const statusBadge=(status:string)=>status==='Active'?'badge green':status==='Pending'?'badge blue':'badge amber'

function InvestorRelationDetail({ buildingName }: { buildingName?: string }){
 const [tab,setTab]=useState<'relation'|'costing'>('relation')
 const [organization,setOrganization]=useState('Axiom'); const [building,setBuilding]=useState(buildingName||'South End')
 const [relations,setRelations]=useState(seedRelations); const [costs,setCosts]=useState(seedCosts); const [attachments,setAttachments]=useState(seedAttachments)
 const [apiError,setApiError]=useState('')
 useEffect(()=>{let live=true;(async()=>{try{const [relationRows,costRows]=await Promise.all([listResource('investor-relations'),listResource('costs')]);if(!live)return;if(relationRows.length)setRelations(relationRows.map((r:any,i:number)=>({id:String(r.RelationID??i+1),name:String(r.InvestorName??r.Name??''),investorId:String(r.InvesterID??r.InvestorID??''),status:String(r.Status??'Active'),date:String(r.Date??r.InvestmentDate??''),amount:Number(r.InvestmentAmount??r.Amount??0),currency:String(r.Currency??'QAR'),pl:Number(r.PL??r.Percentage??0),transactionDate:String(r.TransactionDate??r.Date??'')})));if(costRows.length)setCosts(costRows.map((r:any,i:number)=>({id:String(r.CostID??i+1),type:String(r.CostType??r.Description??r.Type??''),date:String(r.Date??r.CostDate??''),currency:String(r.Currency??'QAR'),amount:Number(r.Amount??0),transactionDate:String(r.TransactionDate??r.Date??'')})));}catch(e:any){if(live)setApiError(e.message||'Unable to load investor relations from API')}})();return()=>{live=false}},[])
 const [search,setSearch]=useState(''); const [modal,setModal]=useState<'relation'|'cost'|'attachment'|'payment'|null>(null)
 const [editing,setEditing]=useState<Relation|null>(null); const [editingCost,setEditingCost]=useState<Cost|null>(null); const [viewOnly,setViewOnly]=useState(false)
 const [form,setForm]=useState<Relation>(blankRelation); const [costForm,setCostForm]=useState<Cost>(blankCost); const [attachmentForm,setAttachmentForm]=useState<Attachment>({id:'',type:'General Documents',title:'',file:''})
 const [paymentRow,setPaymentRow]=useState('')
 const filteredRelations=useMemo(()=>relations.filter(r=>Object.values(r).join(' ').toLowerCase().includes(search.toLowerCase())),[relations,search])
 const filteredCosts=useMemo(()=>costs.filter(r=>Object.values(r).join(' ').toLowerCase().includes(search.toLowerCase())),[costs,search])
 const openRelation=(r?:Relation,view=false)=>{setEditing(r||null);setForm(r?{...r}: {...blankRelation,id:`${Date.now()}`});setViewOnly(view);setModal('relation')}
 const openCost=(r?:Cost)=>{setEditingCost(r||null);setCostForm(r?{...r}:{...blankCost,id:`${Date.now()}`});setModal('cost')}
 const saveRelation=async()=>{
  if(!form.name.trim()||!form.investorId.trim()){showToast('Please enter investor name and ID.','error');return}
  const payload:any={InvesterID:form.investorId,Status:form.status,InvestmentAmount:form.amount,Currency:form.currency,InvestmentDate:toISO(form.date),TransactionDate:toISO(form.transactionDate)}
  try{if(editing)await updateResource('investor-relations',editing.id,payload,{notify:false});else await createResource('investor-relations',payload,{notify:false})}
  catch(e:any){setApiError('');showToast(e.message||'Could not save investor relation.','error');return}
  setModal(null);showToast(editing?'Investor relation updated successfully.':'Investor relation created successfully.')
  try{const rows=await listResource('investor-relations');setRelations(rows.map((r:any,i:number)=>({id:String(r.RelationID??i+1),name:String(r.InvestorName??r.Name??''),investorId:String(r.InvesterID??r.InvestorID??''),status:String(r.Status??'Active'),date:String(r.Date??r.InvestmentDate??''),amount:Number(r.InvestmentAmount??r.Amount??0),currency:String(r.Currency??'QAR'),pl:Number(r.PL??0),transactionDate:String(r.TransactionDate??r.Date??'')})))}
  catch(e:any){setApiError(`Saved, but could not refresh investor relations: ${e.message}`)}
 }
 const saveCost=async()=>{
  if(!costForm.type.trim()){showToast('Please enter cost type.','error');return}
  const payload:any={CostType:costForm.type,Amount:costForm.amount,Currency:costForm.currency,CostDate:toISO(costForm.date),TransactionDate:toISO(costForm.transactionDate)}
  try{if(editingCost)await updateResource('costs',editingCost.id,payload,{notify:false});else await createResource('costs',payload,{notify:false})}
  catch(e:any){setApiError('');showToast(e.message||'Could not save cost.','error');return}
  setModal(null);showToast(editingCost?'Cost updated successfully.':'Cost created successfully.')
  try{const rows=await listResource('costs');setCosts(rows.map((r:any,i:number)=>({id:String(r.CostID??i+1),type:String(r.CostType??r.Description??''),date:String(r.Date??r.CostDate??''),currency:String(r.Currency??'QAR'),amount:Number(r.Amount??0),transactionDate:String(r.TransactionDate??r.Date??'')})))}
  catch(e:any){setApiError(`Saved, but could not refresh costs: ${e.message}`)}
 }
 const removeRelation=async(id:string)=>{if((await confirmDialog('Delete this investor relation?')))try{await deleteResource('investor-relations',id,{notify:false});setRelations(old=>old.filter(r=>r.id!==id));showToast('Investor relation deleted successfully.')}catch(e:any){setApiError('');showToast(e.message||'Could not delete investor relation.','error')}}
 const removeCost=async(id:string)=>{if((await confirmDialog('Delete this cost record?')))try{await deleteResource('costs',id,{notify:false});setCosts(old=>old.filter(r=>r.id!==id));showToast('Cost deleted successfully.')}catch(e:any){setApiError('');showToast(e.message||'Could not delete cost.','error')}}
 const saveAttachment=()=>{if(!attachmentForm.title.trim()){showToast('Please enter a document title.','error');return}setAttachments(old=>[...old,{...attachmentForm,id:`${Date.now()}`}]);setModal(null);showToast('Attachment added successfully.')}
 const currencyTotal=costs.reduce((n,c)=>n+Number(c.amount||0),0); const percentageTotal=relations.reduce((n,r)=>n+Number(r.pl||0),0)
 const amountTotal=relations.reduce((n,r)=>n+Number(r.amount||0),0)
 const updateRelation=(k:keyof Relation,v:string|number)=>setForm(p=>({...p,[k]:v})); const updateCost=(k:keyof Cost,v:string|number)=>setCostForm(p=>({...p,[k]:v}))
 const buildingOptions=[...new Set([building,'South End','West End','North Tower'])]
 return <div className="page-stack">
 {apiError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Backend API: {apiError}</div>}
  <PageHeader title="Investor Relation" subtitle={`Manage building investments, costing, payments and supporting documents for ${building}.`} action={<button className="primary-btn" onClick={()=>openRelation()}><Plus size={16}/> Add Relation</button>}/>
  <section className="panel">
   <div className="panel-head"><div><h2>Portfolio context</h2><p>Organization and building these records belong to.</p></div><span className="badge blue"><Building2 size={11} style={{marginRight:4}}/>{building}</span></div>
   <div className="form-grid three" style={{marginTop:18}}><label className="field-wrap"><span>Organization</span><select value={organization} onChange={e=>setOrganization(e.target.value)}><option>Axiom</option><option>CityApp Holdings</option><option>Qatar Properties</option></select></label><label className="field-wrap"><span>Building</span><select value={building} onChange={e=>setBuilding(e.target.value)}>{buildingOptions.map(b=><option key={b}>{b}</option>)}</select></label></div>
  </section>
  <div className="tabs"><button className={tab==='relation'?'active':''} style={{display:'inline-flex',alignItems:'center',gap:6}} onClick={()=>setTab('relation')}><Users size={13}/> Investor Relation <span style={{opacity:.65}}>{relations.length}</span></button><button className={tab==='costing'?'active':''} style={{display:'inline-flex',alignItems:'center',gap:6}} onClick={()=>setTab('costing')}><Wallet size={13}/> Costing <span style={{opacity:.65}}>{costs.length}</span></button></div>
  {tab==='relation'?<>
   <section className="panel">
    <div className="panel-head" style={{marginBottom:14}}><div><h2>Investor investments</h2><p>Investment records linked to {building}.</p></div><div className="inline-actions"><label className="search" style={{width:250}}><Search size={15}/><input placeholder="Search investors..." value={search} onChange={e=>setSearch(e.target.value)}/></label><button className="primary-btn" onClick={()=>openRelation()}><Plus size={15}/> Add Relation</button></div></div>
    <TableWrap><TableHead><Th>No.</Th><Th>Name</Th><Th>ID</Th><Th>Status</Th><Th>Date</Th><Th>Investment Amount</Th><Th>Currency</Th><Th>PL %</Th><Th>Transaction Date</Th><Th>Actions</Th></TableHead><tbody>
     {filteredRelations.map((r,i)=><tr key={r.id}><td>{i+1}</td><td><b style={{color:'#293b57'}}>{r.name}</b></td><td><span className="pill">{r.investorId}</span></td><td><span className={statusBadge(r.status)}>{r.status}</span></td><td>{r.date||'—'}</td><td style={{textAlign:'right'}}>{Number(r.amount).toLocaleString('en-US')}</td><td>{r.currency}</td><td style={{textAlign:'right'}}>{r.pl}</td><td>{r.transactionDate||'—'}</td><td><div className="row-actions"><button title="View" onClick={()=>openRelation(r,true)}><Eye size={14}/></button><button title="Edit" onClick={()=>openRelation(r)}><Pencil size={14}/></button><button title="Payment details" onClick={()=>{setPaymentRow(r.id);setModal('payment')}}><Wallet size={14}/></button><button title="Delete" style={{color:'#d64545'}} onClick={()=>removeRelation(r.id)}><Trash2 size={14}/></button></div></td></tr>)}
     {filteredRelations.length===0&&<tr><td className="empty-row" colSpan={10}>No investor relation records found.</td></tr>}
    </tbody><tfoot><tr><td colSpan={4}></td><td><b>Total</b></td><td style={{textAlign:'right'}}><b>{amountTotal.toLocaleString('en-US')}</b></td><td><b>Total</b></td><td style={{textAlign:'right'}}><b>{percentageTotal}</b></td><td colSpan={2}></td></tr></tfoot></TableWrap>
    <Pagination total={filteredRelations.length}/>
    {percentageTotal!==100&&<div role="alert" style={{marginTop:14}} className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><span>!</span><div><b>Total percentage should be 100%</b><p className="m-0">Current allocation adds up to {percentageTotal}%. Update the investor percentages to reach 100%.</p></div></div>}
   </section>
   <section className="panel">
    <div className="panel-head" style={{marginBottom:14}}><div><h2>Supporting Documents</h2><p>Files associated with this investor relation.</p></div><button className="primary-btn" onClick={()=>{setAttachmentForm({id:'',type:'General Documents',title:'',file:''});setModal('attachment')}}><Upload size={15}/> Add Attachment</button></div>
    <TableWrap><TableHead><Th>No.</Th><Th>Type</Th><Th>Title</Th><Th>Attachments</Th><Th>Actions</Th></TableHead><tbody>
     {attachments.map((a,i)=><tr key={a.id}><td>{i+1}</td><td>{a.type}</td><td>{a.title}</td><td><button className="link" style={{display:'inline-flex',alignItems:'center',gap:6}} onClick={()=>showToast(`Selected attachment: ${a.file||a.title}`)}><FileText size={14}/>{a.file||'No file attached'}</button></td><td><div className="row-actions"><button title="View document" onClick={()=>showToast(`${a.title}${a.file?` · ${a.file}`:''}`)}><Eye size={14}/></button><button title="Delete document" style={{color:'#d64545'}} onClick={async()=>{if((await confirmDialog('Delete this attachment?'))){setAttachments(old=>old.filter(x=>x.id!==a.id));showToast('Attachment deleted successfully.')}}}><Trash2 size={14}/></button></div></td></tr>)}
     {attachments.length===0&&<tr><td className="empty-row" colSpan={5}>No supporting documents attached.</td></tr>}
    </tbody></TableWrap>
   </section>
  </>:<>
   <section className="panel">
    <div className="panel-head" style={{marginBottom:14}}><div><h2>Building costing</h2><p>Record costs and transaction dates for {building}.</p></div><div className="inline-actions"><label className="search" style={{width:250}}><Search size={15}/><input placeholder="Search costs..." value={search} onChange={e=>setSearch(e.target.value)}/></label><button className="primary-btn" onClick={()=>openCost()}><Plus size={15}/> Add Cost</button></div></div>
    <TableWrap><TableHead><Th>No.</Th><Th>Type</Th><Th>Date</Th><Th>Currency</Th><Th>Amount</Th><Th>Transaction Date</Th><Th>Actions</Th></TableHead><tbody>
     {filteredCosts.map((c,i)=><tr key={c.id}><td>{i+1}</td><td><b style={{color:'#293b57'}}>{c.type}</b></td><td>{c.date||'—'}</td><td>{c.currency}</td><td style={{textAlign:'right'}}>{Number(c.amount).toLocaleString('en-US')}</td><td>{c.transactionDate||'—'}</td><td><div className="row-actions"><button title="Edit" onClick={()=>openCost(c)}><Pencil size={14}/></button><button title="Payment details" onClick={()=>{setPaymentRow(c.id);setModal('payment')}}><Wallet size={14}/></button><button title="Delete" style={{color:'#d64545'}} onClick={()=>removeCost(c.id)}><Trash2 size={14}/></button></div></td></tr>)}
     {filteredCosts.length===0&&<tr><td className="empty-row" colSpan={7}>No cost records found.</td></tr>}
    </tbody><tfoot><tr><td colSpan={3}></td><td><b>Total</b></td><td style={{textAlign:'right'}}><b>{currencyTotal.toLocaleString('en-US')}</b></td><td colSpan={2}></td></tr></tfoot></TableWrap>
   </section>
   <section className="panel">
    <div className="panel-head" style={{marginBottom:14}}><div><h2>Supporting Documents</h2><p>Costing invoices and related attachments.</p></div><button className="primary-btn" onClick={()=>{setAttachmentForm({id:'',type:'Miscellaneous',title:'',file:''});setModal('attachment')}}><Upload size={15}/> Add Attachment</button></div>
    <TableWrap><TableHead><Th>No.</Th><Th>Type</Th><Th>Title</Th><Th>Attachments</Th><Th>Actions</Th></TableHead><tbody>
     {attachments.map((a,i)=><tr key={a.id}><td>{i+1}</td><td>{a.type}</td><td>{a.title}</td><td>{a.file||'—'}</td><td><div className="row-actions"><button title="View" onClick={()=>showToast(a.title)}><Eye size={14}/></button><button title="Delete" style={{color:'#d64545'}} onClick={async()=>{if((await confirmDialog('Delete this attachment?'))){setAttachments(old=>old.filter(x=>x.id!==a.id));showToast('Attachment deleted successfully.')}}}><Trash2 size={14}/></button></div></td></tr>)}
    </tbody></TableWrap>
   </section>
  </>}
  {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null)}}><div className="modal" role="dialog" aria-modal="true" style={{width:modal==='attachment'?'min(560px,100%)':'min(780px,100%)'}}>
   <div className="modal-head"><div><div className="eyebrow">CITYAPP · ASSETS</div><h2>{modal==='relation'?(viewOnly?'Investor relation details':editing?'Edit investor relation':'Add investor relation'):modal==='cost'?(editingCost?'Edit cost':'Add cost'):modal==='attachment'?'Add supporting document':'Pay Details'}</h2><p style={{margin:'5px 0 0',color:'#97a2b4',fontSize:10}}>{modal==='payment'?'Payment and settlement information':`Organization: ${organization} · Building: ${building}`}</p></div><button type="button" onClick={()=>setModal(null)} aria-label="Close"><X size={18}/></button></div>
   <div className="modal-body">
   {modal==='relation'&&<div className="form-grid three"><Field label="Investor name *"><input disabled={viewOnly} value={form.name} onChange={e=>updateRelation('name',e.target.value)} placeholder="Enter investor name"/></Field><Field label="Investor ID *"><input disabled={viewOnly} value={form.investorId} onChange={e=>updateRelation('investorId',e.target.value)} placeholder="e.g. PER0000001"/></Field><Field label="Status"><select disabled={viewOnly} value={form.status} onChange={e=>updateRelation('status',e.target.value)}><option>Active</option><option>Withdraw/Discontinued</option><option>Pending</option></select></Field><Field label="Investment date"><input disabled={viewOnly} type="date" value={toISO(form.date)} onChange={e=>updateRelation('date',fromISO(e.target.value))}/></Field><Field label="Investment amount"><input disabled={viewOnly} type="number" min="0" value={form.amount} onChange={e=>updateRelation('amount',Number(e.target.value))}/></Field><Field label="Currency"><select disabled={viewOnly} value={form.currency} onChange={e=>updateRelation('currency',e.target.value)}><option>QAR</option><option>EUR</option><option>USD</option><option>INR</option></select></Field><Field label="PL %"><input disabled={viewOnly} type="number" min="0" max="100" value={form.pl} onChange={e=>updateRelation('pl',Number(e.target.value))}/></Field><Field label="Transaction date"><input disabled={viewOnly} type="date" value={toISO(form.transactionDate)} onChange={e=>updateRelation('transactionDate',fromISO(e.target.value))}/></Field></div>}
   {modal==='cost'&&<div className="form-grid three"><Field label="Cost type *" wide><input value={costForm.type} onChange={e=>updateCost('type',e.target.value)} placeholder="e.g. Building Maintenance / Mechanical"/></Field><Field label="Date"><input type="date" value={toISO(costForm.date)} onChange={e=>updateCost('date',fromISO(e.target.value))}/></Field><Field label="Currency"><select value={costForm.currency} onChange={e=>updateCost('currency',e.target.value)}><option>QAR</option><option>EUR</option><option>USD</option><option>INR</option></select></Field><Field label="Amount"><input type="number" min="0" value={costForm.amount} onChange={e=>updateCost('amount',Number(e.target.value))}/></Field><Field label="Transaction date"><input type="date" value={toISO(costForm.transactionDate)} onChange={e=>updateCost('transactionDate',fromISO(e.target.value))}/></Field></div>}
   {modal==='attachment'&&<div className="form-grid three"><Field label="Type"><select value={attachmentForm.type} onChange={e=>setAttachmentForm(p=>({...p,type:e.target.value}))}><option>General Documents</option><option>Miscellaneous</option><option>Agreement</option><option>Invoice</option><option>Receipt</option></select></Field><Field label="Title *"><input value={attachmentForm.title} onChange={e=>setAttachmentForm(p=>({...p,title:e.target.value}))} placeholder="Document title"/></Field><div className="field-wrap wide"><span>Attachment</span><label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-blue-700"><Upload size={19}/><span><b>Choose a file</b><small>{attachmentForm.file||'PDF, DOC, XLS, PNG or JPG'}</small></span><input type="file" className="hidden" onChange={e=>setAttachmentForm(p=>({...p,file:e.target.files?.[0]?.name||''}))}/></label></div></div>}
   {modal==='payment'&&<div className="form-grid three"><Field label="Payment Method"><select><option>Bank Transfer</option><option>Cash</option><option>Cheque</option></select></Field><Field label="Item Type"><select><option>BNK000001</option><option>BNK000002</option></select></Field><Field label="Bank Details" wide><input defaultValue="BNK000001 - Faga-Meezan Pvt Ltd"/></Field><Field label="Debit/Credit" wide><input defaultValue="Settlement of investment amount from investor"/></Field><Field label="Settlement Amount"><input type="number" defaultValue={relations.find(r=>r.id===paymentRow)?.amount||costs.find(c=>c.id===paymentRow)?.amount||0}/></Field><Field label="Settlement Currency"><select defaultValue="EUR"><option>QAR</option><option>EUR</option><option>USD</option><option>INR</option></select></Field><Field label="Settlement Reason"><input placeholder="Enter settlement reason"/></Field><Field label="Settlement Reference"><input placeholder="Enter reference"/></Field><Field label="Settlement Comment" wide><textarea placeholder="Add comments"/></Field><Field label="Status"><select><option>Pending</option><option>Paid</option><option>Withdraw/Discontinued</option></select></Field><Field label="Paid Date"><input type="date"/></Field></div>}
   </div>
   <div className="modal-foot"><button type="button" className="secondary-btn" onClick={()=>setModal(null)}>{viewOnly?'Close':'Cancel'}</button>{!viewOnly&&modal!=='payment'&&<button type="button" className="primary-btn" onClick={modal==='relation'?saveRelation:modal==='cost'?saveCost:saveAttachment}>Save changes</button>}{modal==='payment'&&<button type="button" className="primary-btn" onClick={()=>setModal(null)}>Save payment</button>}</div>
  </div></div>}
 </div>
}
function Field({label,children,wide=false}:{label:string;children:React.ReactNode;wide?:boolean}){return <label className={`field-wrap${wide?' wide':''}`}><span>{label}</span>{children}</label>}
function toISO(v:string){if(!v)return '';if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;const p=v.split('/');return p.length===3?`${p[2]}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}`:''}
function fromISO(v:string){if(!v)return '';const [y,m,d]=v.split('-');return `${d}/${m}/${y}`}
export function InvestorRelationPage(_props: { query?: string; setQuery?: (v: string) => void } = {}){
 const [selectedBuilding,setSelectedBuilding]=useState<{id:string;name:string;type:string;category:string;status:string;electricity:string;water:string}|null>(null)
 const [buildingSearch,setBuildingSearch]=useState('')
 const [buildings,setBuildings]=useState<any[]>([{id:'BLD000001',name:'South End',type:'Residential',category:'Gated Community',status:'Active',electricity:'',water:''},{id:'BLD000002',name:'West End',type:'Commercial',category:'',status:'Active',electricity:'',water:''}]);
 useEffect(()=>{let live=true;listResource('buildings').then((rows:any[])=>{if(live&&rows.length)setBuildings(rows.map((b:any,i:number)=>({id:String(b.BuildingCode??b.BuildingID??i+1),name:String(b.BuildingName??b.Name??''),type:String(b.BuildingType??b.Type??''),category:String(b.Category??''),status:String(b.Status??'Active'),electricity:String(b.ElectricityNumber??''),water:String(b.WaterNumber??'')})))}).catch(()=>{});return()=>{live=false}},[])
 const visible=buildings.filter(b=>Object.values(b).join(' ').toLowerCase().includes(buildingSearch.toLowerCase()))
 if(selectedBuilding) return <div className="page-stack">
  <button className="back-btn" onClick={()=>setSelectedBuilding(null)}><ArrowLeft size={15}/> Back to Buildings</button>
  <InvestorRelationDetail buildingName={selectedBuilding.name}/>
 </div>
 return <div className="page-stack">
  <PageHeader title="Investor Relation" subtitle="Select a building to manage its investor relations, costing and documents."/>
  <section className="panel">
   <div className="panel-head" style={{marginBottom:14}}><div><h2>Buildings</h2><p>Click a building to open its investor relation workspace.</p></div><label className="search" style={{width:260}}><Search size={15}/><input placeholder="Search buildings..." value={buildingSearch} onChange={e=>setBuildingSearch(e.target.value)}/></label></div>
   <TableWrap><TableHead><Th>Building</Th><Th>Building Name</Th><Th>Building Type</Th><Th>Category</Th><Th>Category Name</Th><Th>Status</Th><Th>Electricity Number</Th><Th>Water Number</Th></TableHead><tbody>
    {visible.map(b=><tr key={b.id} onClick={()=>setSelectedBuilding(b)} style={{cursor:'pointer'}}><td><button className="link" onClick={e=>{e.stopPropagation();setSelectedBuilding(b)}}>{b.id}</button></td><td><b style={{color:'#293b57'}}>{b.name}</b></td><td>{b.type}</td><td>{b.category}</td><td>—</td><td><span className={b.status==='Active'?'badge green':'badge amber'}>{b.status}</span></td><td>{b.electricity||'—'}</td><td>{b.water||'—'}</td></tr>)}
    {visible.length===0&&<tr><td className="empty-row" colSpan={8}>No buildings found.</td></tr>}
   </tbody></TableWrap>
   <Pagination total={visible.length}/>
  </section>
 </div>
}
export default InvestorRelationPage
