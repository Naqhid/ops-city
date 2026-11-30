import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Search, X, Bell, Building2, ChevronDown, ChevronRight, LayoutDashboard, Menu, Settings, Users, ReceiptText, WalletCards, BarChart3, Zap, LogOut, LockKeyhole, FileText } from 'lucide-react'
import './styles.css'
import { Page, NavGroup, Investor } from './types'
import { apiRequest, listResource, updateResource, UNAUTHORIZED_EVENT } from './lib/api'
import { Dashboard } from './pages/Dashboard'
import { InvestorsPage } from './pages/InvestorsPage'
import { InvestorForm } from './pages/InvestorForm'
import { AgreementsPage } from './pages/AgreementsPage'
import { AgreementEditor } from './pages/AgreementEditor'
import { BuildingsPage } from './pages/BuildingsPage'
import { BuildingForm } from './pages/BuildingForm'
import { InvestorRelationPage } from './pages/InvestorRelationPage'
import TenantsPage from './pages/TenantsPage'
import { BuildingRentsPage } from './pages/BuildingRentsPage'
import { BuildingExpensesPage } from './pages/BuildingExpensesPage'
import { SourcesPage, SourceModal, ConfirmModal } from './pages/SourcesPage'
import BankDetailsPage from './pages/BankDetailsPage'
import FinancialPage from './pages/FinancialPage'
import { AvailablePage } from './pages/AvailableBuildingsPage'
import { BuildingCostPage } from './pages/BuildingCostPage'
import { OwnersPage } from './pages/OwnersPage'
import { InvestmentsPage } from './pages/InvestmentsPage'
import { OrganizationsPage, RolesPage, UsersPage, AuthUser } from './pages/MasterSetupPages'
import { NotificationsPage, NotificationsPanel } from './pages/NotificationsPanel'
import { OrganizationProfile } from './pages/OrganizationProfile'
import ReportsFullPage from './pages/ReportsFullPage'
import { PermissionDenied } from './pages/PermissionDenied'
import InvoicesPage from './pages/InvoicesPage'
import TenantStepperForm from './pages/TenantStepperForm'

const BASE='/ops-city'
const routeMap:Record<Page,string>={dashboard:'/',investors:'/investors','investor-form':'/investors/new',agreements:'/agreements','agreement-editor':'/agreements/editor',buildings:'/buildings','building-form':'/buildings/new','investor-relation':'/investor-relation',tenants:'/tenants','tenant-new':'/tenants/new','building-rents':'/building-rents','building-expenses':'/building-expenses',sources:'/sources',banks:'/banks',financial:'/financial',available:'/reports/available-buildings','building-cost':'/reports/building-cost',owners:'/reports/owners',investments:'/reports/investments','master-organizations':'/master/organizations','master-roles':'/master/roles','master-users':'/master/users','org-profile':'/master/organizations/profile','notifications':'/notifications','reports-full':'/reports','invoices':'/invoices'}
function pathToPage(path:string):Page{const clean=(path.replace(/\/$/,'')||'/');const entry=Object.entries(routeMap).find(([,v])=>v===clean);return (entry?.[0] as Page)||'dashboard'}
function currentPage(){const pathname=window.location.pathname;const relative=pathname.startsWith(BASE)?pathname.slice(BASE.length)||'/':pathname; if(relative==='/investors/new'||relative.startsWith('/investors/edit/')) return 'investor-form'; return pathToPage(relative)}
function currentInvestorId(){const pathname=window.location.pathname;const prefix=`${BASE}/investors/edit/`;return pathname.startsWith(prefix)?decodeURIComponent(pathname.slice(prefix.length)):''}
function pagePath(page:Page){return `${BASE}${routeMap[page]==='/'?'/':routeMap[page]}`}


const TOKEN_KEY = 'cityapp_token'
const USER_KEY = 'cityapp_user'

