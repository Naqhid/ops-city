import React, { useState, useMemo, useEffect, useRef } from 'react'
import { setTopbarSubtitle, clearTopbarSubtitle, useTopbarSubtitle } from './lib/topbarSubtitle'
import { Search, ChevronUp, ChevronDown, ChevronsUpDown, Loader2 } from 'lucide-react'

// Every page shows its description in the top bar under the breadcrumb (Buildings theme). Pass inTopbar={false} to keep it in the page.
export function PageHeader({ title, subtitle, action, inTopbar = true }: { title:string; subtitle?:string; action?:React.ReactNode; inTopbar?:boolean }) {
  const owner = useMemo(() => Symbol(title), [])
  useEffect(() => {
    if (inTopbar && subtitle) setTopbarSubtitle(owner, subtitle); else clearTopbarSubtitle(owner)
  }, [owner, inTopbar, subtitle])
  useEffect(() => () => clearTopbarSubtitle(owner), [owner])
  if (inTopbar) return action ? <div className="page-header">{action}</div> : null
  return <div className="page-header"><div><h1 className="sr-only">{title}</h1>{subtitle&&<p className="page-subtitle">{subtitle}</p>}</div>{action}</div> }

/** Rendered once in the top bar, under the breadcrumb. Starts exactly under the current-page crumb. */
export function TopbarSubtitle() {
  const text = useTopbarSubtitle()
  const ref = useRef<HTMLParagraphElement>(null)
  const [indent, setIndent] = useState(0)
  useEffect(() => {
    // Measure against the top-bar title area that holds both the breadcrumb and this subtitle.
    const box = ref.current?.closest<HTMLElement>('.topbar-title')
    const slot = ref.current?.parentElement
    if (!box || !slot) return
    const measure = () => {
      const crumb = box.querySelector<HTMLElement>('[aria-current="page"]')
      setIndent(crumb ? Math.max(0, Math.round(crumb.getBoundingClientRect().left - slot.getBoundingClientRect().left)) : 0)
    }
    measure()
    const resize = new ResizeObserver(measure); resize.observe(box)
    const mutation = new MutationObserver(measure); mutation.observe(box, { childList: true, subtree: true, characterData: true })
    return () => { resize.disconnect(); mutation.disconnect() }
  }, [text])
  return text ? <p ref={ref} className="topbar-subtitle" style={{ '--crumb-indent': `${indent}px` } as React.CSSProperties}>{text}</p> : <span ref={ref} hidden />
}
export function Toolbar({ query, setQuery, count=25 }: { query:string; setQuery:(v:string)=>void; count?:number }) { return <div className="toolbar"><label>Show <select defaultValue={String(count)}><option>10</option><option>25</option><option>50</option><option>100</option></select> entries</label><div className="search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search records..."/></div></div> }
export function TableWrap({children}:{children:React.ReactNode}){return <div className="table-scroll"><table>{children}</table></div>}
export function TableHead({children}:{children:React.ReactNode}){return <thead><tr>{children}</tr></thead>}
export function Th({children}:{children:React.ReactNode}){return <th>{children}<span>↕</span></th>}
export function Pagination({total=2}:{total?:number}){return <div className="pagination"><span>Showing 1 to {total} of {total} entries</span><div><button>Previous</button><button className="current">1</button><button>Next</button></div></div>}
export function Status({children='Active'}:{children?:React.ReactNode}){return <span className="status"><i/>{children}</span>}

export function PageLoader() {
  return (
    <div className="page-loader">
      <Loader2 size={32} className="animate-spin" />
      <p>Loading...</p>
    </div>
  );
}

export function Field({label,value,onChange,type='text',required,textarea,placeholder,options}:{label:string;value?:string;onChange?:(v:string)=>void;type?:string;required?:boolean;textarea?:boolean;placeholder?:string;options?:string[]}){
 return <label className="field"><span>{required&&<i>*</i>}{label}</span>{
  textarea
   ? <textarea defaultValue={value} placeholder={placeholder}/>
   : type==='select'
    ? <select value={value||''} onChange={e=>onChange?.(e.target.value)}>{placeholder&&<option value="">{placeholder}</option>}{(options||(value?[value]:[])).map(o=><option key={o} value={o}>{o}</option>)}</select>
    : <input type={type} defaultValue={value} placeholder={placeholder}/>
 }</label>
}

export function FormCard({title,icon,children}:{title:string;icon?:React.ReactNode;children:React.ReactNode}){
 return <section className="form-card"><header>{icon&&<span className="form-card-icon">{icon}</span>}<h3>{title}</h3></header><div className="form-card-body">{children}</div></section>
}

type Column<T> = {
  key: keyof T | string;
  label: string;
  sortable?: boolean;
  render?: (value: any, row: T) => React.ReactNode;
}

type DataTableProps<T> = {
  data: T[];
  columns: Column<T>[];
  searchable?: boolean;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
}

