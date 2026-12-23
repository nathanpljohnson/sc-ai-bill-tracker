import { createReferralChart } from './referrals.js?v=companion-previews-1'

const form = document.querySelector('.filters')
const groups = [...document.querySelectorAll('.bill-group')].map(section => ({
  section,
  rows: [...section.querySelectorAll('.bill')],
  count: section.querySelector('.group-count'),
  clusters: section.querySelectorAll('.bill-subgroup, .companion-set')
}))
const count = document.getElementById('count')
const clear = document.getElementById('clear')
const referrals = document.querySelector('.referrals-disclosure')
const referralsTitle = document.getElementById('referrals-title')

function openReferralsFromLink() {
  if (location.hash !== '#referrals-title') return
  referrals.open = true
  renderReferrals()
  referralsTitle.scrollIntoView()
}

function renderReferrals() {
  if (referralsTitle.closest('.referrals').hidden) createReferralChart(groups)
  referrals.removeEventListener('toggle', renderWhenOpen)
}

function renderWhenOpen() {
  if (referrals.open) renderReferrals()
}

referrals.addEventListener('toggle', renderWhenOpen)
window.addEventListener('hashchange', openReferralsFromLink)
document.querySelector('a[href="#referrals-title"]').addEventListener('click', () => {
  referrals.open = true
  renderWhenOpen()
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
    for (const cluster of group.clusters) {
      const visible = cluster.querySelectorAll('.bill:not([hidden])').length
      cluster.hidden = visible === 0
      const label = cluster.querySelector('.companion-label')
      if (label) label.hidden = visible < 2
    }
    group.section.hidden = groupShown === 0
    group.count.textContent = billCount(groupShown)
    shown += groupShown
  }
  const active = Object.entries(filters).filter(([, value]) => value)
  const route = filters.topic && filters.committee
    ? ` · ${form.elements.topic.selectedOptions[0].text} → ${filters.committee}`
    : ''
  count.textContent = shown ? billCount(shown) + route : 'No bills match. Try fewer filters.'
  clear.hidden = !active.length
  const params = new URLSearchParams(active)
  const band = new URLSearchParams(location.search).get('band')
  if (band) params.set('band', band)
  const query = params.size ? '?' + params : ''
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

for (const link of document.querySelectorAll('.topic-index a')) {
  link.addEventListener('click', () => {
    if (document.querySelector(link.hash).closest('.bill-group').hidden) {
      form.reset()
      apply()
    }
  })
}
if (location.hash === '#referrals-title') openReferralsFromLink()
else if (new URLSearchParams(location.search).has('band')) {
  referrals.open = true
  renderReferrals()
}