function LoginPage({ onLogin }: { onLogin:(token:string,user:AuthUser)=>void }) {
 const [identity,setIdentity]=useState('')
 const [password,setPassword]=useState('')
 const [loading,setLoading]=useState(false)
 const [error,setError]=useState('')
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setError('');setLoading(true);try{
   const result=await apiRequest<{token:string;user:AuthUser}>('/auth/login',{method:'POST',body:JSON.stringify({email:identity,password})})
   onLogin(result.token,result.user)
 }catch(err){setError(err instanceof Error?err.message:'Unable to sign in. Check your connection and try again.')}finally{setLoading(false)}}
 return <div className="login-screen"><div className="login-visual"><div className="login-brand"><span className="login-brand-icon"><Building2 size={24}/></span><span><b>CITYAPP</b><small>PROPERTY MANAGEMENT</small><small className="login-company">BY WIREMELTS TECHNOLOGIES</small></span></div><div className="login-hero"><span className="login-kicker">PROPERTY OPERATIONS PLATFORM</span><h1>Every property.<br/><em>One clear view.</em></h1><p>Manage buildings, tenants, agreements and financial operations in one secure workspace.</p><div className="login-feature"><span><Building2 size={17}/></span><div><b>Property operations</b><small>Keep your portfolio organized</small></div></div><div className="login-feature"><span><LockKeyhole size={17}/></span><div><b>Secure access</b><small>Sign in with your CityApp account</small></div></div></div><div className="login-footer">CITYAPP · PROPERTY MANAGEMENT SUITE</div></div><div className="login-form-side"><form className="login-card" onSubmit={submit}><div className="login-mobile-brand"><span className="login-brand-icon"><Building2 size={22}/></span><b>CITYAPP</b></div><div className="login-overline">WELCOME BACK</div><h2>Sign in to CityApp</h2><p className="login-intro">Enter your account details to continue.</p>{error&&<div className="login-error" role="alert">{error}</div>}<label className="login-label">Email or username<input autoFocus autoComplete="username" value={identity} onChange={e=>setIdentity(e.target.value)} placeholder="Enter email or username" required/></label><label className="login-label">Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" required/></label><button className="login-submit" disabled={loading}>{loading?'Signing in…':'Sign in'}<ChevronRight size={17}/></button><div className="login-secure"><LockKeyhole size={13}/> Your session is protected with secure authentication.</div></form><div className="login-copyright">© 2026 Wiremelts Technologies · CityApp. All rights reserved.</div></div></div>
}

function AppGate(){
 const [token,setToken]=useState(()=>localStorage.getItem(TOKEN_KEY)||'')
 const [user,setUser]=useState<AuthUser|null>(()=>{try{return JSON.parse(localStorage.getItem(USER_KEY)||'null')}catch{return null}})
 const [sessionError,setSessionError]=useState('')
 const login=(nextToken:string,nextUser:AuthUser)=>{localStorage.setItem(TOKEN_KEY,nextToken);localStorage.setItem(USER_KEY,JSON.stringify(nextUser));setToken(nextToken);setUser(nextUser);setSessionError('')}
 const logout=()=>{localStorage.removeItem(TOKEN_KEY);localStorage.removeItem(USER_KEY);setToken('');setUser(null);setSessionError('');window.history.replaceState({},'',`${BASE}/login`)}
 useEffect(()=>{const onUnauthorized=()=>logout();window.addEventListener(UNAUTHORIZED_EVENT,onUnauthorized);if(token){apiRequest<{user:AuthUser}>('/auth/me').then(result=>{setUser(result.user);localStorage.setItem(USER_KEY,JSON.stringify(result.user));setSessionError('')}).catch(error=>{if(localStorage.getItem(TOKEN_KEY))setSessionError(error instanceof Error?error.message:'Could not refresh account access')})}return()=>window.removeEventListener(UNAUTHORIZED_EVENT,onUnauthorized)},[token])
 if(sessionError)return <div role="alert" style={{padding:32,maxWidth:560,margin:'12vh auto',background:'#fff',borderRadius:12,boxShadow:'0 12px 40px #0002'}}><h2>Could not load your account access</h2><p>{sessionError}</p><button className="primary-btn" onClick={()=>{setSessionError('');apiRequest<{user:AuthUser}>('/auth/me').then(result=>{setUser(result.user);localStorage.setItem(USER_KEY,JSON.stringify(result.user))}).catch(error=>setSessionError(error instanceof Error?error.message:'Could not refresh account access'))}}>Retry</button> <button className="secondary-btn" onClick={logout}>Sign out</button></div>
 if(!token)return <LoginPage onLogin={login}/>
 return <App currentUser={user} onLogout={logout}/>
}

