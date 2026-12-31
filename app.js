import { createHero } from './hero.js?v=portraits-2'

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
const groups = [...source.querySelectorAll('.bill-group')].map(section => ({
  section,
  rows: [...section.querySelectorAll('.bill')]
}))
const topicNames = new Map()
let hero

function billCount(count) {
  return `${count} ${count === 1 ? 'bill' : 'bills'}`
}

function normalize(text) {
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/\b([hs])[.\s]*(?:b[.\s]*)?(?=\d)/g, '$1').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bself driving( (car|vehicle)s?)?\b/g, 'driverless').replace(/\bhealthcare\b/g, 'health care').trim()
}

const synonyms = [
  ['kid', 'child', 'minor', 'teen'],
  ['doctor', 'physician', 'clinician'],
  ['hiring', 'hire', 'job', 'employ'],
  ['chatgpt', 'openai', 'chatbot'],
  ['driverless', 'autonomous', 'tesla', 'waymo'],
  ['moratorium', 'pause'],
  ['student', 'school'],
  ['electric', 'energy', 'power']
]

const bills = groups.flatMap(({ section, rows }) => {
  const heading = section.querySelector('h3')
  const topic = rows[0].dataset.topic
  const topicName = heading.firstChild.textContent.trim()
  topicNames.set(topic, topicName)
  return rows.map(row => {
    const link = row.querySelector('.bill-intro a')
    const proposal = row.closest('.companion-set')?.querySelector('.companion-proposal')
    const number = link.querySelector('.num')?.textContent || link.textContent.split('·').at(-1).trim()
    const title = proposal?.querySelector('h4').textContent || link.lastChild.textContent.trim()
    const description = (proposal || row).querySelector('.bill-preview')?.textContent || ''
    const [sponsor, , action] = row.querySelectorAll('.bill-facts dd')
    const date = action.querySelector('time')?.dateTime || ''
    return {
      row, title, description, number, topicName, date, sponsorText: sponsor.textContent,
      action, href: link.href, search: normalize(`${row.dataset.q} ${topicName}`).split(' '),
      titleKey: normalize(title), numberKey: normalize(number), committeeKey: normalize(row.dataset.committee),
      sponsorKey: normalize(sponsor.textContent)
    }
  })
})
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

for (const facet of facets) buildFacet(facet)

function closeFacets() {
  for (const { details } of facets) details.open = false
}

document.addEventListener('click', event => {
  if (!facetGrid.contains(event.target) && !event.target.closest('a[href="#referrals-title"]')) closeFacets()
})
facetGrid.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  const open = facets.find(({ details }) => details.open)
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
  context.append(number, document.createTextNode(bill.topicName), sponsor)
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
    ['Current committee', bill.row.dataset.committee || 'No committee listed'],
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
  chips.replaceChildren(...facets.flatMap(({ key, label, summary, options }) => options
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

function searchWords(phrase) {
  const terms = phrase.split(' ').filter(Boolean)
  const stopWords = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'for', 'about', 'and', 'bill', 'bills'])
  const keywords = terms.filter(word => !stopWords.has(word))
  return keywords.length ? keywords : terms
}

function searchBills(text) {
  const words = searchWords(normalize(text))
  return bills.filter(bill => words.every(word => {
    const stem = word.length > 4 ? word.replace(/s$/, '') : word
    const stems = [stem, ...synonyms.filter(group => group.some(term => word.startsWith(term))).flat()]
    return bill.search.some(token => stems.some(stem => token.startsWith(stem))) || bill.numberKey.includes(word)
  }))
}

function apply(hash = location.hash, push = true) {
  const formData = new FormData(form)
  const selections = Object.fromEntries(facets.map(({ key }) => [key, new Set(formData.getAll(key))]))
  const phrase = normalize(query.value)
  const words = searchWords(phrase)
  const searchMatches = searchBills(query.value)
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
    facet.state.textContent = selected.length > 1 ? `${selected.length} selected` : selected[0]?.label || facet.any
    facet.details.classList.toggle('has-selection', Boolean(selected.length))
    facet.reset.hidden = !selected.length
    const counts = new Map()
    for (const bill of searchMatches.filter(bill => matchesFacets(bill, selections, facet.key))) {
      const value = bill.row.dataset[facet.key]
      counts.set(value, (counts.get(value) || 0) + 1)
    }
    for (const { value, count } of facet.options) count.textContent = counts.get(value) || 0
  }
  renderChips(selections)
  resultHeading.textContent = matches.length ? billCount(matches.length) : 'No matching bills'
  empty.hidden = Boolean(matches.length)
  const params = new URLSearchParams([...formData].filter(([, value]) => value))
  clear.hidden = ![...params.keys()].some(key => key !== 'sort')

  const groupBy = selections.committee.size === 1 && selections.topic.size !== 1 ? 'topic'
    : selections.topic.size === 1 && selections.committee.size !== 1 ? 'committee'
      : selections.topic.size > 1 ? 'topic' : selections.committee.size > 1 ? 'committee' : ''
  renderResults(matches, groupBy)
  hero?.sync(query.value)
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
document.querySelector('a[href="#referrals-title"]').addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  closeFacets()
  const committee = facets.find(({ key }) => key === 'committee')
  committee.details.open = true
  history.replaceState(null, '', location.pathname + location.search + '#referrals-title')
  committee.summary.focus({ preventScroll: true })
  form.closest('.finder-controls').scrollIntoView({ block: 'start' })
})
window.addEventListener('popstate', readLocation)
finder.hidden = form.hidden = false
source.hidden = topicIndex.hidden = true
function showFinder() {
  resultHeading.focus({ preventScroll: true })
  form.closest('.finder-controls').scrollIntoView({ block: 'start' })
}
hero = createHero({
  bills,
  search: searchBills,
  setQuery(text) {
    query.value = text
    applyTyping()
  },
  askAll(text) {
    for (const { options } of facets) for (const { input } of options) input.checked = false
    query.value = text
    apply('#bills')
    showFinder()
  },
  select(key, value) {
    for (const { options } of facets) for (const { input } of options) input.checked = false
    query.value = ''
    facets.find(facet => facet.key === key).options.find(option => option.value === value).input.checked = true
    apply('#bills')
    showFinder()
  }
})
readLocation()
