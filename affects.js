import { billCount, billLink, element, loadHomeBills, loadLegislature, memberLink } from './bills.js?v=question-4'
import { createMenu } from './menu.js?v=question-4'

const byId = id => document.getElementById(id)
const gcd = (a, b) => b ? gcd(b, a % b) : a

// Neighbors in a list land far apart on the color wheel, so each new pick is a clear change.
function colors(count, start) {
  let step = Math.floor(count * .4)
  while (gcd(step, count) > 1) step++
  return Array.from({ length: count }, (_, index) => `oklch(50% .17 ${Math.round(start + index * step % count * 360 / count) % 360})`)
}

try {
  const [people, bills] = await Promise.all([fetch('data/people.json?v=2').then(response => response.json()), loadHomeBills()])
  const legislature = await loadLegislature(bills)
  const params = new URLSearchParams(location.search)
  const pen = document.createElement('canvas').getContext('2d')
  let person = people.find(({ id }) => id === params.get('i')) || people[0]
  let city = legislature.cities.find(([name]) => name === params.get('in')) || legislature.cities[0]

  const whoColors = colors(people.length, 300)
  const whereColors = colors(legislature.cities.length, 155)

  function show() {
    const [name, x, y] = city
    byId('who').textContent = person.label
    byId('where').textContent = name
    byId('who').style.setProperty('--tint', whoColors[people.indexOf(person)])
    byId('where').style.setProperty('--tint', whereColors[legislature.cities.indexOf(city)])
    who.set(person.id)
    where.set(name)
    byId('total').textContent = `${billCount(new Set(person.lines.flatMap(line => line.bills)).size)} could affect you`
    byId('lines').replaceChildren(...person.lines.map(line => element('li', {}, element('p', {}, line.text),
      ...line.bills.map(id => bills.find(bill => bill.id === id)).filter(Boolean).map(billLink))))
    byId('place').textContent = `Who represents central ${name}`
    byId('people').replaceChildren(...['H', 'S']
      .map(chamber => legislature.members.find(member => member.c === chamber && pen.isPointInPath(new Path2D(member.path), x, y)))
      .filter(Boolean).map(member => element('li', {}, memberLink(member))))
  }

  function pick() {
    history.replaceState(null, '', `?${new URLSearchParams({ i: person.id, in: city[0] })}`)
    show()
  }

  const who = createMenu({
    button: byId('who'), label: 'Who you are', items: people.map(({ id, short }, index) => ({ value: id, text: short, color: whoColors[index] })),
    onPick(id) { person = people.find(other => other.id === id); pick() }
  })
  const where = createMenu({
    button: byId('where'), label: 'Where you live', items: legislature.cities.map(([name], index) => ({ value: name, text: name, color: whereColors[index] })),
    onPick(name) { city = legislature.cities.find(other => other[0] === name); pick() }
  })
  byId('you').hidden = false
  show()
} catch (error) {
  byId('problem').hidden = false
  throw error
}
