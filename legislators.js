import { billLink, element, loadLegislature, loadHomeBills, memberLink, portrait, searchBills, toBills } from './bills.js?v=question-9'
import { createHero } from './hero.js?v=question-9'
import { site } from './site.js?v=question-9'

const byId = id => document.getElementById(id)
const params = new URLSearchParams(location.search)

function sharing({ members, size: [width, height] }, member) {
  const pen = document.createElement('canvas').getContext('2d')
  const mine = new Path2D(member.path)
  const others = members.filter(other => other.c !== member.c).map(other => ({ other, path: new Path2D(other.path), hits: 0 }))
  let total = 0
  for (let x = 0; x < width; x += 2) for (let y = 0; y < height; y += 2) {
    if (!pen.isPointInPath(mine, x, y)) continue
    total++
    for (const match of others) if (pen.isPointInPath(match.path, x, y)) match.hits++
  }
  return others.filter(({ hits }) => hits / total > .03).sort((a, b) => b.hits - a.hits).map(({ other }) => other)
}

const positions = { yes: 'Yes', no: 'No', abstained: 'Abstained or recused', present: 'Present', away: 'Absent', absent: 'Excused absence', 'not voting': 'Did not vote' }

function showVotes(record, bills, member) {
  const rows = record.votes.filter(vote => vote.chamber === site.chambers[member.c]).flatMap(vote => {
    const bill = bills.find(({ id }) => id === vote.bill)
    const found = Object.keys(vote.positions).find(group => vote.positions[group].includes(member.id))
    // A committee vote only covers its own members. A floor vote can count someone without naming them.
    if (!bill || (!found && (vote.kind === 'committee' || !vote.unnamed))) return []
    const day = new Date(`${vote.time.slice(0, 10)}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    return [element('li', {}, element('p', { className: 'vote-position' }, element('strong', {}, positions[found] || 'Unknown'), ` · ${vote.headline}, ${vote.tally}`), billLink(bill),
      element('small', {}, `${vote.label} · ${day} · `, element('a', { href: vote.url }, 'Official record')),
      ...(vote.meaning ? [element('small', {}, vote.meaning)] : []))]
  })
  const list = items => element('ul', { role: 'list' }, ...items)
  return element('section', { id: 'votes' }, element('h2', {}, `Votes on these ${site.many}`),
    ...(rows.length ? [list(rows.slice(0, 8))] : [element('p', {}, `No recorded votes by ${member.title} on these ${site.many} yet.`)]),
    ...(rows.length > 8 ? [element('details', { className: 'week-more' }, element('summary', {}, `See all ${rows.length}`), list(rows.slice(8)))] : []))
}

function showProfile(legislature, bills, member, record) {
  document.title = `${member.title} | ${site.name}`
  const [left, top, width, height] = legislature.focus?.[member.c] || [0, 0, ...legislature.size]
  const map = element('figure', { innerHTML: `<svg viewBox="${left} ${top} ${width} ${height}" role="img" aria-label="Map of ${member.district}">${legislature.members
    .filter(other => other.c === member.c).map(other => `<path d="${other.path}"${other === member ? ' class="is-here"' : ''}/>`).join('')}</svg>` })
  map.append(element('figcaption', {}, `${member.district}, ${site.profile.lines}.`))
  const copy = element('button', { type: 'button' }, 'Copy link')
  copy.onclick = async () => {
    await navigator.clipboard.writeText(location.href)
    copy.textContent = 'Copied'
    setTimeout(() => { copy.textContent = 'Copy link' }, 1600)
  }
  const head = element('div', { className: 'profile-head' }, element('span', { className: 'member-photo' }, portrait(member)),
    element('div', {}, element('h1', {}, member.title), element('p', {}, member.represents), ...(member.note ? [element('p', {}, member.note)] : []),
      element('div', { className: 'profile-actions' }, element('a', { className: 'btn', href: site.profile.official(member) }, 'Contact on the official site'),
        ...(member.phone ? [element('a', { href: `tel:+1${member.phone.replace(/\D/g, '')}` }, member.phone)] : []), copy)))
  const own = element('section', {}, element('h2', {}, member.bills.length ? site.profile.some(member.bills.length) : site.profile.none),
    member.bills.length
      ? element('ul', { role: 'list' }, ...member.bills.map(bill => element('li', {}, billLink(bill), element('p', {}, bill.description), element('small', {}, `In ${bill.row.dataset.committee}`))))
      : element('p', {}, site.profile.nothing(member.title, bills.length)))
  const overlapping = sharing(legislature, member)
  const area = element('aside', {}, map, ...(overlapping.length ? [element('h2', {}, site.profile.area[member.c]),
    element('ul', { role: 'list' }, ...overlapping.map(other => element('li', {}, memberLink(other))))] : []))
  const profile = byId('profile')
  profile.hidden = false
  profile.append(element('p', { className: 'profile-back' }, element('a', { href: site.members }, site.profile.back)), head, element('div', { className: 'profile-record' }, own, showVotes(record, bills, member)), area)
}

try {
  const bills = await loadHomeBills()
  const legislature = await loadLegislature(bills)
  const member = legislature.members.find(({ href }) => href.endsWith(`?m=${params.get('m')}`))
  if (member) {
    const record = await fetch(site.votes).then(response => {
      if (!response.ok) throw new Error(response.status)
      return response.json()
    })
    showProfile(legislature, bills, member, record)
  }
  else {
    byId('explore').hidden = false
    const setParam = (key, value) => {
      const url = new URL(location.href)
      url.searchParams.set(key, value)
      history.replaceState(null, '', url)
    }
    createHero({
      bills, title: site.profile.ask, views: ['chamber', 'districts'],
      start: params.get('view') === 'districts' || location.hash === '#explore' ? 'districts' : 'chamber',
      allTopics: true, rotationDelay: 1750, initialTopic: params.get('topic') || 'all',
      initialChamber: params.get('chamber') in site.chambers ? params.get('chamber') : Object.keys(site.chambers)[0],
      search: text => searchBills(bills, text), askAll: q => toBills({ q }),
      select: (key, value) => toBills({ [key]: value }),
      onTopic: (topic, manual) => { if (manual) setParam('topic', topic) },
      onChamber: chamber => setParam('chamber', chamber)
    })
  }
} catch (error) {
  byId('problem').hidden = false
  throw error
}
