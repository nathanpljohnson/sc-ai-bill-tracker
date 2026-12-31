import { billCount, billLink, element, issues, loadLegislature, memberLink } from './bills.js?v=opening-1'

const byId = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion: reduce)')

export function createOpening(bills) {
  const opening = byId('opening')
  const list = byId('could-list')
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
      const leaving = offset === rows.length - 1
      const seen = offset < 5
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
    byId('could-text').textContent = bill.description
    byId('could-read').textContent = `Read ${bill.number}`
    byId('could-read').href = bill.href
    opening.style.setProperty('--tint', bill.color)
    if (held) rows[here].firstChild.focus({ preventScroll: true })
  }

  list.addEventListener('keydown', event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    show(here + step)
  })
  new ResizeObserver(draw).observe(list)

  const moved = bills.filter(bill => bill.row.dataset.stage !== 'In committee').length
  byId('could-count').textContent = `${bills.length} AI-related bills are filed for 2027–28. ${moved ? `${moved} ${moved === 1 ? 'has' : 'have'}` : 'None has'} left committee.`
  list.append(...rows)
  show(0)
  if (calm.matches) return
  timer = setInterval(() => {
    const held = document.hidden || opening.matches(':has(a:hover, a:focus-visible)') || opening.getBoundingClientRect().bottom < 200
    if (!held) show(here + 1)
  }, 3600)
}

export async function createYou(bills) {
  let people, legislature
  try {
    [people, legislature] = await Promise.all([fetch('data/people.json?v=1').then(response => response.json()), loadLegislature(bills)])
  } catch {
    byId('you').hidden = true
    return
  }
  const who = byId('you-who')
  const where = byId('you-where')
  const more = byId('you-more')
  const pen = document.createElement('canvas').getContext('2d')
  who.append(...people.map(person => new Option(person.label, person.id)))
  where.append(...legislature.cities.map(([name], index) => new Option(name, index)))

  function fit() {
    who.style.fontSize = ''
    const { fontSize, fontFamily } = getComputedStyle(who)
    pen.font = `600 ${fontSize} ${fontFamily}`
    const room = who.parentElement.clientWidth / (pen.measureText(who.selectedOptions[0].text).width * 1.03)
    if (room < 1) who.style.fontSize = `${room}em`
  }

  function show(all) {
    fit()
    const { lines } = people.find(person => person.id === who.value)
    const [city, x, y] = legislature.cities[where.value]
    byId('you-total').textContent = `${billCount(new Set(lines.flatMap(line => line.bills)).size)} could affect you`
    byId('you-lines').replaceChildren(...lines.slice(0, all === true ? undefined : 3).map(line => element('li', {}, element('p', {}, line.text),
      ...line.bills.map(id => bills.find(bill => bill.id === id)).filter(Boolean).map(billLink))))
    more.hidden = all === true || lines.length <= 3
    more.textContent = `Show ${lines.length - 3} more`
    byId('you-place').textContent = `Who represents central ${city}`
    byId('you-people').replaceChildren(...['H', 'S']
      .map(chamber => legislature.members.find(member => member.c === chamber && pen.isPointInPath(new Path2D(member.path), x, y)))
      .filter(Boolean).map(member => element('li', {}, memberLink(member))))
  }

  who.addEventListener('change', show)
  where.addEventListener('change', show)
  more.addEventListener('click', () => {
    show(true)
    byId('you-lines').children[3].querySelector('a').focus({ preventScroll: true })
  })
  addEventListener('resize', fit)
  show()
}
