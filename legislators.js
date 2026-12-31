import { billCount, billLink, element, findMembers, loadLegislature, memberLink, portrait, readBills, searchBills } from './bills.js?v=opening-1'
import { createHero } from './hero.js?v=opening-1'

const byId = id => document.getElementById(id)
const params = new URLSearchParams(location.search)

function showCrowd(members, bills) {
  const wall = byId('crowd-wall')
  const line = byId('crowd-line')
  const query = byId('crowd-query')
  const everyone = [...members].sort((a, b) => a.surname.localeCompare(b.surname))
  const sponsors = members.filter(member => member.bills.length)
  const describe = member => `, ${member.party}, ${member.district}. ${member.bills.length ? billCount(member.bills.length) : 'No bills on this list'}.`
  const faces = new Map(everyone.map(member => {
    const face = element('a', { href: member.href, className: member.bills.length ? 'has-bills' : '', ariaLabel: member.title + describe(member) }, portrait(member))
    face.onpointerenter = face.onfocus = () => line.replaceChildren(element('strong', {}, member.title), describe(member))
    return [member, face]
  }))

  function rest() {
    const found = findMembers(members, query.value)
    wall.classList.toggle('is-searching', Boolean(query.value.trim()))
    for (const [member, face] of faces) face.classList.toggle('is-found', found.includes(member))
    if (!query.value.trim()) line.textContent = 'Select a face to see their bills and district.'
    else if (!found.length) line.textContent = 'Nobody matches. Try a last name, or “House 48”.'
    else if (found.length > 3) line.textContent = `${found.length} legislators match.`
    else line.replaceChildren(...found.flatMap((member, index) => [index ? ', ' : '', element('a', { href: member.href }, member.title)]))
  }

  function fit() {
    const gap = innerWidth < 700 ? 4 : 8
    const { clientWidth: width, clientHeight: height } = wall
    let columns = 1
    while (columns < 60 && Math.ceil(members.length / columns) * ((width + gap) / columns) > height + gap) columns++
    wall.style.setProperty('--columns', columns)
    wall.style.setProperty('--gap', `${gap}px`)
  }

  byId('crowd').hidden = false
  byId('crowd-title').textContent = `${sponsors.length} of ${members.length} lawmakers introduced AI\u2011related bills.`
  wall.append(...faces.values())
  new ResizeObserver(fit).observe(wall)
  wall.onpointerleave = rest
  query.oninput = rest
  byId('crowd-search').onsubmit = event => {
    event.preventDefault()
    const [first] = findMembers(members, query.value)
    if (first) location.href = first.href
  }
  rest()
  setTimeout(() => wall.classList.add('is-settled'), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1100)

  const toBills = search => { location.href = `./?${new URLSearchParams(search)}#bills` }
  const start = document.querySelector(`#hero-views [data-view="${CSS.escape(params.get('view') || '')}"]`)?.dataset.view
  byId('explore').hidden = false
  createHero({ bills, start, search: text => searchBills(bills, text), askAll: q => toBills({ q }), select: (key, value) => toBills({ [key]: value }) })
  if (location.hash === '#explore') byId('explore').scrollIntoView()
}

function sharing({ members, size: [width, height] }, member) {
  const pen = document.createElement('canvas').getContext('2d')
  const mine = new Path2D(member.path)
  const others = members.filter(other => other.c !== member.c).map(other => ({ other, path: new Path2D(other.path), hits: 0 }))
  let total = 0
  for (let x = 0; x < width; x += 2) for (let y = 0; y < height; y += 2) {
    if (!pen.isPointInPath(mine, x, y)) continue
    total++
    const match = others.find(({ path }) => pen.isPointInPath(path, x, y))
    if (match) match.hits++
  }
  return others.filter(({ hits }) => hits / total > .03).sort((a, b) => b.hits - a.hits).map(({ other }) => other)
}

function showProfile(legislature, bills, member) {
  document.title = `${member.title} | South Carolina AI Bill Tracker`
  const [width, height] = legislature.size
  const map = element('figure', { innerHTML: `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Map of ${member.district}">${legislature.members
    .filter(other => other.c === member.c).map(other => `<path d="${other.path}"${other === member ? ' class="is-here"' : ''}/>`).join('')}</svg>` })
  map.append(element('figcaption', {}, `${member.district}, using the lines from the 2026 election.`))
  const copy = element('button', { type: 'button' }, 'Copy link')
  copy.onclick = async () => {
    await navigator.clipboard.writeText(location.href)
    copy.textContent = 'Copied'
    setTimeout(() => { copy.textContent = 'Copy link' }, 1600)
  }
  const head = element('div', { className: 'profile-head' }, element('span', { className: 'member-photo' }, portrait(member)),
    element('div', {}, element('h1', {}, member.title), element('p', {}, `${member.party}, ${member.district}`),
      element('div', { className: 'profile-actions' }, element('a', { className: 'btn', href: `https://www.scstatehouse.gov/member.php?code=${member.id}` }, 'Contact on the official site'), copy)))
  const own = element('section', {}, element('h2', {}, member.bills.length ? `${member.bills.length} AI-related ${member.bills.length === 1 ? 'bill' : 'bills'} introduced` : 'No AI-related bills introduced'),
    member.bills.length
      ? element('ul', { role: 'list' }, ...member.bills.map(bill => element('li', {}, billLink(bill), element('p', {}, bill.description), element('small', {}, `In ${bill.row.dataset.committee}`))))
      : element('p', {}, `${member.title} hasn’t introduced any of the ${bills.length} bills on this site.`))
  const area = element('aside', {}, map, element('h2', {}, member.c === 'H' ? 'Senators for this area' : 'Representatives for this area'),
    element('ul', { role: 'list' }, ...sharing(legislature, member).map(other => element('li', {}, memberLink(other)))))
  const profile = byId('profile')
  profile.hidden = false
  profile.append(element('p', { className: 'profile-back' }, element('a', { href: 'legislators.html' }, 'All legislators')), head, own, area)
}

try {
  const response = await fetch('./')
  if (!response.ok) throw new Error(response.status)
  const home = new DOMParser().parseFromString(await response.text(), 'text/html')
  const bills = readBills(home.getElementById('bill-source'))
  const legislature = await loadLegislature(bills)
  const member = legislature.members.find(({ href }) => href.endsWith(`?m=${params.get('m')}`))
  if (member) showProfile(legislature, bills, member)
  else showCrowd(legislature.members, bills)
} catch (error) {
  byId('problem').hidden = false
  throw error
}