function App({currentUser,onLogout}:{currentUser:AuthUser|null;onLogout:()=>void}){
 const [page,setPage]=useState<Page>(currentPage); const [selectedInvestorId,setSelectedInvestorId]=useState(currentInvestorId()); const [collapsed,setCollapsed]=useState(false); const [mobileOpen,setMobileOpen]=useState(false); const [open,setOpen]=useState<Record<NavGroup,boolean>>({assets:true,tenant:false,expenses:false,financials:false,reports:false,master:false}); const [query,setQuery]=useState(''); const [selectedAgreement,setSelectedAgreement]=useState('Building Agreement'); const [modal,setModal]=useState<'source'|'delete'|null>(null); const [editingSource,setEditingSource]=useState({code:'NEW',description:'',status:'Active',date:'05-10-2026'})
 const [selectedOrgId,setSelectedOrgId]=useState<number|null>(null); const [orgEditRequest,setOrgEditRequest]=useState<any>(null); const [newBuildingOrganization,setNewBuildingOrganization]=useState('')
 const hasPermission=(permission:string)=>!!currentUser?.permissions?.some(value=>value==='*'||value===permission)
 useEffect(()=>{const onPop=()=>{setPage(currentPage());setSelectedInvestorId(currentInvestorId())};window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop)},[])
 const navigate=(next:Page)=>{const nextPath=pagePath(next);if(window.location.pathname!==nextPath)window.history.pushState({page:next},'',nextPath);setPage(next);setQuery('');setMobileOpen(false)}
 const nav=(p:Page)=>()=>navigate(p); const openInvestorForm=(id?:string)=>{const path=id?`${BASE}/investors/edit/${encodeURIComponent(id)}`:`${BASE}/investors/new`; if(window.location.pathname!==path) window.history.pushState({page:'investor-form',id},'',path); setSelectedInvestorId(id||''); setPage('investor-form'); setQuery(''); setMobileOpen(false)}; const toggle=(key:NavGroup)=>setOpen(v=>({...v,[key]:!v[key]}))
 const openOrgProfile=(orgId:number)=>{setSelectedOrgId(orgId);navigate('org-profile')}; const editOrganization=(org:any)=>{setOrgEditRequest(org);navigate('master-organizations')}; const createBuildingForOrg=(org:any)=>{setNewBuildingOrganization(org.Name);navigate('building-form')}
 const title=useMemo(()=>({dashboard:'Dashboard',investors:'Investors & Owners','investor-form':selectedInvestorId?'Edit Investor / Owner':'Create Investor / Owner',agreements:'Contract Agreements','agreement-editor':'Agreement Template',buildings:'Manage Buildings','building-form':'Building Details','investor-relation':'Investor Relation',tenants:'Tenants and Rentals','tenant-new':'Create New Tenant','building-rents':'Building Rents','building-expenses':'Building Expense',sources:'Credit / Debit Sources',banks:'Bank Details',financial:'Financial',available:'Available Buildings','building-cost':'Building Total Cost',owners:"Owner's Buildings",investments:"Investor's Investment",'master-organizations':'Manage Organizations','master-roles':'Manage Roles','master-users':'Manage Users','org-profile':'Organization Profile','notifications':'Notifications','reports-full':'Reports','invoices':'Invoices & Receipts'} as Record<Page,string>)[page],[page,selectedInvestorId])
 return <div className="app-shell"><Sidebar collapsed={collapsed} mobileOpen={mobileOpen} open={open} toggle={toggle} page={page} nav={nav} user={currentUser}/>{mobileOpen&&<div className="sidebar-backdrop" onClick={()=>setMobileOpen(false)}/>}<div className={`main-shell ${collapsed?'sidebar-collapsed':''}`}><header className="topbar"><div className="topbar-left"><button className="icon-button" onClick={()=>{if(window.matchMedia('(max-width:760px)').matches)setMobileOpen(v=>!v);else setCollapsed(v=>!v)}}><Menu size={21}/></button><div className="breadcrumb"><span>CityApp</span><ChevronRight size={14}/><strong>{title}</strong></div></div><div className="top-actions"><NotificationsPanel hasPermission={hasPermission}/><button className="icon-button"><Settings size={18}/></button><div className="user-chip"><div className="avatar">{(currentUser?.name||currentUser?.username||'U').split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase()}</div><div className="user-chip-text"><b>{currentUser?.name||currentUser?.username||'User'}</b><small>{currentUser?.organizationName||currentUser?.role||'User'}</small></div><button className="logout-button" onClick={onLogout} title="Sign out" aria-label="Sign out"><LogOut size={16}/><span>Logout</span></button></div></div></header><main className="content">
 {page==='dashboard'&&<Dashboard onNavigate={navigate} userName={currentUser?.name||currentUser?.username||undefined}/>}
 {page==='investors'&&<InvestorsPage query={query} setQuery={setQuery} onCreate={()=>openInvestorForm()} onEdit={openInvestorForm}/>}
 {page==='investor-form'&&<InvestorForm value={selectedInvestorId} onBack={nav('investors')} onSave={()=>navigate('investors')}/>}
 {page==='agreements'&&<AgreementsPage onDraft={name=>{setSelectedAgreement(name);navigate('agreement-editor')}}/>}
 {page==='agreement-editor'&&<AgreementEditor name={selectedAgreement} onBack={nav('agreements')}/>}
 {page==='buildings'&&<BuildingsPage query={query} setQuery={setQuery} onCreate={()=>navigate('building-form')} onEdit={()=>navigate('building-form')}/>}
 {page==='building-form'&&<BuildingForm onBack={nav('buildings')} initialOrganization={newBuildingOrganization}/>}
 {page==='investor-relation'&&<InvestorRelationPage query={query} setQuery={setQuery}/>}
 {page==='tenants'&&<TenantsPage query={query} setQuery={setQuery} onNewTenant={()=>navigate('tenant-new')}/>}
 {page==='tenant-new'&&(hasPermission('tenants.create')||hasPermission('tenants.edit')||currentUser?.role==='Super Administrator'?<TenantStepperForm onCancel={()=>navigate('tenants')} onComplete={()=>navigate('tenants')}/>:<PermissionDenied page="Create New Tenant" onBack={nav('tenants')}/>)}
 {page==='invoices'&&<InvoicesPage hasPermission={hasPermission}/>}
 {page==='building-rents'&&<BuildingRentsPage query={query} setQuery={setQuery}/>}
 {page==='building-expenses'&&<BuildingExpensesPage query={query} setQuery={setQuery}/>}
 {page==='sources'&&<SourcesPage onEdit={r=>{setEditingSource(r);setModal('source')}} onAdd={()=>{setEditingSource({code:'NEW',description:'',status:'Active',date:'05-10-2026'});setModal('source')}}/>}
 {page==='banks'&&<BankDetailsPage/>}
 {page==='financial'&&<FinancialPage/>}
 {page==='available'&&<AvailablePage/>}
 {page==='building-cost'&&<BuildingCostPage/>}
 {page==='owners'&&<OwnersPage/>}
 {page==='investments'&&<InvestmentsPage/>}
 {page==='master-organizations'&&(hasPermission('organizations.view')?<OrganizationsPage currentUser={currentUser} onViewProfile={openOrgProfile} editRequested={orgEditRequest} onEditRequestHandled={()=>setOrgEditRequest(null)}/>:<PermissionDenied page="Manage Organizations" onBack={nav('dashboard')}/>)}
 {page==='master-roles'&&(hasPermission('roles.view')?<RolesPage currentUser={currentUser}/>:<PermissionDenied page="Manage Roles" onBack={nav('dashboard')}/>)}
 {page==='master-users'&&(hasPermission('users.view')?<UsersPage currentUser={currentUser}/>:<PermissionDenied page="Manage Users" onBack={nav('dashboard')}/>)}
 {page==='org-profile'&&selectedOrgId&&<OrganizationProfile orgId={selectedOrgId} currentUser={currentUser} onBack={nav('master-organizations')} onEdit={editOrganization} onCreateBuilding={createBuildingForOrg}/>}
 {page==='reports-full'&&(hasPermission('reports.view')?<ReportsFullPage currentUser={currentUser}/>:<PermissionDenied page="Reports" onBack={nav('dashboard')}/>)}
 {page==='notifications'&&(hasPermission('notifications.view')?<NotificationsPage hasPermission={hasPermission} onBack={nav('dashboard')}/>:<PermissionDenied page="Notifications" onBack={nav('dashboard')}/>)}
 </main><footer>© 2026 Wiremelts Technologies · CityApp Property Management Suite</footer></div> {modal==='source'&&<SourceModal value={editingSource} onClose={()=>setModal(null)} onSave={async description=>{try{const id=Number((editingSource as any).id);if(id)await updateResource('sources',id,{Description:description});setModal(null);window.location.reload()}catch(error){alert(error instanceof Error?error.message:'Could not update source')}}}/>} {modal==='delete'&&<ConfirmModal onClose={()=>setModal(null)}/>}<button className="support-fab"><Zap size={17}/></button></div>
}

