import { element, issues } from './bills.js?v=question-10'
import { site } from './site.js?v=question-10'

const byId = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)')

export function createCould(bills) {
  const could = byId('could')
  const list = byId('could-list')
  could.hidden = !bills.length
  if (!bills.length) return
  const topics = Object.keys(issues)
  const place = bill => topics.indexOf(bill.row.dataset.topic)
  const groups = Object.values(Object.groupBy(
    bills.filter((bill, index) => bills.findIndex(other => other.title === bill.title) === index)
      .sort((a, b) => place(a) - place(b)), bill => bill.row.dataset.topic))
  const order = groups.flatMap(group => group.map((bill, turn) => ({ bill, turn }))).sort((a, b) => a.turn - b.turn).map(({ bill }) => bill)
  const rows = order.map((bill, index) => {
    const link = element('a', { href: bill.href }, `${bill.title[0].toLowerCase()}${bill.title.slice(1)}.`)
    link.addEventListener('click', event => {
      if (index === here || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      clearInterval(timer)
      show(index)
    })
    const row = element('li', {}, link)
    row.style.setProperty('--tint', bill.color)
    return row
  })
  let here = 0
  let timer

  function draw() {
    let y = 0
    rows.forEach((_, offset) => {
      const row = rows[(here + offset) % rows.length]
      const link = row.firstChild
      const leaving = offset > 0 && offset === rows.length - 1
      const seen = !leaving && offset < 3 && (offset === 0 || y + row.offsetHeight <= list.clientHeight)
      row.style.transform = `translateY(${leaving ? -row.offsetHeight : y}px)`
      row.className = offset ? seen ? '' : 'is-away' : 'is-here'
      link.tabIndex = offset ? -1 : 0
      if (seen) y += row.offsetHeight
    })
  }

  function show(index) {
    const held = list.contains(document.activeElement)
    here = (index + rows.length) % rows.length
    const bill = order[here]
    draw()
    byId('could-text').textContent = bill.short
    byId('could-read').textContent = site.couldRead(bill)
    byId('could-read').href = bill.href
    could.style.setProperty('--tint', bill.color)
    if (held) rows[here].firstChild.focus({ preventScroll: true })
  }

  const keydown = event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    show(here + step)
  }
  list.addEventListener('keydown', keydown)
  const observer = new ResizeObserver(draw)
  observer.observe(list)

  list.replaceChildren(...rows)
  show(0)
  if (!calm.matches && rows.length > 1) timer = setInterval(() => {
    const { top, bottom } = could.getBoundingClientRect()
    const held = document.hidden || could.matches(':has(a:hover, a:focus-visible)') || bottom < 100 || top > innerHeight - 100
    if (!held) show(here + 1)
  }, 3600)
  return () => {
    clearInterval(timer)
    list.removeEventListener('keydown', keydown)
    observer.disconnect()
  }
}
