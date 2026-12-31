import { billCount, element, fixSpelling, findMembers, loadLegislature, memberLink, normalize, readBills, searchBills, searchWords } from './bills.js?v=question-5'
import { createHero } from './hero.js?v=question-5'
import { createCould } from './home.js?v=question-5'

const form = document.getElementById('bill-search')
const finder = document.getElementById('bill-finder')
const source = document.getElementById('bill-source')
const topicIndex = document.querySelector('.topic-index')
const query = document.getElementById('bill-query')
const resultHeading = document.getElementById('bill-results')
const resultList = document.getElementById('finder-results')
const empty = document.getElementById('finder-empty')
const clear = document.getElementById('clear')
const facetGrid = document.getElementById('finder-facets')
const chips = document.getElementById('finder-chips')
const sort = form.elements.sort
const people = document.getElementById('finder-people')
const fixed = document.getElementById('finder-fixed')
const groups = [...source.querySelectorAll('.bill-group')].map(section => ({
  section,
  rows: [...section.querySelectorAll('.bill')]
}))
const topicNames = new Map()
const bills = readBills(source)
for (const bill of bills) topicNames.set(bill.row.dataset.topic, bill.topicName)
let members = []
const committees = [...new Set(bills.map(bill => bill.row.dataset.committee).filter(Boolean))].sort()
const facets = [
  { key: 'topic', label: 'Topic', any: 'All topics', values: [...topicNames] },
  { key: 'committee', label: 'Committee', any: 'All committees', values: committees.map(value => [value, value]) },
  { key: 'chamber', label: 'Chamber', any: 'Both chambers', values: [['House', 'House'], ['Senate', 'Senate']] },
  {
    key: 'stage', label: 'Status', any: 'All statuses',
    values: ['In committee', 'Cleared committee', 'Passed one chamber', 'Passed both chambers', 'Became law']
      .map(value => [value, value])
  }
]

function buildTopics(facet) {
  const field = document.getElementById('finder-topics')
  facet.options = facet.values.map(([value, label]) => {
    const input = element('input', { type: 'checkbox', name: facet.key, value })
    input.setAttribute('form', form.id)
    const count = element('span', { className: 'finder-option-count', ariaHidden: 'true' })
    const option = element('label', {}, input, element('span', {}, label), count)
    option.style.setProperty('--tint', bills.find(bill => bill.row.dataset.topic === value).color)
    field.append(option)
    return { value, label, input, count }
  })
}

function buildFacet(facet) {
  const details = document.createElement('details')
  details.className = 'finder-facet'
  details.name = 'bill-facets'
  const summary = document.createElement('summary')
  const label = document.createElement('span')
  label.className = 'finder-facet-label'
  label.textContent = facet.label
  const state = document.createElement('span')
  state.className = 'finder-facet-state'
  summary.append(label, state)

  const panel = document.createElement('div')
  panel.className = 'finder-facet-panel'
  const field = document.createElement('fieldset')
  const legend = document.createElement('legend')
  legend.textContent = facet.label
  legend.className = 'visually-hidden'
  field.append(legend)
  const options = facet.values.map(([value, label]) => {
    const option = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.name = facet.key
    input.value = value
    input.setAttribute('form', form.id)
    const text = document.createElement('span')
    text.textContent = label
    const count = document.createElement('span')
    count.className = 'finder-option-count'
    count.setAttribute('aria-hidden', 'true')
    option.append(input, text, count)
    field.append(option)
    return { value, label, input, count }
  })
  const reset = document.createElement('button')
  reset.type = 'button'
  reset.className = 'finder-facet-reset'
  reset.textContent = `Clear ${facet.label.toLowerCase()}`
  reset.addEventListener('click', () => {
    for (const { input } of options) input.checked = false
    summary.focus()
    apply()
  })
  panel.append(field, reset)
  details.append(summary, panel)
  facetGrid.append(details)
  Object.assign(facet, { details, summary, state, options, reset })
}

const [topicFacet, ...menus] = facets
buildTopics(topicFacet)
for (const facet of menus) buildFacet(facet)

function closeFacets() {
  for (const { details } of menus) details.open = false
}

document.addEventListener('click', event => {
  if (!facetGrid.contains(event.target)) closeFacets()
})
facetGrid.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  const open = menus.find(({ details }) => details.open)
  if (!open) return
  closeFacets()
  open.summary.focus()
})