export function DataTable<T extends Record<string, any>>({
  data,
  columns,
  searchable = true,
  pageSize = 10,
  onPageSizeChange,
  onRowClick,
  emptyMessage = 'No records found'
}: DataTableProps<T>) {
  const [sortColumn, setSortColumn] = useState<string>('');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // Reset to page 1 when data or pageSize changes
  React.useEffect(() => { setCurrentPage(1) }, [data.length, pageSize]);

  const filteredAndSortedData = useMemo(() => {
    let result = [...data];
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(row =>
        columns.some(col => {
          const value = row[col.key as keyof T];
          return String(value).toLowerCase().includes(query);
        })
      );
    }
    if (sortColumn) {
      result.sort((a, b) => {
        const aVal = a[sortColumn as keyof T];
        const bVal = b[sortColumn as keyof T];
        if (aVal === bVal) return 0;
        const comparison = aVal < bVal ? -1 : 1;
        return sortDirection === 'asc' ? comparison : -comparison;
      });
    }
    return result;
  }, [data, searchQuery, sortColumn, sortDirection, columns]);

  const totalRows = filteredAndSortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedData = filteredAndSortedData.slice(startIndex, startIndex + pageSize);
  const startEntry = totalRows === 0 ? 0 : startIndex + 1;
  const endEntry = Math.min(startIndex + pageSize, totalRows);

  const handleSort = (columnKey: string) => {
    if (sortColumn === columnKey) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(columnKey);
      setSortDirection('asc');
    }
  };

  const getSortIcon = (columnKey: string) => {
    if (sortColumn !== columnKey) return <ChevronsUpDown size={14} className="ml-1 text-slate-400" />;
    return sortDirection === 'asc'
      ? <ChevronUp size={14} className="ml-1 text-slate-600" />
      : <ChevronDown size={14} className="ml-1 text-slate-600" />;
  };

  // Build page number list (max 5 visible)
  const pageNumbers = Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
    if (totalPages <= 5) return i + 1;
    if (safePage <= 3) return i + 1;
    if (safePage >= totalPages - 2) return totalPages - 4 + i;
    return safePage - 2 + i;
  });

  return (
    <div className="data-table-container">
      {searchable && (
        <div className="data-table-toolbar">
          <div className="search-wrapper">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              className="search-input"
            />
          </div>
        </div>
      )}

      <div className="data-table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map(col => (
                <th
                  key={String(col.key)}
                  onClick={() => col.sortable !== false && handleSort(String(col.key))}
                  className={col.sortable !== false ? 'sortable' : ''}
                >
                  <div className="th-content">
                    {col.label}
                    {col.sortable !== false && getSortIcon(String(col.key))}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginatedData.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="empty-state">{emptyMessage}</td>
              </tr>
            ) : (
              paginatedData.map((row, idx) => (
                <tr key={idx} onClick={() => onRowClick?.(row)} className={onRowClick ? 'clickable' : ''}>
                  {columns.map(col => (
                    <td key={String(col.key)}>
                      {col.render ? col.render(row[col.key as keyof T], row) : String(row[col.key as keyof T] ?? '')}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Unified footer: entries info + page buttons + rows-per-page */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 14, fontSize: 13, color: '#6b7280' }}>
        <span style={{ whiteSpace: 'nowrap' }}>
          Showing {startEntry} to {endEntry} of {totalRows} entries
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <button
            className="pagination-btn"
            disabled={safePage === 1}
            onClick={() => setCurrentPage(1)}
            style={paginBtnStyle(false)}
          >«</button>
          <button
            className="pagination-btn"
            disabled={safePage === 1}
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            style={paginBtnStyle(false)}
          >‹ Prev</button>
          {pageNumbers.map(p => (
            <button
              key={p}
              className="pagination-btn"
              onClick={() => setCurrentPage(p)}
              style={paginBtnStyle(p === safePage)}
            >{p}</button>
          ))}
          <button
            className="pagination-btn"
            disabled={safePage === totalPages}
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            style={paginBtnStyle(false)}
          >Next ›</button>
          <button
            className="pagination-btn"
            disabled={safePage === totalPages}
            onClick={() => setCurrentPage(totalPages)}
            style={paginBtnStyle(false)}
          >»</button>
        </div>

        {onPageSizeChange && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500, whiteSpace: 'nowrap' }}>
            Rows per page:
            <select
              value={pageSize}
              onChange={e => { onPageSizeChange(Number(e.target.value)); setCurrentPage(1); }}
              style={{ padding: '4px 8px', border: '1px solid #cfd8e6', borderRadius: 6, fontSize: 13 }}
            >
              {[5, 10, 15, 20].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

function paginBtnStyle(active: boolean): React.CSSProperties {
  return {
    minWidth: 32, height: 32, padding: '0 8px', border: '1px solid #e2e8f0',
    borderRadius: 6, fontSize: 13, fontWeight: active ? 700 : 400, cursor: 'pointer',
    background: active ? '#2563eb' : '#fff', color: active ? '#fff' : '#374151',
    transition: '.15s',
  };
}
