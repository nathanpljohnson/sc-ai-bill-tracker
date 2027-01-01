import { billCount, billStatus, element, fixSpelling, findMembers, issues, loadLegislature, memberLink, normalize, readBills, searchBills } from './bills.js?v=question-8'
import { createHero } from './hero.js?v=question-8'
import { createCould } from './home.js?v=question-8'
import { site } from './site.js?v=question-8'

const byId = id => document.getElementById(id)
const source = byId('bill-source')
const bills = readBills(source)
const companions = new Map()
for (const bill of bills) {
  const pair = bill.row.closest('.companion-set')
  if (!pair || pair.querySelector('[data-amended="true"]')) continue
  if (!companions.has(pair)) companions.set(pair, [])
  companions.get(pair).push(bill)
}
const groups = [...source.querySelectorAll('.bill-group')]
const form = byId('bill-search')
const query = byId('bill-query')
const heading = byId('bill-results')
const panel = byId('filter-panel')
const toggle = byId('filter-toggle')
const topicIds = new Map(groups.map(group => [group.querySelector('h3').id, group.querySelector('.bill').dataset.topic]))
const rotation = Object.keys(issues)
const all = 'all'
const initialParams = new URLSearchParams(location.search)
const canRotate = !location.hash && initialParams.getAll('topic').length <= 1 &&
  [...initialParams.keys()].every(key => key === 'topic')
let members = []
let hero

function makeFacet(key, label, values) {
  const field = element('fieldset', { 'data-filter': key }, element('legend', {}, label))
  const options = values.map(value => {
    const input = element('input', { type: 'checkbox', name: key, value })
    field.append(element('label', {}, input, value))
    return input
  })
  byId('finder-facets').append(field)
  return { key, field, options }
}

const unique = key => [...new Set(bills.map(({ row }) => row.dataset[key]).filter(Boolean))].sort()
const facets = [
  makeFacet('topic', 'Topics', rotation),
  makeFacet('committee', 'Committee', unique('committee')),
  makeFacet('chamber', site.chamberLabel, unique('chamber')),
  makeFacet('stage', 'Status', unique('stage'))
]
const topicInputs = facets[0].options

function setTopics(values) {
  for (const input of topicInputs) input.checked = values.includes(input.value)
}

function renderRow(versions) {
  const bill = versions[0]
  const title = bill.title
  const row = element('li', { className: 'compact-row' })
  row.style.setProperty('--tint', bill.color)
  if (versions.length > 1) {
    row.append(element('p', { className: 'compact-numbers' }, ...versions.map(version =>
      element('a', { href: version.href, ariaLabel: `${version.number} — ${title}` }, version.number))),
    element('p', { className: 'compact-title' }, title))
  } else {
    row.append(element('p', { className: 'compact-title' }, element('a', { className: 'compact-title-link', href: bill.href },
      element('span', {}, bill.number), title)))
  }
  row.append(element('p', { className: 'compact-summary' }, bill.short))
  const changes = versions.filter(({ row }) => row.dataset.status || row.dataset.hearing)
  if (changes.length) {
    const labels = versions.map(version => billStatus(version, version.row.dataset.stage))
    if (new Set(labels).size === 1) row.append(element('p', { className: 'compact-status' }, labels[0]))
    else versions.forEach((version, index) => row.append(element('p', { className: 'compact-status' }, `${version.number} · ${labels[index]}`)))
  }
  return row
}

function namedMembers(text) {
  const words = normalize(text).split(' ')
  return findMembers(members, text).filter(member => words.some(word =>
    /\d/.test(word) || (word.length > 2 && member.name.some(name => name.startsWith(word)))))
}

function update(mode = 'replace') {
  const params = new URLSearchParams([...new FormData(form)].filter(([, value]) => value))
  const chosen = params.getAll('topic')
  const topic = chosen.length === 1 ? chosen[0] : all
  hero?.setTopic(topic)
  if (!chosen.length) params.set('topic', all)
  byId('follow-list').href = site.follow(chosen.length === 1 && [...topicIds].find(([, label]) => label === topic)[0])

  const inputText = query.value.trim()
  const exact = namedMembers(inputText)
  const text = exact.length ? inputText : fixSpelling(bills, inputText)
  const named = exact.length ? exact : namedMembers(text)
  const searched = searchBills(bills, text)
  const candidates = searched.length || named.length !== 1 ? searched : named[0].bills
  const accepts = (bill, except) => facets.every(({ key }) => {
    const values = params.getAll(key)
    return key === except || !values.length || values.includes(all) || values.includes(bill.row.dataset[key])
  })
  const matches = candidates.filter(bill => accepts(bill))
  for (const { key, field, options } of facets.slice(1)) {
    const available = new Set(candidates.filter(bill => accepts(bill, key)).map(bill => bill.row.dataset[key]))
    field.hidden = available.size < 2 && !options.some(option => option.checked)
  }
  byId('sort-field').hidden = matches.length < 2 && !form.elements.sort.value
  const byNumber = (a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })
  const searchKey = normalize(text)
  const rank = bill => searchKey && (bill.numberKey === searchKey ? 2 : bill.titleKey.includes(searchKey) ? 1 : 0)
  matches.sort(params.get('sort') === 'number' ? byNumber
    : (a, b) => (params.has('sort') ? 0 : rank(b) - rank(a)) || b.date.localeCompare(a.date) || byNumber(a, b))
  const entries = new Map()
  for (const bill of matches) {
    const pair = bill.row.closest('.companion-set')
    const versions = companions.get(pair)
    const key = versions ? pair : bill
    if (!entries.has(key)) entries.set(key, versions || [bill])
  }
  heading.textContent = billCount(matches.length)
  const grouped = !inputText && chosen.length !== 1 && !params.has('sort')
  const results = byId('finder-results')
  results.classList.toggle('topic-results', grouped)
  if (grouped) {
    const byTopic = Map.groupBy(entries.values(), ([bill]) => bill.topicName)
    results.replaceChildren(...[...byTopic].map(([name, rows]) => {
      const label = element('h4', { className: 'result-topic' }, name)
      label.style.setProperty('--tint', rows[0][0].color)
      return element('li', { className: 'result-topic-group' }, label,
        element('ul', {}, ...rows.map(renderRow)))
    }))
  } else {
    results.replaceChildren(...[...entries.values()].map(renderRow))
  }
  byId('finder-empty').hidden = matches.length > 0
  byId('finder-fixed').hidden = normalize(inputText) === normalize(text)
  byId('finder-fixed').textContent = `Showing results for “${text}”`
  byId('finder-people').hidden = !named.length
  byId('finder-people').replaceChildren(...named.slice(0, 3).map(member => element('li', {}, memberLink(member))))
  renderCould(chosen)
  const url = `${location.pathname}?${params}${location.hash}`
  if (url !== location.pathname + location.search + location.hash) history[mode + 'State'](null, '', url)
}