function makeResult(bill) {
  const item = document.createElement('li')
  item.className = 'finder-bill'
  const primary = document.createElement('div')
  primary.className = 'finder-bill-main'
  const context = document.createElement('p')
  context.className = 'finder-bill-context'
  const number = document.createElement('span')
  number.className = 'finder-bill-number'
  number.textContent = bill.number
  const sponsor = document.createElement('span')
  sponsor.className = 'finder-sponsor'
  sponsor.textContent = bill.sponsorText
  const topic = element('span', { className: 'finder-bill-topic' }, bill.topicName)
  topic.style.setProperty('--tint', bill.color)
  context.append(number, topic, sponsor)
  const title = document.createElement('p')
  title.className = 'finder-bill-title'
  const link = document.createElement('a')
  link.href = bill.href
  link.textContent = bill.title
  link.setAttribute('aria-label', `${bill.title} (${bill.number})`)
  title.append(link)
  const description = document.createElement('p')
  description.className = 'finder-bill-description'
  description.textContent = bill.description
  primary.append(context, title, description)
  const facts = document.createElement('dl')
  facts.className = 'finder-bill-facts'
  for (const [label, value] of [
    ['Committee', bill.row.dataset.committee || 'No committee listed'],
    ['Latest action', bill.action]
  ]) {
    const fact = document.createElement('div')
    const term = document.createElement('dt')
    term.textContent = label
    const definition = document.createElement('dd')
    if (typeof value === 'string') definition.textContent = value
    else definition.append(...[...value.childNodes].map(node => node.cloneNode(true)))
    fact.append(term, definition)
    facts.append(fact)
  }
  item.append(primary, facts)
  return item
}

function renderResults(matches, groupBy) {
  const groups = new Map()
  for (const bill of matches) {
    const label = groupBy === 'topic' ? bill.topicName
      : groupBy === 'committee' ? bill.row.dataset.committee || 'No committee listed' : ''
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(bill)
  }
  resultList.replaceChildren(...[...groups].map(([label, bills]) => {
    const group = document.createElement('div')
    group.className = 'finder-result-group'
    if (label) {
      const heading = document.createElement('h4')
      heading.textContent = label
      const tally = document.createElement('span')
      tally.textContent = billCount(bills.length)
      heading.append(tally)
      group.append(heading)
    }
    const list = document.createElement('ul')
    list.setAttribute('role', 'list')
    list.append(...bills.map(makeResult))
    group.append(list)
    return group
  }))
}

function focusResults() {
  resultHeading.focus({ preventScroll: true })
  resultHeading.scrollIntoView({ block: 'start' })
}

function renderChips(selections) {
  chips.replaceChildren(...menus.flatMap(({ key, label, summary, options }) => options
    .filter(option => selections[key].has(option.value))
    .map(({ input, label: value }) => {
      const item = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', `Remove ${label.toLowerCase()} filter: ${value}`)
      button.textContent = value
      const icon = document.createElement('span')
      icon.textContent = '×'
      icon.setAttribute('aria-hidden', 'true')
      button.append(icon)
      button.addEventListener('click', () => {
        input.checked = false
        apply()
        summary.focus()
      })
      item.append(button)
      return item
    })))
  chips.hidden = !chips.children.length
}

function matchesFacets(bill, selections, except) {
  return facets.every(({ key }) => key === except || !selections[key].size || selections[key].has(bill.row.dataset[key]))
}

function namedMembers(text) {
  const words = text.toLowerCase().split(/\s+/)
  return findMembers(members, text)
    .filter(member => words.some(word => /\d/.test(word) || (word.length > 2 && member.name.some(own => own.startsWith(word)))))
}

function apply(hash = location.hash, push = true) {
  const formData = new FormData(form)
  const selections = Object.fromEntries(facets.map(({ key }) => [key, new Set(formData.getAll(key))]))
  const exact = namedMembers(query.value)
  const text = exact.length ? query.value : fixSpelling(bills, query.value)
  const named = exact.length ? exact : namedMembers(text)
  const phrase = normalize(text)
  const words = searchWords(phrase)
  const found = searchBills(bills, text)
  const searchMatches = found.length || named.length !== 1 ? found : named[0].bills
  const matches = searchMatches.filter(bill => matchesFacets(bill, selections))

  function rank(bill) {
    if (!phrase || sort.value) return 0
    if (bill.numberKey === phrase || bill.numberKey.slice(1) === phrase) return 12
    if (bill.titleKey.includes(phrase)) return 6
    if (words.every(word => bill.committeeKey.includes(word) || bill.sponsorKey.includes(word))) return 4
    return words.filter(word => bill.titleKey.includes(word)).length
  }
  const byNumber = (a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })
  matches.sort(sort.value === 'number' ? byNumber
    : (a, b) => rank(b) - rank(a) || b.date.localeCompare(a.date) || byNumber(a, b))

  for (const facet of facets) {
    const selected = facet.options.filter(option => selections[facet.key].has(option.value))
    if (facet.details) {
      facet.state.textContent = selected.length > 1 ? `${selected.length} selected` : selected[0]?.label || facet.any
      facet.details.classList.toggle('has-selection', Boolean(selected.length))
      facet.reset.hidden = !selected.length
    }
    const counts = new Map()
    for (const bill of searchMatches.filter(bill => matchesFacets(bill, selections, facet.key))) {
      const value = bill.row.dataset[facet.key]
      counts.set(value, (counts.get(value) || 0) + 1)
    }
    for (const { value, count } of facet.options) count.textContent = counts.get(value) || 0
  }
  renderChips(selections)
  resultHeading.textContent = matches.length ? billCount(matches.length) : 'No matching bills'
  empty.hidden = Boolean(matches.length || named.length)
  people.hidden = !named.length
  people.replaceChildren(...named.slice(0, 3).map(member => element('li', {}, memberLink(member))))
  fixed.hidden = phrase === normalize(query.value)
  fixed.textContent = `Showing results for “${phrase}”`
  const params = new URLSearchParams([...formData].filter(([, value]) => value))
  clear.hidden = ![...params.keys()].some(key => key !== 'sort')

  const groupBy = selections.committee.size === 1 && selections.topic.size !== 1 ? 'topic'
    : selections.topic.size === 1 && selections.committee.size !== 1 ? 'committee'
      : selections.topic.size > 1 ? 'topic' : selections.committee.size > 1 ? 'committee' : ''
  renderResults(matches, groupBy)
  const url = location.pathname + (params.size ? '?' + params : '') + hash
  if (push && url !== location.pathname + location.search + location.hash) history.pushState(null, '', url)
  else history.replaceState(null, '', url)
}