function Sidebar({collapsed,mobileOpen,open,toggle,page,nav,user}:{collapsed:boolean;mobileOpen:boolean;open:Record<NavGroup,boolean>;toggle:(k:NavGroup)=>void;page:Page;nav:(p:Page)=>()=>void;user:AuthUser|null}){const hasPermission=(permission:string)=>!!user?.permissions?.some(value=>value==='*'||value===permission);const masterItems:[string,Page][]=[...(hasPermission('organizations.view')?[['Organizations','master-organizations'] as [string,Page]]:[]),...(hasPermission('roles.view')?[['Roles','master-roles'] as [string,Page]]:[]),...(hasPermission('users.view')?[['Users','master-users'] as [string,Page]]:[])];const canManage=masterItems.length>0;const reportItems:[string,Page][]=[...(hasPermission('reports.view')?[['All Reports','reports-full'] as [string,Page]]:[]),['Available Building','available' as Page],['Building Total Cost','building-cost' as Page],["Owner's Building",'owners' as Page],["Investor's Investment",'investments' as Page],...(hasPermission('notifications.view')?[['Notifications','notifications'] as [string,Page]]:[])];const [menuQuery,setMenuQuery]=useState('');const term=menuQuery.trim().toLowerCase();const searching=!collapsed&&term!=='';const group=(key:NavGroup,label:string,icon:React.ReactNode,allItems:[string,Page][])=>{const groupMatch=searching&&label.toLowerCase().includes(term);const items=searching&&!groupMatch?allItems.filter(([l])=>l.toLowerCase().includes(term)):allItems;if(searching&&!items.length)return null;const expanded=searching||open[key];return <div className="nav-group"><button className={`nav-row ${allItems.some(([,p])=>p===page)?'group-active':''}`} onClick={()=>toggle(key)}><span className="nav-main"><span className="nav-icon">{icon}</span>{!collapsed&&<span>{label}</span>}</span>{!collapsed&&(expanded?<ChevronDown size={15}/>:<ChevronRight size={15}/>)}</button>{!collapsed&&expanded&&<div className="subnav">{items.map(([label,p])=><button key={p} onClick={nav(p)} className={`subnav-row ${page===p?'active':''}`}>{label}</button>)}</div>}</div>};const showDashboard=!searching||'dashboard'.includes(term);const anyMatch=!searching||showDashboard||[['Assets','Investors & Owners','Contract Agreements','Manage Building','Investor Relation'],['Tenant Maintenance','Tenants & Rentals'],['Expenses','Building Rents','Building Expense'],['Financials','Credit/Debit Sources','Bank Details','Financial'],['Reports','Available Building','Building Total Cost',"Owner's Building","Investor's Investment"],...(canManage?[['Master Setup',...masterItems.map(([label])=>label)]]:[])].some(g=>g.some(l=>l.toLowerCase().includes(term)));return <aside className={`sidebar ${collapsed?'collapsed':''} ${mobileOpen?'mobile-open':''}`}><div className="brand"><div className="brand-mark"><Building2 size={21}/></div>{!collapsed&&<div><div className="brand-name">CITYAPP</div><div className="brand-sub">PROPERTY MANAGEMENT</div></div>}</div>{!collapsed&&<div className="nav-search"><Search size={15}/><input type="search" value={menuQuery} onChange={e=>setMenuQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setMenuQuery('')}} placeholder="Search menu…" aria-label="Search menu"/>{menuQuery&&<button type="button" aria-label="Clear menu search" onClick={()=>setMenuQuery('')}><X size={14}/></button>}</div>}<nav className="sidebar-nav">{showDashboard&&<button className={`nav-row ${page==='dashboard'?'active':''}`} onClick={nav('dashboard')}><span className="nav-main"><span className="nav-icon"><LayoutDashboard size={18}/></span>{!collapsed&&<span>Dashboard</span>}</span>{!collapsed&&<ChevronRight size={15}/>}</button>}{!anyMatch&&<div className="nav-empty">No menu items found</div>}{group('assets','Assets',<Building2 size={18}/>,[['Investors & Owners','investors'],['Contract Agreements','agreements'],['Manage Building','buildings'],['Investor Relation','investor-relation']])}{group('tenant','Tenant Maintenance',<Users size={18}/>,[['Tenants & Rentals','tenants'],['Create Tenant','tenant-new']])}{group('expenses','Expenses',<ReceiptText size={18}/>,[['Building Rents','building-rents'],['Building Expense','building-expenses']])}{group('financials','Financials',<WalletCards size={18}/>,[['Credit/Debit Sources','sources'],['Bank Details','banks'],['Financial','financial'],['Invoices & Receipts','invoices']])}{group('reports','Reports',<BarChart3 size={18}/>,reportItems)}{canManage&&group('master','Master Setup',<Settings size={18}/>,masterItems)}</nav>{!collapsed}</aside>}

createRoot(document.getElementById('root')!).render(<React.StrictMode><AppGate/></React.StrictMode>)