let couldKey
let disposeCould
function renderCould(chosen) {
  const key = chosen.join('|')
  if (key === couldKey) return
  couldKey = key
  disposeCould?.()
  disposeCould = createCould(bills.filter(bill => site.open(bill) && !chosen.includes(bill.row.dataset.topic)))
}

function restore() {
  const params = new URLSearchParams(location.search)
  const anchor = topicIds.get(location.hash.slice(1)) || topicIds.get(params.get('referral'))
  const oldCommittee = new URLSearchParams(params.get('band')).get('committee') || (!anchor && params.get('referral'))
  if (oldCommittee && !params.has('committee')) params.set('committee', oldCommittee)
  form.reset()
  query.value = params.get('q') || ''
  form.elements.sort.value = params.get('sort') || (params.get('view') === 'recent' ? 'latest' : '')
  const initial = params.has('topic') ? params.getAll('topic') : anchor ? [anchor]
    : params.size || location.hash === '#bills' ? [] : [rotation[0]]
  for (const { key, options } of facets) {
    const values = key === 'topic' ? initial : params.getAll(key)
    for (const option of options) option.checked = values.includes(option.value)
  }
  update()
  if (anchor || location.hash === '#referral-results') byId('bills').scrollIntoView()
}

function showFilters(open) {
  panel.hidden = !open
  toggle.setAttribute('aria-expanded', String(open))
}

toggle.addEventListener('click', () => showFilters(panel.hidden))
byId('show-filtered').addEventListener('click', () => {
  showFilters(false)
  heading.focus()
})
form.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) {
    showFilters(false)
    toggle.focus()
  }
})
form.addEventListener('submit', event => {
  event.preventDefault()
  heading.focus()
})
form.addEventListener('change', event => {
  if (event.target !== query) update('push')
})
query.addEventListener('input', () => update())
byId('clear').addEventListener('click', () => {
  for (const { options } of facets.slice(1)) for (const option of options) option.checked = false
  setTopics([])
  form.elements.sort.value = ''
  update('push')
})
window.addEventListener('popstate', restore)
byId('bill-finder').hidden = false
source.hidden = document.querySelector('.topic-index').hidden = true
restore()
loadLegislature(bills).then(data => {
  members = data.members
  if (query.value) update()
}).catch(() => {})


function showResults() {
  const url = new URL(location.href)
  url.hash = 'bills'
  if (location.hash !== '#bills') history.replaceState(null, '', url)
  byId('bills').focus({ preventScroll: true })
  byId('bills').scrollIntoView()
}

hero = createHero({
  bills, title: site.question,
  views: ['wall', 'connections', 'groups', 'chamber', 'districts', 'progress'],
  allTopics: true, rotate: canRotate, stopOnPageInteraction: true,
  initialTopic: topicInputs.filter(input => input.checked).length === 1
    ? topicInputs.find(input => input.checked).value : all,
  search: text => searchBills(bills, text),
  onTopic: (topic, manual) => {
    setTopics([topic])
    if (manual) query.value = ''
    update(manual ? 'push' : 'replace')
  },
  askAll: text => {
    setTopics([])
    query.value = text
    update('push')
    showResults()
  },
  select: (key, value) => {
    query.value = ''
    for (const facet of facets) {
      for (const option of facet.options) option.checked = facet.key === key && option.value === value
    }
    update('push')
    showResults()
  }
})

const weekly = byId('this-week')
function openWeekly() {
  if (location.hash === '#this-week') weekly.open = true
}
window.addEventListener('hashchange', openWeekly)
document.querySelector('a[href="#this-week"]').addEventListener('click', () => { weekly.open = true })
openWeekly()