function readLocation() {
  const params = new URLSearchParams(location.search)
  const legacy = new URLSearchParams(params.get('band') || '')
  const anchor = location.hash.slice(1)
  const referral = params.get('referral')
  const linkedTopic = groups.find(({ section }) => [anchor, referral].includes(section.querySelector('h3').id))
  if (linkedTopic && !params.has('topic')) params.set('topic', linkedTopic.rows[0].dataset.topic)
  if (!params.has('committee')) {
    const linkedCommittee = legacy.get('committee') || referral
    if (linkedCommittee) params.set('committee', linkedCommittee)
  }
  form.reset()
  query.value = params.get('q') || ''
  const order = params.get('sort') || (params.get('view') === 'recent' ? 'latest' : '')
  if ([...sort.options].some(option => option.value === order)) sort.value = order
  for (const { key, options } of facets) {
    const values = new Set(params.getAll(key))
    for (const { value, input } of options) input.checked = values.has(value)
  }
  const hash = linkedTopic || anchor === 'referral-results' ? '#bills' : location.hash
  apply(hash, false)
  if (linkedTopic || anchor === 'referral-results') focusResults()
}

function applyTyping() {
  apply(location.hash, !new URLSearchParams(location.search).has('q'))
}

query.addEventListener('input', applyTyping)
finder.addEventListener('change', event => {
  if (event.target.matches('select, input[type="checkbox"]')) apply()
})
form.addEventListener('submit', event => {
  event.preventDefault()
  closeFacets()
  resultHeading.focus({ preventScroll: true })
  form.closest('.finder-controls').scrollIntoView({ block: 'start' })
})
clear.addEventListener('click', () => {
  const order = sort.value
  form.reset()
  sort.value = order
  closeFacets()
  apply()
  resultHeading.focus({ preventScroll: true })
})
window.addEventListener('popstate', readLocation)
finder.hidden = form.hidden = false
source.hidden = topicIndex.hidden = true
readLocation()
loadLegislature(bills).then(data => {
  members = data.members
  if (query.value) apply(location.hash, false)
}).catch(() => {})
createCould(bills)

function start(change) {
  for (const { options } of facets) for (const { input } of options) input.checked = false
  query.value = ''
  change()
  apply('#bills')
  resultHeading.focus({ preventScroll: true })
  form.closest('.directory').scrollIntoView()
}
createHero({
  bills, title: 'What is South Carolina doing about', views: ['wall', 'connections', 'groups', 'chamber', 'districts', 'progress'],
  search: text => searchBills(bills, text),
  askAll: text => start(() => { query.value = text }),
  select: (key, value) => start(() => { facets.find(facet => facet.key === key).options.find(option => option.value === value).input.checked = true })
})
const moves = [...document.querySelectorAll('.moves:not(.coming) li')]
const hearing = document.querySelector('.coming li')
const fact = document.getElementById('hero-fact')
if (moves.length) {
  const [day, link, move] = moves[0].children
  fact.append('Latest: ', element('a', { href: link.getAttribute('href') }, link.querySelector('b').textContent), ` ${move.textContent}, ${day.textContent.replaceAll(' ', '\u00a0')}. `)
} else if (hearing) {
  const [day, link] = hearing.children
  fact.append('Next hearing: ', element('a', { href: link.getAttribute('href') }, link.querySelector('b').textContent), `, ${day.textContent.replaceAll(' ', '\u00a0')}. `)
} else fact.append(`${bills.length} AI-related bills filed for 2027–\u206028. None has left committee. `)
fact.append(element('a', { href: '#this-week' }, moves.length > 1 ? 'See what else changed' : hearing && !moves.length ? 'See what’s coming up' : 'See what’s new'))
