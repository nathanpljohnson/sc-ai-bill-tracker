import { createReferralChart } from './referrals.js'

const form = document.querySelector('.filters')
const groups = [...document.querySelectorAll('.bill-group')].map(section => ({
  section,
  rows: [...section.querySelectorAll('.bill')],
  count: section.querySelector('.group-count')
}))
const count = document.getElementById('count')
const clear = document.getElementById('clear')
const results = document.getElementById('bill-results')
const updateReferralChart = createReferralChart(groups, (topic, committee) => {
  form.reset()
  form.elements.topic.value = topic
  form.elements.committee.value = committee
  apply('#bill-results')
  results.focus()
})

function billCount(n) {
  return `${n} ${n === 1 ? 'bill' : 'bills'}`
}

function apply(hash = location.hash) {
  const filters = Object.fromEntries(new FormData(form))
  const words = filters.q.toLowerCase().replace(/\bsi\b/g, 'ai').split(/\s+/).filter(Boolean)
  let shown = 0
  for (const group of groups) {
    let groupShown = 0
    for (const row of group.rows) {
      const matches = ['topic', 'chamber', 'committee', 'stage'].every(
        key => !filters[key] || row.dataset[key] === filters[key]
      ) && words.every(word => row.dataset.q.includes(word))
      row.hidden = !matches
      groupShown += Number(matches)
    }
    group.section.hidden = groupShown === 0
    group.count.textContent = billCount(groupShown)
    shown += groupShown
  }
  const active = Object.entries(filters).filter(([, value]) => value)
  updateReferralChart(filters.topic, filters.committee)
  const route = filters.topic && filters.committee
    ? ` · ${form.elements.topic.selectedOptions[0].text} → ${filters.committee}`
    : ''
  count.textContent = shown ? billCount(shown) + route : 'No bills match. Try fewer filters.'
  clear.hidden = !active.length
  const query = active.length ? '?' + new URLSearchParams(active) : ''
  history.replaceState(null, '', location.pathname + query + hash)
}

for (const [key, value] of new URLSearchParams(location.search)) {
  const field = form.elements.namedItem(key)
  if (field && (field.type === 'search' || [...field.options].some(option => option.value === value))) {
    field.value = value
  }
}
form.addEventListener('input', () => apply())
form.addEventListener('submit', event => event.preventDefault())
clear.addEventListener('click', () => {
  form.reset()
  apply()
  form.elements.q.focus()
})
apply()
