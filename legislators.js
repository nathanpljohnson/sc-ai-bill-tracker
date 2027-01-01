import { billLink, element, loadLegislature, loadHomeBills, memberLink, portrait, searchBills, toBills } from './bills.js?v=question-11'
import { createHero } from './hero.js?v=question-11'
import { createMenu } from './menu.js?v=question-11'
import { place, site } from './site.js?v=question-11'

const byId = id => document.getElementById(id)
const params = new URLSearchParams(location.search)

function sharing({ everyone, size: [width, height] }, member) {
  const pen = document.createElement('canvas').getContext('2d')
  const mine = new Path2D(member.path)
  const others = everyone.filter(other => other.c !== member.c).map(other => ({ other, path: new Path2D(other.path), hits: 0 }))
  let total = 0
  for (let x = 0; x < width; x += 2) for (let y = 0; y < height; y += 2) {
    if (!pen.isPointInPath(mine, x, y)) continue
    total++
    for (const match of others) if (pen.isPointInPath(match.path, x, y)) match.hits++
  }
  return others.filter(({ hits }) => hits / total > .03).sort((a, b) => b.hits - a.hits).map(({ other }) => other)
}

const positions = { yes: 'Yes', no: 'No', abstained: 'Abstained or recused', present: 'Present', away: 'Absent', absent: 'Excused absence', 'not voting': 'Did not vote' }

