/**
 * App-wide searchable dropdowns.
 *
 * Every single-choice <select> keeps rendering and styling as before, but instead of the
 * browser's native list it opens a popup with a search box. The choice is written back to
 * the real <select> and a bubbling "change" event is dispatched, so React onChange handlers
 * work unchanged. Options are read from the DOM each time the popup opens, so dynamic lists
 * are always current.
 *
 * Skipped: disabled selects, multi-selects, list boxes (size > 1), selects marked
 * data-native, and touch-only devices (their native pickers are already searchable/usable).
 */

type Item = { value: string; label: string; disabled: boolean; group?: string; index: number }

let pop: HTMLDivElement | null = null
let search: HTMLInputElement | null = null
let list: HTMLUListElement | null = null
let current: HTMLSelectElement | null = null
let items: Item[] = []
let shown: Item[] = []
let active = 0

const eligible = (el: EventTarget | null): el is HTMLSelectElement =>
  el instanceof HTMLSelectElement && !el.disabled && !el.multiple && el.size <= 1 && !el.hasAttribute('data-native')

function readItems(sel: HTMLSelectElement): Item[] {
  return Array.from(sel.options).map((o, index) => ({
    value: o.value,
    label: o.text.trim() || o.value || '\u00a0',
    disabled: o.disabled || (o.parentElement instanceof HTMLOptGroupElement && o.parentElement.disabled),
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : undefined,
    index,
  })).filter((_, i) => !sel.options[i].hidden)
}

function build() {
  pop = document.createElement('div')
  pop.className = 'ss-pop'
  pop.setAttribute('role', 'dialog')
  search = document.createElement('input')
  search.className = 'ss-search'
  search.type = 'text'
  search.placeholder = 'Search\u2026'
  search.setAttribute('aria-label', 'Search options')
  search.setAttribute('autocomplete', 'off')
  list = document.createElement('ul')
  list.className = 'ss-list'
  list.setAttribute('role', 'listbox')
  pop.append(search, list)
  search.addEventListener('input', () => { active = 0; render() })
  search.addEventListener('keydown', onSearchKey)
  list.addEventListener('mousedown', e => e.preventDefault()) // keep focus in the search box
  list.addEventListener('click', e => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>('li[data-i]')
    if (li) choose(shown[Number(li.dataset.i)])
  })
  list.addEventListener('mousemove', e => {
    const li = (e.target as HTMLElement).closest<HTMLLIElement>('li[data-i]')
    if (li && Number(li.dataset.i) !== active) { active = Number(li.dataset.i); highlight() }
  })
}

function render() {
  if (!list || !search || !current) return
  const q = search.value.trim().toLowerCase()
  shown = q ? items.filter(it => it.label.toLowerCase().includes(q) || (it.group ?? '').toLowerCase().includes(q)) : items
  list.textContent = ''
  if (!shown.length) {
    const li = document.createElement('li')
    li.className = 'ss-empty'
    li.textContent = 'No matches'
    list.append(li)
    return
  }
  let group: string | undefined
  shown.forEach((it, i) => {
    if (it.group && it.group !== group) {
      group = it.group
      const g = document.createElement('li')
      g.className = 'ss-group'
      g.textContent = it.group
      list!.append(g)
    }
    const li = document.createElement('li')
    li.dataset.i = String(i)
    li.setAttribute('role', 'option')
    li.textContent = it.label
    if (it.index === current!.selectedIndex) { li.classList.add('ss-selected'); li.setAttribute('aria-selected', 'true') }
    if (it.disabled) { li.classList.add('ss-disabled'); li.setAttribute('aria-disabled', 'true') }
    list!.append(li)
  })
  if (active >= shown.length) active = shown.length - 1
  highlight()
}

function highlight() {
  if (!list) return
  list.querySelectorAll('li.ss-active').forEach(li => li.classList.remove('ss-active'))
  const li = list.querySelector<HTMLLIElement>(`li[data-i="${active}"]`)
  if (li) { li.classList.add('ss-active'); li.scrollIntoView({ block: 'nearest' }) }
}

function place() {
  if (!pop || !current) return
  const r = current.getBoundingClientRect()
  const width = Math.max(r.width, 220)
  const below = window.innerHeight - r.bottom
  const height = Math.min(pop.offsetHeight || 320, 320)
  pop.style.width = `${width}px`
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`
  pop.style.top = below < height + 8 && r.top > below ? `${Math.max(8, r.top - height - 4)}px` : `${r.bottom + 4}px`
}

function open(sel: HTMLSelectElement, initial = '') {
  if (!pop) build()
  current = sel
  items = readItems(sel)
  const sel_i = items.findIndex(it => it.index === sel.selectedIndex)
  search!.value = initial
  active = initial ? 0 : Math.max(0, sel_i)
  document.body.append(pop!)
  render()
  place()
  search!.focus()
  window.addEventListener('resize', place)
  window.addEventListener('scroll', onScroll, true)
}

function close(refocus = true) {
  if (!pop || !current) return
  const sel = current
  pop.remove()
  current = null
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', onScroll, true)
  if (refocus) sel.focus()
}

function choose(it?: Item) {
  if (!it || it.disabled || !current) return
  const sel = current
  close()
  if (sel.selectedIndex === it.index) return
  // Use the native setter so React's controlled-value tracking sees a real change.
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')?.set
  if (setter) setter.call(sel, it.index); else sel.selectedIndex = it.index
  sel.dispatchEvent(new Event('change', { bubbles: true }))
}

function onScroll(e: Event) {
  if (pop && e.target instanceof Node && pop.contains(e.target)) return
  place()
}

function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (shown.length) { active = (active + 1) % shown.length; highlight() } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { active = (active - 1 + shown.length) % shown.length; highlight() } }
  else if (e.key === 'Home') { e.preventDefault(); active = 0; highlight() }
  else if (e.key === 'End') { e.preventDefault(); active = Math.max(0, shown.length - 1); highlight() }
  else if (e.key === 'Enter') { e.preventDefault(); choose(shown[active]) }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  else if (e.key === 'Tab') { close(false) }
}

let installed = false
export function installSearchableSelects() {
  if (installed || typeof window === 'undefined') return
  // Touch-only devices keep their native pickers.
  if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return
  installed = true

  document.addEventListener('mousedown', e => {
    if (pop && current && e.target instanceof Node && !pop.contains(e.target)) {
      const reopenSame = e.target === current
      close(false)
      if (reopenSame) { e.preventDefault(); return }
    }
    if (e.button !== 0 || !eligible(e.target)) return
    e.preventDefault() // stop the native list from opening
    e.target.focus()
    open(e.target)
  }, true)

  document.addEventListener('keydown', e => {
    if (current || !eligible(e.target) || e.ctrlKey || e.metaKey) return
    const sel = e.target
    if ([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) { e.preventDefault(); open(sel) }
    else if (e.key.length === 1 && !e.altKey) { e.preventDefault(); open(sel, e.key) }
  }, true)
}
