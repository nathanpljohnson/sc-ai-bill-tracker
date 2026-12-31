import { findDistricts } from './address.js?v=question-7'
import { billCount, billLink, billStatus, element, loadHomeBills, loadLegislature, memberLink } from './bills.js?v=question-7'
import { createMenu } from './menu.js?v=question-7'

const byId = id => document.getElementById(id)
const gcd = (a, b) => b ? gcd(b, a % b) : a

// Neighbors in a list land far apart on the color wheel, so each new pick is a clear change.
function colors(count, start) {
  let step = Math.floor(count * .4)
  while (gcd(step, count) > 1) step++
  return Array.from({ length: count }, (_, index) => `oklch(50% .17 ${Math.round(start + index * step % count * 360 / count) % 360})`)
}

try {
  const [people, bills, places] = await Promise.all([
    fetch('data/people.json?v=2').then(response => response.json()),
    loadHomeBills(),
    fetch('data/places.json').then(response => {
      if (!response.ok) throw new Error('Places could not load.')
      return response.json()
    })
  ])
  const legislature = await loadLegislature(bills)
  const params = new URLSearchParams(location.search)
  let person = people.find(({ id }) => id === params.get('i')) || people[0]
  let city = places.find(([name]) => name === (params.get('in') || 'Greenville')) || places[0]

  const whoColors = colors(people.length, 300)
  const whereColors = colors(places.length, 155)

  const billById = new Map(bills.map(bill => [bill.id, bill]))

  function show({ updatePerson = true, updatePlace = true } = {}) {
    const [name, house, senate] = city
    if (updatePerson) {
      byId('who').textContent = person.label
      byId('who').style.setProperty('--tint', whoColors[people.indexOf(person)])
      who.set(person.id)
      byId('total').textContent = `${billCount(new Set(person.lines.flatMap(line => line.bills)).size)} could affect you`
      byId('lines').replaceChildren(...person.lines.map(line => element('li', {}, element('p', {}, line.text),
        ...line.bills.map(id => billById.get(id)).filter(Boolean).map(bill => element('div', { className: 'impact-bill' },
          billLink(bill), billStatus(bill) ? element('small', {}, billStatus(bill)) : '')))))
    }
    if (!updatePlace) return
    byId('where').textContent = name
    byId('where').style.setProperty('--tint', whereColors[places.indexOf(city)])
    where.set(name)
    byId('location-note').textContent = `The picker covers ${places.length} places. Lawmakers shown represent the Census reference point for each place. Use your street address to confirm your districts.`
    showLawmakers(`Districts in ${name}`, house, senate)
    byId('nearby').hidden = name !== 'Greenville'
    byId('address-state').textContent = ''
    byId('address-choices').replaceChildren()
  }

  function showLawmakers(heading, house, senate) {
    byId('place').textContent = heading
    byId('people').replaceChildren(...[['H', house], ['S', senate]].map(([chamber, district]) => {
      const member = legislature.members.find(member => member.c === chamber && member.d === district)
      return element('li', {}, member ? memberLink(member) : `${chamber === 'H' ? 'House' : 'Senate'} District ${district}: no member listed`)
    }))
  }

  function showAddress({ address, house, senate, county }) {
    showLawmakers('Your districts', house, senate)
    byId('location-note').textContent = ''
    byId('address-choices').replaceChildren()
    byId('address-state').textContent = `Matched ${address}: House District ${house} and Senate District ${senate}.`
    byId('nearby').hidden = county !== 'Greenville'
  }

  byId('address-form').addEventListener('submit', async event => {
    event.preventDefault()
    const text = byId('address').value.trim()
    if (!text) return
    const button = event.submitter || byId('address-form').querySelector('button')
    button.disabled = true
    byId('address-choices').replaceChildren()
    byId('address-state').textContent = 'Checking…'
    try {
      const matches = await findDistricts(text)
      const districts = new Set(matches.map(({ house, senate }) => `${house}/${senate}`))
      if (!matches.length) byId('address-state').textContent = 'No South Carolina match. Add the city or ZIP code, or try the State House lookup below.'
      else if (districts.size === 1) showAddress(matches[0])
      else if (matches.length > 6) byId('address-state').textContent = 'That address is in several places. Add the city or ZIP code.'
      else {
        byId('address-state').textContent = 'Which one is yours?'
        byId('address-choices').replaceChildren(...matches.map(match => element('button', { type: 'button', onclick: () => showAddress(match) }, match.address)))
      }
    } catch {
      byId('address-state').textContent = 'The Census lookup isn’t answering. Try the State House lookup below.'
    }
    button.disabled = false
  })

  function pick(update) {
    history.replaceState(null, '', `?${new URLSearchParams({ i: person.id, in: city[0] })}`)
    show(update)
  }

  const who = createMenu({
    button: byId('who'), label: 'Who you are', items: people.map(({ id, short }, index) => ({ value: id, text: short, color: whoColors[index] })),
    onPick(id) { person = people.find(other => other.id === id); pick({ updatePlace: false }) }
  })
  const where = createMenu({
    button: byId('where'), label: 'Where you live', filterPlaceholder: 'Search places', items: places.map(([name], index) => ({ value: name, text: name, color: whereColors[index] })),
    onPick(name) { city = places.find(other => other[0] === name); pick({ updatePerson: false }) }
  })
  byId('you').hidden = false
  show()

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  if (!params.has('i') && !params.has('in') && !reducedMotion.matches) {
    const exampleNames = ['Greenville', 'Rock Hill', 'Summerville', 'Columbia', 'Aiken',
      'Florence', 'Spartanburg', 'Myrtle Beach', 'Charleston', 'Beaufort']
    const examples = exampleNames.map(name => places.find(place => place[0] === name)).filter(Boolean)
    let changePerson = true
    byId('total').setAttribute('aria-live', 'off')

    const timer = setInterval(() => {
      if (document.hidden || reducedMotion.matches || who.isOpen() || where.isOpen()
          || document.querySelector('.you-line button:hover, .you-line button:focus-within')) return
      if (changePerson) person = people[(people.indexOf(person) + 1) % people.length]
      else city = examples[(examples.indexOf(city) + 1) % examples.length]
      show({ updatePerson: changePerson, updatePlace: !changePerson })
      byId(changePerson ? 'who' : 'where').animate(
        [{ opacity: .5, translate: '0 .12em' }, { opacity: 1, translate: '0 0' }],
        { duration: 220, easing: 'ease-out' }
      )
      changePerson = !changePerson
    }, 3000)

    const interaction = new AbortController()
    function stop() {
      clearInterval(timer)
      interaction.abort()
      byId('total').setAttribute('aria-live', 'polite')
    }
    for (const event of ['pointerdown', 'touchstart', 'keydown', 'focusin', 'wheel', 'scroll']) {
      window.addEventListener(event, stop, { capture: true, passive: true, signal: interaction.signal })
    }
  }
} catch (error) {
  byId('problem').hidden = false
  throw error
}