const dayOf = vote => new Date(`${vote.time.slice(0, 10)}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

function votesBy(record, bills, member) {
  return record.votes.filter(vote => vote.chamber === site.chambers[member.c]).flatMap(vote => {
    const bill = bills.find(({ id }) => id === vote.bill)
    const found = Object.keys(vote.positions).find(group => vote.positions[group].includes(member.id))
    // A committee vote only covers its own members. A floor vote can count someone without naming them.
    if (!bill || (!found && (vote.kind === 'committee' || !vote.unnamed))) return []
    return [{ said: positions[found] || 'Unknown', vote, bill }]
  })
}

function showVotes(record, bills, member) {
  const rows = votesBy(record, bills, member).map(({ said, vote, bill }) =>
    element('li', {}, element('p', { className: 'vote-position' }, element('strong', {}, said), ` · ${vote.headline}, ${vote.tally}`), billLink(bill),
      element('small', {}, `${vote.label} · ${dayOf(vote)} · `, element('a', { href: vote.url }, 'Official record')),
      ...(vote.meaning ? [element('small', {}, vote.meaning)] : [])))
  const list = items => element('ul', { role: 'list' }, ...items)
  return element('section', { id: 'votes' }, element('h2', {}, `Votes on these ${site.many}`),
    ...(rows.length ? [list(rows.slice(0, 8))] : [element('p', {}, `No recorded votes by ${member.title} on these ${site.many} yet.`)]),
    ...(rows.length > 8 ? [element('details', { className: 'week-more' }, element('summary', {}, `See all ${rows.length}`), list(rows.slice(8)))] : []))
}

function voter(key, record, members) {
  const member = members.find(({ id }) => id === key)
  const name = member?.n || record.names[key].name
  const face = portrait(member || { id: key, n: name })
  return element('li', {}, member ? element('a', { href: member.href }, face, name)
    : element('span', {}, face, name, element('small', {}, 'Until January 2027')))
}

// The question moves through what the council voted on until someone picks one.
function showBallots(record, bills, members, chosen, onChoose) {
  const voted = new Map()
  for (const vote of record.votes.filter(vote => vote.chamber === site.chambers[place]).sort((a, b) => b.time.localeCompare(a.time))) {
    const bill = bills.find(({ id }) => id === vote.bill)
    if (bill) voted.set(bill, [...voted.get(bill) || [], vote])
  }
  const press = (group, button) => { for (const other of group.children) other.setAttribute('aria-pressed', String(other === button)) }
  const details = element('div')
  const panel = element('section', { className: 'ballot', 'aria-label': 'What was voted on' })

  function showVote(vote) {
    details.replaceChildren(element('h3', { className: 'ballot-result' }, `${vote.headline}, ${vote.tally}`),
      element('p', {}, element('small', {}, `${vote.label} · ${dayOf(vote)} · `, element('a', { href: vote.url }, 'Official record'))),
      ...(vote.meaning ? [element('p', {}, vote.meaning)] : []),
      ...Object.entries(vote.positions).flatMap(([side, keys]) => {
        const list = element('ul', { className: 'voters', role: 'list' }, ...keys.map(key => voter(key, record, members)))
        list.style.setProperty('--vote', { yes: '#1d7a35', no: '#d30f45' }[side] || '#8e8e93')
        return [element('h4', {}, `${positions[side]} `, element('span', {}, keys.length)), list]
      }))
  }

  function showItem(bill) {
    const votes = voted.get(bill)
    const steps = element('div', { className: 'ballot-steps', role: 'group', 'aria-label': 'Choose a vote' }, ...votes.map(vote => {
      const step = vote.label.split(', ')[1] || vote.label
      const button = element('button', { type: 'button' }, step[0].toUpperCase() + step.slice(1), element('small', {}, `${vote.headline}, ${vote.tally}`))
      button.onclick = () => { press(steps, button); showVote(vote) }
      return button
    }))
    press(steps, steps.firstChild)
    panel.replaceChildren(element('h2', {}, bill.title), element('p', {}, bill.description), element('p', {}, element('a', { href: bill.href }, 'Read this item')),
      ...(votes.length > 1 ? [steps] : []), details)
    showVote(votes[0])
  }

  const choices = element('div', { className: 'ballot-choices', role: 'group', 'aria-label': 'Choose something they voted on' }, ...[...voted].map(([bill, [latest]]) => {
    const button = element('button', { type: 'button' }, element('strong', {}, bill.title), element('small', {}, `${latest.headline}, ${latest.tally} · ${dayOf(latest)}`))
    button.onclick = () => pick(bill.id)
    return button
  }))
  const items = [...voted.keys()]
  const text = element('span')
  const question = element('button', { type: 'button', className: 'ask-topic' }, text)
  const ask = element('div', { className: 'ask' }, element('h1', {}, `${site.profile.ask} `, element('span', { className: 'ask-line' }, question)))
  const menu = createMenu({ button: question, label: 'What they voted on', centered: true, onPick: pick, items: items.map(({ id, title, color }) => ({ value: id, text: title, color })) })
  let turn = Math.max(0, items.findIndex(({ id }) => id === chosen))
  let picked = items[turn].id === chosen

  function show() {
    const bill = items[turn]
    text.textContent = `${voted.get(bill)[0].ask}?`
    question.setAttribute('aria-label', `${text.textContent} Choose something else they voted on`)
    ask.style.setProperty('--tint', bill.color)
    question.style.fontSize = ''
    const scale = ask.clientWidth / question.offsetWidth
    if (scale < 1) question.style.fontSize = `${scale * .985}em`
    menu.set(bill.id)
    press(choices, choices.children[turn])
    showItem(bill)
  }

  function pick(id) {
    picked = true
    turn = items.findIndex(bill => bill.id === id)
    show()
    onChoose(id)
  }

  // Reserve room for the longest item so the page below stays still.
  function fit() {
    panel.style.minHeight = ''
    panel.style.minHeight = `${Math.max(...items.map(bill => { showItem(bill); return panel.offsetHeight }))}px`
    show()
  }

  const ballots = byId('ballots')
  const held = () => picked || menu.isOpen() || document.hidden || ask.getBoundingClientRect().bottom < 0
    || ballots.querySelector('button:hover, a:hover, :focus-visible')

  async function next() {
    if (!held()) {
      await text.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-.18em)' }], { duration: 220, easing: 'ease-in' }).finished
      if (!held()) {
        turn = (turn + 1) % items.length
        show()
        text.animate([{ opacity: 0, transform: 'translateY(.22em)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2, .8, .2, 1)' })
      }
    }
    if (!picked) setTimeout(next, 2780)
  }

  const others = bills.length - voted.size
  ballots.append(ask,
    element('p', { className: 'ballots-lead' }, 'Choose something they voted on to see what it was and who voted yes or no.'), choices, panel,
    ...(others ? [element('p', { className: 'ballots-rest' }, `We haven’t found a recorded vote on the other ${others} ${others === 1 ? site.one : site.many}. `, element('a', { href: `${site.home}#bills` }, `See all ${bills.length} ${site.many}`))] : []),
    element('h2', { className: 'council-title' }, site.profile.who))
  panel.addEventListener('click', () => { picked = true })
  fit()
  let width = innerWidth
  addEventListener('resize', () => {
    if (innerWidth === width) return
    width = innerWidth
    fit()
  })
  if (items.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(next, 2780)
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
  const own = place && !member.bills.length ? '' : element('section', {}, element('h2', {}, member.bills.length ? site.profile.some(member.bills.length) : site.profile.none),
    member.bills.length
      ? element('ul', { role: 'list' }, ...member.bills.map(bill => element('li', {}, billLink(bill), element('p', {}, bill.description), element('small', {}, `In ${bill.row.dataset.committee}`))))
      : element('p', {}, site.profile.nothing(member.title, bills.length)))
  const overlapping = sharing(legislature, member)
  const area = element('aside', {}, map, ...(overlapping.length ? [element('h2', {}, site.profile.area[member.c]),
    element('ul', { role: 'list' }, ...overlapping.map(other => element('li', {}, memberLink(other))))] : []))
  const profile = byId('profile')
  profile.hidden = false
  profile.append(element('p', { className: 'profile-back' }, element('a', { href: site.members }, site.profile.back)), head, element('div', { className: 'profile-record' }, ...(place ? [showVotes(record, bills, member), own] : [own, showVotes(record, bills, member)])), area)
}

try {
  const bills = await loadHomeBills()
  const legislature = await loadLegislature(bills)
  const member = legislature.members.find(({ href }) => href.endsWith(`?m=${params.get('m')}`))
  const record = (member || place) && await fetch(site.votes).then(response => {
    if (!response.ok) throw new Error(response.status)
    return response.json()
  })
  if (member) showProfile(legislature, bills, member, record)
  else {
    byId('explore').hidden = false
    const setParam = (key, value) => {
      const url = new URL(location.href)
      url.searchParams.set(key, value)
      history.replaceState(null, '', url)
    }
    if (place) showBallots(record, bills, legislature.members, params.get('vote'), id => setParam('vote', id))
    createHero({
      bills, title: place ? '' : site.profile.ask, rotate: !place, votesBy: place && (member => votesBy(record, bills, member)), views: ['chamber', 'districts'],
      start: params.get('view') === 'districts' || location.hash === '#explore' ? 'districts' : 'chamber',
      allTopics: true, rotationDelay: 1750, initialTopic: !place && params.get('topic') || 'all',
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
