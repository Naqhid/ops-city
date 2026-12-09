import { ChevronRight } from 'lucide-react'

export type Crumb = { label: string; onClick?: () => void }

/** Reusable breadcrumb trail. The last item is the current page; earlier items link if they have onClick. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return <nav className="breadcrumb" aria-label="Breadcrumb">
    {items.map((item, i) => {
      const last = i === items.length - 1
      return <span className="crumb" key={`${item.label}-${i}`}>
        {i > 0 && <ChevronRight size={15} className="crumb-sep" aria-hidden="true" />}
        {last
          ? <strong aria-current="page">{item.label}</strong>
          : item.onClick
            ? <button type="button" className="crumb-link" onClick={item.onClick}>{item.label}</button>
            : <span className="crumb-text">{item.label}</span>}
      </span>
    })}
  </nav>
}

/** Menu group each page belongs to (shown as a non-clickable crumb). */
const GROUP_OF: Record<string, string> = {
  investors: 'Assets', 'investor-form': 'Assets', agreements: 'Assets', 'agreement-editor': 'Assets', buildings: 'Assets', 'building-form': 'Assets', 'investor-relation': 'Assets',
  tenants: 'Tenant Maintenance', 'tenant-new': 'Tenant Maintenance',
  'building-rents': 'Expenses', 'building-expenses': 'Expenses',
  sources: 'Financials', banks: 'Financials', financial: 'Financials', invoices: 'Financials',
  'reports-full': 'Reports', available: 'Reports', 'building-cost': 'Reports', owners: 'Reports', investments: 'Reports', notifications: 'Reports',
  'master-organizations': 'Master Setup', 'master-roles': 'Master Setup', 'master-users': 'Master Setup', 'org-new': 'Master Setup', 'org-edit': 'Master Setup', 'org-profile': 'Master Setup',
}

/** Detail pages that sit under a list page (that list page becomes a clickable crumb). */
const PARENT_OF: Record<string, string> = {
  'investor-form': 'investors', 'agreement-editor': 'agreements', 'building-form': 'buildings',
  'org-new': 'master-organizations', 'org-edit': 'master-organizations', 'org-profile': 'master-organizations',
}

/** Builds CityApp > Group > Parent list page > Current page for any page key. */
export function buildCrumbs(page: string, titles: Record<string, string>, navigate: (page: string) => void): Crumb[] {
  const crumbs: Crumb[] = [{ label: 'CityApp', onClick: page === 'dashboard' ? undefined : () => navigate('dashboard') }]
  if (page === 'dashboard') return crumbs
  const group = GROUP_OF[page]
  if (group) crumbs.push({ label: group })
  const parent = PARENT_OF[page]
  if (parent) crumbs.push({ label: titles[parent] ?? parent, onClick: () => navigate(parent) })
  crumbs.push({ label: titles[page] ?? page })
  return crumbs
}
