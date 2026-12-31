import { createBillMap } from './bill-map.js?v=bill-atlas-3'
import { createReferralChart } from './referrals.js?v=referral-workspace-1'

const form = document.querySelector('.filters')
const groups = [...document.querySelectorAll('.bill-group')].map(section => ({
  section,
  rows: [...section.querySelectorAll('.bill')],
  count: section.querySelector('.group-count'),
  clusters: section.querySelectorAll('.bill-subgroup, .companion-set')
}))
const count = document.getElementById('count')
const clear = document.getElementById('clear')
createReferralChart(groups)
const billMap = createBillMap(groups)

function billCount(n) {
  return `${n} ${n === 1 ? 'bill' : 'bills'}`
}

const spectrum = document.querySelector('.atlas-spectrum')
const spectrumWrap = spectrum.closest('.atlas-spectrum-wrap')
const tooltip = document.getElementById('spectrum-tooltip')
const largestTopic = Math.max(...groups.map(group => group.rows.length))
let hoveredBar
let focusedBar

function showSpectrumReadout() {
  const active = hoveredBar || focusedBar
  for (const bar of spectrum.children) bar.classList.toggle('is-previewed', bar === active)
  if (!active) {
    tooltip.hidden = true
    return
  }
  tooltip.textContent = active.getAttribute('aria-label')
  tooltip.hidden = false
  const frame = spectrumWrap.getBoundingClientRect()
  const mark = active.firstElementChild.getBoundingClientRect()
  const half = tooltip.offsetWidth / 2
  const center = mark.left + mark.width / 2 - frame.left
  const left = Math.max(half, Math.min(frame.width - half, center))
  tooltip.style.left = `${left}px`
  tooltip.style.top = `${mark.top - frame.top}px`
  tooltip.style.setProperty('--tip-offset', `${center - left}px`)
}

spectrum.replaceChildren(...groups.map(({ section, rows }) => {
  const heading = section.querySelector('h3')
  const bar = document.createElement('a')
  const mark = document.createElement('span')
  bar.href = location.pathname + '#' + heading.id
  bar.dataset.topic = heading.id
  bar.setAttribute('aria-label', `${heading.firstChild.textContent.trim()} · ${billCount(rows.length)}`)
  bar.style.setProperty('--share', rows.length / largestTopic)
  bar.append(mark)
  bar.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return
    hoveredBar = bar
    showSpectrumReadout()
  })
  bar.addEventListener('pointerleave', () => {
    if (hoveredBar !== bar) return
    hoveredBar = undefined
    showSpectrumReadout()
  })
  bar.addEventListener('focus', () => {
    focusedBar = bar
    showSpectrumReadout()
  })
  bar.addEventListener('blur', () => {
    focusedBar = undefined
    showSpectrumReadout()
  })
  bar.addEventListener('click', event => {
    if (bar.href !== location.href || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    openLinkedTopic()
  })
  return bar
}))
spectrumWrap.hidden = !groups.length
spectrum.addEventListener('scroll', showSpectrumReadout, { passive: true })
window.addEventListener('resize', showSpectrumReadout)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !tooltip.hidden) {
    hoveredBar = focusedBar = undefined
    showSpectrumReadout()
  }
})

function apply(hash = location.hash) {
  const filters = Object.fromEntries(new FormData(form))
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean)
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
  billMap.update()
  const active = Object.entries(filters).filter(([, value]) => value)
  const route = filters.topic && filters.committee
    ? ` · ${form.elements.topic.selectedOptions[0].text} → ${filters.committee}`
    : ''
  count.textContent = shown ? billCount(shown) + route : 'No bills match. Try fewer filters.'
  clear.hidden = !active.length
  const params = new URLSearchParams(active)
  const referral = new URLSearchParams(location.search).get('referral')
  if (referral) params.set('referral', referral)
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

function openLinkedTopic() {
  if (billMap.openTopic(location.hash.slice(1))) {
    const heading = document.getElementById('bills')
    heading.focus({ preventScroll: true })
    heading.scrollIntoView()
  }
}
window.addEventListener('hashchange', openLinkedTopic)
openLinkedTopic()
