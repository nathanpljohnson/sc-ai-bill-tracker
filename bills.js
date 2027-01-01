import { site } from './site.js?v=question-11'

export const issues = site.issues

export const billCount = count => `${count} ${count === 1 ? site.one : site.many}`

export function normalize(text) {
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/\b([hs])[.\s]*(?:b[.\s]*)?(?=\d)/g, '$1').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bself driving( (car|vehicle)s?)?\b/g, 'driverless').replace(/\bhealthcare\b/g, 'health care').trim()
}

const synonyms = [
  ['kid', 'child', 'minor', 'teen'],
  ['doctor', 'physician', 'clinician'],
  ['hiring', 'hire', 'job', 'employ'],
  ['chatgpt', 'openai', 'chatbot'],
  ['driverless', 'autonomous', 'tesla', 'waymo', 'robotaxi'],
  ['moratorium', 'pause'],
  ['student', 'school'],
  ['electric', 'energy', 'power'],
  ['plate', 'flock'],
  ['sheriff', 'sherrif'],
  ['intimate', 'porn', 'nude'],
  ['therap', 'counsel'],
  ['social', 'facebook', 'instagram', 'tiktok']
]

export function readBills(source) {
  return [...source.querySelectorAll('.bill-group')].flatMap(section => {
    const topicName = section.querySelector('h3').firstChild.textContent.trim()
    return [...section.querySelectorAll('.bill')].map(row => {
      const link = row.querySelector('.bill-intro a')
      const proposal = row.closest('.companion-set')?.querySelector('.companion-proposal')
      const number = link.querySelector('.num')?.textContent || link.textContent.split('·').at(-1).trim()
      const words = name => (row.querySelector(name) || proposal?.querySelector(name))?.textContent || ''
      const title = row.dataset.title || proposal?.querySelector('h4').textContent || link.lastChild.textContent.trim()
      const description = words('.bill-preview')
      const [sponsor, , action] = row.querySelectorAll('.bill-facts dd')
      const date = action.querySelector('time')?.dateTime || ''
      return {
        row, title, description, short: words('.bill-short') || description, number, topicName, date, sponsorText: sponsor.textContent,
        id: link.getAttribute('href').match(/([\w-]+)\.html/)[1], color: issues[row.dataset.topic]?.[1] || '#0066cc',
        action, href: link.href, search: normalize(`${row.dataset.q} ${topicName}`).split(' '),
        titleKey: normalize(title), numberKey: normalize(number), committeeKey: normalize(row.dataset.committee),
        sponsorKey: normalize(sponsor.textContent)
      }
    })
  })
}

export function billStatus({ row: { dataset } }, fallback = '') {
  const amendment = { pending: 'Amended, changes not reviewed yet', reviewed: 'Summary covers the amendment' }[dataset.review]
  return [dataset.status || fallback, amendment, dataset.hearing && 'Hearing scheduled'].filter(Boolean).join(' · ')
}

export function searchWords(phrase) {
  const terms = phrase.split(' ').filter(Boolean)
  const stopWords = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'for', 'about', 'and', 'bill', 'bills'])
  const keywords = terms.filter(word => !stopWords.has(word))
  return keywords.length ? keywords : terms
}

export function searchBills(bills, text) {
  const words = searchWords(normalize(text))
  return bills.filter(bill => words.every(word => {
    const stem = word.length > 4 ? word.replace(/s$/, '') : word
    const stems = [stem, ...synonyms.filter(group => group.some(term => word.startsWith(term))).flat()]
    return bill.search.some(token => stems.some(stem => token.startsWith(stem))) || bill.numberKey.includes(word)
  }))
}

function distance(a, b) {
  let before
  let last = [...Array(b.length + 1).keys()]
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] !== b[j - 1]))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    [before, last] = [last, row]
  }
  return last[b.length]
}

export function fixSpelling(bills, text) {
  return normalize(text).split(' ').map(word => {
    if (word.length < 5 || /\d/.test(word) || searchBills(bills, word).length) return word
    const uses = new Map()
    for (const bill of bills) for (const token of bill.search) if (token[0] === word[0]) uses.set(token, (uses.get(token) || 0) + 1)
    const [best] = [...uses].map(([token, count]) => ({ token, count, far: Math.min(distance(word, token), distance(word, token.slice(0, word.length))) }))
      .sort((a, b) => a.far - b.far || b.count - a.count)
    return best && best.far <= (word.length < 8 ? 1 : 2) ? best.token : word
  }).join(' ')
}

let loading
export function loadLegislature(bills) {
  loading ||= fetch(site.memberData).then(response => {
    if (!response.ok) throw new Error(response.status)
    return response.json()
  }).then(data => {
    for (const member of data.members) {
      const chamber = site.chambers[member.c] || { county: 'County', city: 'City' }[member.c]
      member.href = `${site.chambers[member.c] ? site.members : `${member.c}-council.html`}?${site.address(member)}`
      member.title = site.title(member)
      member.party = { R: 'Republican', D: 'Democrat' }[member.p] || member.p
      member.district = member.r || `${chamber} District\u00a0${member.d}`
      member.represents = [member.party, member.district].filter(Boolean).join(', ')
      member.bills = bills.filter(bill => bill.row.dataset.chamber === chamber && site.involved(member, bill))
      member.surname = member.n.replace(/,? (Jr\.?|Sr\.?|II|III|IV|Ph\.D\.)$/, '').split(' ').at(-1)
      member.name = normalize(member.n).split(' ')
      member.words = [...member.name, chamber.toLowerCase(), 'district', String(member.d), (member.party || '').toLowerCase()]
    }
    // The county and city share one file. Each site lists its own council, and keeps the other for areas both represent.
    data.everyone = data.members
    data.members = data.members.filter(member => site.chambers[member.c])
    return data
  })
  return loading
}

export function findMembers(members, text) {
  const words = text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^a-z0-9]+/).filter(Boolean)
  if (!words.length) return []
  return members.filter(member => words.every(word => member.words.some(own => /\d/.test(word) ? own === word : own.startsWith(word))))
    .sort((a, b) => b.bills.length - a.bills.length)
}

export function element(name, props = {}, ...children) {
  const node = document.createElement(name)
  for (const [key, value] of Object.entries(props)) key in node ? node[key] = value : node.setAttribute(key, value)
  node.append(...children)
  return node
}

export function portrait(member) {
  if (member.photo === false) return element('span', { className: 'portrait is-initials', ariaHidden: 'true' }, `${member.n[0]}${member.surname[0]}`)
  return element('img', { className: 'portrait', alt: '', width: 125, height: 160, decoding: 'async', onerror() { this.remove() }, src: `assets/members/${member.id}.jpg` })
}

export function memberLink(member) {
  return element('a', { className: 'member-link', href: member.href }, element('span', { className: 'member-photo' }, portrait(member)),
    element('span', {}, element('strong', {}, member.title), element('span', {}, member.represents)))
}

export function billLink(bill) {
  const link = element('a', { className: 'bill-link', href: bill.href }, element('span', {}, bill.number), ` ${bill.title}`)
  link.style.setProperty('--tint', bill.color)
  return link
}

export async function loadHomeBills() {
  const response = await fetch(site.home)
  if (!response.ok) throw new Error(response.status)
  const home = new DOMParser().parseFromString(await response.text(), 'text/html')
  return readBills(home.getElementById('bill-source'))
}

export const toBills = search => { location.href = `${site.home}?${new URLSearchParams(search)}#bills` }
