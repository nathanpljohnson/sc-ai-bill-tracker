import { issues } from './bills.js?v=question-7'
import { createMenu } from './menu.js?v=question-7'

const svgNamespace = 'http://www.w3.org/2000/svg'
const stages = ['In committee', 'Cleared committee', 'Passed one chamber', 'Passed both chambers', 'Became law']
const blue = '#0066cc'
const parties = { R: 'Republican', D: 'Democrat' }
const chambers = { H: 'House', S: 'Senate' }
const calm = matchMedia('(prefers-reduced-motion: reduce)')

function svg(name, attributes) {
  const node = document.createElementNS(svgNamespace, name)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
  return node
}

function element(name, className, text) {
  const node = document.createElement(name)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const billCount = count => `${count} ${count === 1 ? 'bill' : 'bills'}`
const glide = t => 1 - (1 - t) ** 4
const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
const mix = (a, b, t) => a + (b - a) * t

function groupBy(bills, key) {
  const groups = new Map()
  bills.forEach((bill, index) => {
    const value = key(bill)
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(index)
  })
  return groups
}

const surname = name => name.replace(/,? (Jr\.?|Sr\.?|II|III|IV|Ph\.D\.)$/, '').split(' ').at(-1)
const sponsorNames = text => text.replace(/^(Rep\.|Senators?)\s+/, '').split(/,? and |, (?!Jr|Sr)/)
const titled = member => `${member.c === 'H' ? 'Rep.' : 'Sen.'} ${member.n}`

function shortSponsor(text) {
  const [first, ...others] = sponsorNames(text)
  return surname(first) + (others.length ? ` + ${others.length}` : '')
}

const viewNames = { wall: 'Bills', connections: 'Connections', groups: 'Groups', chamber: 'Chamber', districts: 'District map', progress: 'Progress' }

const markup = (title, views, level) => `
  <div class="hero-top">
    <div class="ask" id="ask">
      <h${level}>${title} <span class="ask-line"><button type="button" class="ask-topic" id="ask-topic"><span id="ask-text"></span></button></span></h${level}>
      <p class="hero-fact" id="hero-fact"></p>
      <div class="ask-actions">
        <button type="button" id="ask-answer" class="ask-answer"></button>
        <button type="button" id="ask-choose" class="ask-choose">Choose a topic</button>
      </div>
    </div>
    <div class="segments" id="hero-views" role="group" aria-label="Arrange the bills"${views.length > 1 ? '' : ' hidden'}>
      ${views.map(view => `<button type="button" data-view="${view}">${viewNames[view]}</button>`).join('')}
    </div>
    <div class="hero-guide">
      <p class="hero-caption" id="hero-caption" aria-live="polite"></p>
      <div class="segments is-small" id="hero-options" role="group" aria-label="Choose what to show" hidden></div>
    </div>
  </div>
  <div class="hero-body">
    <div class="hero-stage" id="hero-stage">
      <svg class="hero-drawing" id="hero-drawing" aria-hidden="true"></svg>
      <div class="hero-tiles" id="hero-tiles" role="group" aria-label="Bills. Use the arrow keys to move between them."></div>
      <div class="hero-labels" id="hero-labels"></div>
      <div class="hero-card" id="hero-card" hidden></div>
    </div>
    <div class="hero-panel" id="hero-panel" hidden>
      <label for="hero-picker">Find a legislator</label>
      <select id="hero-picker"><option value="">Choose a name</option></select>
      <button type="button" id="hero-whole-state" hidden>Show the whole state</button>
      <div id="hero-people" aria-live="polite"></div>
    </div>
  </div>`

export function createHero({ bills, search, askAll, select, title, views: names, start = names[0], level = 1, allTopics = false, initialTopic, onTopic = () => {}, rotate = true, rotationDelay = 2700, topicFadeOut = 220, topicFadeIn = 420, stopOnPageInteraction = false, initialChamber = 'H', onChamber = () => {} }) {
  const byId = id => document.getElementById(id)
  const hero = byId('hero')
  hero.innerHTML = markup(title, names, level)
  const stage = byId('hero-stage')
  const drawing = byId('hero-drawing')
  const labels = byId('hero-labels')
  const tiles = byId('hero-tiles')
  const card = byId('hero-card')
  const caption = byId('hero-caption')
  const options = byId('hero-options')
  const panel = byId('hero-panel')
  const people = byId('hero-people')
  const picker = byId('hero-picker')
  const wholeState = byId('hero-whole-state')
  const ask = byId('ask')
  const topicButton = byId('ask-topic')
  const topicText = byId('ask-text')
  const answer = byId('ask-answer')
  const views = byId('hero-views')
  const tabs = [...views.querySelectorAll('button')]

  const topicOf = bill => bill.row.dataset.topic
  const committeeOf = bill => bill.row.dataset.committee || 'No committee listed'
  const byTopic = groupBy(bills, topicOf)
  const color = topic => issues[topic]?.[1] || blue
  const prompts = [...byTopic.keys()].filter(topic => allTopics || issues[topic]?.[0] !== null)
    .map(topic => ({ topic, text: issues[topic]?.[0] || bills[byTopic.get(topic)[0]].topicName.toLowerCase(), color: color(topic) }))
  prompts.sort((a, b) => Object.keys(issues).indexOf(a.topic) - Object.keys(issues).indexOf(b.topic))
  if (allTopics) {
    prompts.unshift({ topic: 'all', text: 'artificial intelligence', color: '#1d1d1f' })
  }


  const wallOrder = [...byTopic].sort((a, b) =>
    (issues[a[0]]?.[0] === null) - (issues[b[0]]?.[0] === null) || b[1].length - a[1].length).flatMap(([, indexes]) => indexes)

  const indexesFor = topic => topic === 'all' ? wallOrder : byTopic.get(topic)

  const chosen = { groups: 'topic', chamber: initialChamber, districts: initialChamber }
  const choices = {
    groups: [['topic', 'Topic'], ['committee', 'Committee'], ['chamber', 'House or Senate'], ['sponsor', 'Sponsor']],
    chamber: [['H', 'House'], ['S', 'Senate']],
    districts: [['H', 'House'], ['S', 'Senate']]
  }

  let view
  let threads = []
  let labelled = []
  let places = []
  let frame
  let touch = false
  let pinned
  let current = wallOrder[0]
  let shown = wallOrder
  let detailed = false
  let wallWidth = 0
  let wallHeight = 0
  let legislature
  let selected = []
  let map

  const marks = bills.map((bill, index) => {
    const link = element('a', 'tile')
    link.href = bill.href
    link.tabIndex = index === current ? 0 : -1
    link.setAttribute('aria-label', `${bill.number}, ${bill.title}. ${bill.topicName}. ${committeeOf(bill)}`)
    const title = element('strong', 'tile-title', bill.title)
    const text = element('span', 'tile-text', bill.description)
    const body = element('span', 'tile-body')
    body.append(title, text)
    link.append(element('span', 'tile-number', bill.number), body)
    link.classList.add('is-away')
    return { link, title, text, x: stage.clientWidth / 2, y: 140, w: 60, h: 40 }
  })

  tiles.append(...wallOrder.map(index => marks[index].link))

  function place({ link, x, y, w, h }) {
    link.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`
    link.style.width = `${w}px`
    link.style.height = `${h}px`
  }

  function move(targets, { duration = 850, stagger = 7 } = {}) {
    cancelAnimationFrame(frame)
    const from = marks.map(({ x, y, w, h }) => ({ x, y, w, h }))
    const jump = calm.matches || document.hidden || !duration
    const start = performance.now()
    function draw(now) {
      let busy = false
      targets.forEach((target, index) => {
        const mark = marks[index]
        const t = jump ? 1 : Math.max(0, Math.min(1, (now - start - (target.delay ?? index * stagger)) / duration))
        if (t < 1) busy = true
        if (target.ride && t < 1) {
          const lead = .4
          const point = target.ride(t < lead ? 0 : ease((t - lead) / (1 - lead)))
          const u = glide(Math.min(1, t / lead))
          mark.x = mix(from[index].x, point.x, u)
          mark.y = mix(from[index].y, point.y, u)
          mark.w = mix(from[index].w, target.w, u)
          mark.h = mix(from[index].h, target.h, u)
        } else {
          const u = glide(t)
          for (const key of ['x', 'y', 'w', 'h']) mark[key] = mix(from[index][key], target[key], u)
        }
        place(mark)
        if (target.ride) {
          for (const line of threads[index]) {
            line.style.strokeDashoffset = t < .4 ? 1 : 1 - ease((t - .4) / .6)
            if (t === 1) line.style.strokeDasharray = 'none'
          }
        }
      })
      if (busy) frame = requestAnimationFrame(draw)
    }
    if (jump) draw(start)
    else frame = requestAnimationFrame(draw)
  }

  // Highlighting: one topic, search or bill at a time

  let asked = []
  let askedColor = blue

  function light(indexes, tint) {
    const lit = new Set(indexes)
    stage.style.setProperty('--tint', tint)
    marks.forEach(({ link }, index) => link.classList.toggle('is-on', lit.has(index)))
    threads.forEach(([, line], index) => line.classList.toggle('is-on', lit.has(index)))
    for (const { node, indexes } of labelled) node.classList.toggle('is-on', indexes.some(index => lit.has(index)))
    for (const { node, member } of places) node.classList.toggle('is-on', member.bills.some(index => lit.has(index)))
  }

  function rest() {
    light(asked, askedColor)
  }

  function hideCard() {
    card.hidden = true
    pinned = undefined
  }

  function placeCard(x, top, bottom) {
    card.hidden = false
    const half = card.offsetWidth / 2
    const above = top - card.offsetHeight - 10
    card.style.left = `${Math.max(half, Math.min(stage.clientWidth - half, x))}px`
    card.style.top = `${above < -60 ? bottom + 10 : above}px`
  }

  function present(index) {
    if (view === 'wall' && detailed) light([index], color(topicOf(bills[index])))
    else showBill(index)
  }

  function showBill(index, x, y) {
    const bill = bills[index]
    const mark = marks[index]
    const topic = element('p', 'hero-card-topic', bill.topicName)
    card.style.setProperty('--tint', color(topicOf(bill)))
    card.replaceChildren(
      topic,
      element('p', 'hero-card-title', bill.title),
      element('p', 'hero-card-text', bill.description),
      element('p', 'hero-card-facts', `${bill.number} · ${bill.sponsorText} · ${committeeOf(bill)}`)
    )
    if (touch) {
      const link = element('a', 'hero-card-link', 'Open this bill')
      link.href = bill.href
      card.append(link)
    }
    card.classList.remove('is-member')
    card.classList.toggle('is-touch', touch)
    if (x === undefined) placeCard(mark.x, mark.y - mark.h / 2, mark.y + mark.h / 2)
    else placeCard(x, y, y + 10)
    light([index], color(topicOf(bill)))
  }

  function portrait(member) {
    const image = element('img', 'portrait')
    image.alt = ''
    image.width = 125
    image.height = 160
    image.decoding = 'async'
    image.addEventListener('error', () => image.remove())
    image.src = `assets/members/${member.id}.jpg`
    return image
  }

  const represents = member => `${parties[member.p] || member.p}, ${chambers[member.c]} District ${member.d}`

  function showMember(member, x, top, bottom) {
    const text = element('div')
    text.append(element('p', 'hero-card-title', titled(member)), element('p', 'hero-card-facts', represents(member)))
    const shown = member.bills.slice(0, member.bills.length > 4 ? 3 : 4)
    text.append(...shown.map(index => {
      const bill = element(touch ? 'a' : 'p', 'hero-card-bill', bills[index].title)
      if (touch) bill.href = bills[index].href
      return bill
    }))
    if (member.bills.length > shown.length) text.append(element('p', 'hero-card-facts', `and ${member.bills.length - shown.length} more`))
    if (!shown.length) text.append(element('p', 'hero-card-facts', 'No bills on this list'))
    card.replaceChildren(portrait(member), text)
    card.classList.toggle('is-touch', touch)
    card.classList.add('is-member')
    placeCard(x, top, bottom)
  }

  function stagePoint(event) {
    const box = stage.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }

  marks.forEach(({ link }, index) => {
    link.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') present(index)
    })
    link.addEventListener('pointerleave', event => {
      if (event.pointerType === 'touch') return
      hideCard()
      rest()
    })
    link.addEventListener('focus', () => {
      current = index
      if (link.matches(':focus-visible')) present(index)
    })
    link.addEventListener('blur', () => {
      if (pinned !== undefined) return
      hideCard()
      rest()
    })
    link.addEventListener('click', event => {
      if (!touch || (view === 'wall' && detailed) || !event.detail || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      pinned = index
      showBill(index)
    })
  })
  tiles.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    marks[current].link.tabIndex = -1
    current = shown[(shown.indexOf(current) + step + shown.length) % shown.length]
    marks[current].link.tabIndex = 0
    marks[current].link.focus()
  })
  document.addEventListener('pointerdown', event => {
    touch = event.pointerType === 'touch'
    if (card.hidden || card.contains(event.target)) return
    hideCard()
    rest()
  }, true)
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || card.hidden) return
    hideCard()
    rest()
  })

  function addLabel({ text, x, y, width, className = '', indexes, count = indexes?.length, onSelect }) {
    const node = element(onSelect ? 'button' : 'div', `hero-label ${className}`)
    if (onSelect) {
      node.type = 'button'
      node.addEventListener('click', onSelect)
    }
    node.style.left = `${x}px`
    node.style.top = `${y}px`
    node.style.width = `${width}px`
    node.append(element('span', '', text))
    if (indexes) {
      labelled.push({ node, indexes })
      node.setAttribute('aria-label', `${text}, ${billCount(count)}`)
      const tints = new Set(indexes.map(index => color(topicOf(bills[index]))))
      const on = event => {
        if (event.pointerType !== 'touch') light(indexes, tints.size === 1 ? [...tints][0] : blue)
      }
      node.addEventListener('pointerenter', on)
      node.addEventListener('focus', on)
      node.addEventListener('pointerleave', rest)
      node.addEventListener('blur', rest)
    }
    labels.append(node)
  }

  // Views. Each draws itself and returns its height and one target per bill.

  const narrow = () => stage.clientWidth < 700

  function wall(width) {
    const small = narrow()
    const gap = small ? 8 : 12
    const count = shown.length
    const usual = small ? 396 : 284
    const single = Math.min(6, Math.floor((width + gap) / 212))
    const rows = small ? Math.ceil(count / (count <= 3 ? 1 : count <= 6 ? 2 : 3))
      : count <= single ? 1 : Math.max(2, Math.ceil(count / Math.floor((width + gap) / 150)))
    const columns = small ? (count <= 3 ? 1 : count <= 6 ? 2 : 3) : Math.ceil(count / rows)
    const w = Math.min(count === 1 ? 460 : 340, (width - gap * (columns - 1)) / columns) || 0
    detailed = small ? columns === 1 : rows === 1
    const targets = marks.map(({ x, y, w, h }) => ({ x, y, w, h }))
    const inset = detailed ? 18 : small && columns === 3 ? 9 : 13
    tiles.dataset.detail = detailed ? 'full' : small && columns === 3 ? 'tight' : 'title'
    tiles.style.setProperty('--inset', `${inset}px`)
    tiles.style.setProperty('--card', `${w - inset * 2}px`)
    const titles = shown.map(index => marks[index].title)
    for (const title of titles) title.style.webkitLineClamp = 'none'
    const h = Math.max(inset * 2 + (detailed ? 72 : 22) + Math.max(0, ...titles.map(title => title.offsetHeight)), Math.min(small ? 190 : usual, (usual - gap * (rows - 1)) / rows))
    const height = Math.max(usual, rows * (h + gap) - gap)
    if (wallWidth !== width) [wallWidth, wallHeight] = [width, usual]
    if (!typed) wallHeight = Math.max(wallHeight, height)
    shown.forEach((index, order) => {
      const row = Math.floor(order / columns)
      const inRow = Math.min(columns, count - row * columns)
      const left = (width - inRow * (w + gap) + gap) / 2
      targets[index] = { x: left + (order % columns) * (w + gap) + w / 2, y: row * (h + gap) + h / 2, w, h, delay: 90 + order * 35 }
      const { title, text } = marks[index]
      const room = h - inset * 2 - 22
      if (detailed) text.style.webkitLineClamp = Math.max(1, Math.floor((room - title.offsetHeight - 6) / parseFloat(getComputedStyle(text).lineHeight)))
    })
    return { targets, height: Math.max(wallHeight, height), mode: 'card' }
  }

  function connections(width) {
    const small = narrow()
    const height = small ? 740 : Math.max(500, Math.min(600, innerHeight - 260))
    const left = small ? Math.max(96, width * .3) : Math.min(230, width * .22)
    const right = small ? width * .66 : width - Math.min(310, width * .3)
    const topicNodes = [...byTopic].map(([value, indexes]) => ({ name: bills[indexes[0]].topicName, indexes, key: 'topic', value }))
    const rank = new Map(topicNodes.flatMap((node, order) => node.indexes.map(index => [index, order])))
    const committeeNodes = [...groupBy(bills, committeeOf)].map(([name, indexes]) => ({
      name, indexes, key: 'committee', value: name, rank: indexes.reduce((total, index) => total + rank.get(index), 0) / indexes.length
    })).sort((a, b) => a.rank - b.rank)
    const gap = small ? 12 : 10
    const least = small ? 46 : width < 900 ? 34 : 20
    const span = (nodes, pitch) => nodes.reduce((total, node) => total + Math.max(least, node.indexes.length * pitch) + gap, -gap)
    let pitch = 12
    while (pitch > 3 && Math.max(span(topicNodes, pitch), span(committeeNodes, pitch)) > height) pitch -= .1

    const ends = marks.map(() => ({}))
    function stack(nodes, side, order) {
      let y = (height - span(nodes, pitch)) / 2
      for (const node of nodes) {
        const slot = Math.max(least, node.indexes.length * pitch)
        const top = y + (slot - node.indexes.length * pitch) / 2;
        [...node.indexes].sort(order).forEach((index, at) => { ends[index][side] = top + (at + .5) * pitch })
        node.y = y + slot / 2
        y += slot + gap
      }
    }
    const committeeRank = index => committeeNodes.findIndex(node => node.indexes.includes(index))
    stack(topicNodes, 'from', (a, b) => committeeRank(a) - committeeRank(b) || a - b)
    stack(committeeNodes, 'to', (a, b) => a - b)

    const bend = (right - left) * .5
    const above = svg('g', {})
    threads = ends.map(({ from, to }, index) => {
      const [thread, litThread] = ['thread', 'thread-lit'].map(name => {
        const line = svg('path', {
          class: name, d: `M${left} ${from}C${left + bend} ${from} ${right - bend} ${to} ${right} ${to}`,
          'stroke-width': Math.max(2, pitch - 1.5), pathLength: 1
        })
        line.style.strokeDasharray = line.style.strokeDashoffset = 1
        return line
      })
      thread.addEventListener('pointermove', event => {
        if (event.pointerType !== 'touch') showBill(index, ...stagePoint(event))
      })
      thread.addEventListener('pointerleave', event => {
        if (event.pointerType === 'touch') return
        hideCard()
        rest()
      })
      thread.addEventListener('click', event => {
        if (!touch) {
          location.href = bills[index].href
          return
        }
        pinned = index
        showBill(index, ...stagePoint(event))
      })
      drawing.append(thread)
      above.append(litThread)
      return [thread, litThread]
    })
    drawing.append(above)
    for (const node of topicNodes) {
      addLabel({
        text: node.name, x: 0, y: node.y, width: left - 14, className: 'is-end', indexes: node.indexes,
        onSelect: () => select(node.key, node.value)
      })
    }
    for (const node of committeeNodes) {
      addLabel({
        text: node.name, x: right + 16, y: node.y, width: width - right - 16, indexes: node.indexes,
        onSelect: () => select(node.key, node.value)
      })
    }
    const targets = ends.map(({ from, to }) => ({
      x: right + 2, y: to, w: 4, h: Math.max(2, pitch - 1.5),
      ride: t => {
        const a = (1 - t) ** 3
        const b = 3 * t * (1 - t) ** 2
        const c = 3 * t * t * (1 - t)
        const d = t ** 3
        return { x: a * left + b * (left + bend) + c * (right - bend) + d * right, y: (a + b) * from + (c + d) * to }
      }
    }))
    return { targets, height, mode: 'bar' }
  }

  const groupings = {
    topic: { groups: () => new Map([...byTopic].map(([value, list]) => [bills[list[0]].topicName, list])), label: 216, pick: (_, list) => select('topic', topicOf(bills[list[0]])) },
    committee: { groups: () => groupBy(bills, committeeOf), label: 290, pick: name => select('committee', name) },
    chamber: { groups: () => groupBy(bills, bill => bill.row.dataset.chamber), label: 90, pick: name => select('chamber', name) },
    sponsor: { groups: () => groupBy(bills, bill => bill.sponsorText), label: 130, short: shortSponsor, total: name => search(sponsorNames(name).join(' ')).length, pick: name => askAll(sponsorNames(name).join(' ')) }
  }

  function groups(width) {
    const small = narrow()
    const { groups: make, label, short = text => text, total = (_, indexes) => indexes.length, pick } = groupings[chosen.groups]
    const entries = [...make()].sort((a, b) => b[1].length - a[1].length)
    const columns = !small && entries.length > 14 ? 2 : 1
    const gutter = 56
    const columnWidth = (width - gutter * (columns - 1)) / columns
    const labelWidth = small ? Math.min(label, 112) : label
    const w = small ? 13 : 54
    const h = small ? 22 : 30
    const gap = small ? 3 : 6
    const per = Math.floor((columnWidth - labelWidth - 34) / (w + gap))
    const half = Math.ceil(entries.length / columns)
    const targets = []
    let height = 0
    for (let column = 0; column < columns; column++) {
      let y = 0
      for (const [name, indexes] of entries.slice(column * half, (column + 1) * half)) {
        const left = column * (columnWidth + gutter)
        const lines = Math.ceil(indexes.length / per)
        const row = Math.max(small ? 42 : 0, lines * (h + gap) - gap + (small ? 18 : 16))
        const top = y + (row - lines * (h + gap) + gap) / 2
        addLabel({
          text: short(name), x: left, y: y + row / 2, width: labelWidth - 14, indexes, count: total(name, indexes), onSelect: () => pick(name, indexes)
        })
        const end = left + labelWidth + Math.min(per, indexes.length) * (w + gap)
        const shared = total(name, indexes) - indexes.length
        addLabel({ text: shared ? `${indexes.length} + ${shared} shared` : indexes.length, x: end + 6, y: y + row / 2, width: shared ? 90 : 30, className: 'is-count' })
        indexes.forEach((index, order) => {
          targets[index] = {
            x: left + labelWidth + (order % per) * (w + gap) + w / 2, y: top + Math.floor(order / per) * (h + gap) + h / 2, w, h
          }
        })
        y += row
        drawing.append(svg('path', { class: 'rule', d: `M${left} ${y}h${columnWidth}` }))
      }
      height = Math.max(height, y)
    }
    return { targets, height: height + 1, mode: small ? 'bar' : 'chip' }
  }

  function progress(width) {
    const small = width < 1080
    const byStage = groupBy(bills, bill => bill.row.dataset.stage)
    const targets = []
    const gap = small ? 8 : 12
    const pad = narrow() ? 14 : 18
    const between = small ? 5 : 6
    const fits = Math.floor((width - pad * 2 + between) / (47 + between))
    const w = small ? (width - pad * 2 - between * (fits - 1)) / fits : 54
    const h = 30
    const most = Math.max(...stages.map(name => byStage.get(name)?.length || 0))
    const wide = small ? width : (width - gap * 4) * .36
    const widths = stages.map(name => small || byStage.get(name)?.length === most ? wide : (width - gap * 4 - wide) / 4)
    const head = small ? 58 : 104
    const across = name => Math.floor((widths[stages.indexOf(name)] - pad * 2 + between) / (w + between) + .01)
    const need = stages.map(name => {
      const count = byStage.get(name)?.length || 0
      return head + (count ? Math.ceil(count / across(name)) * (h + between) - between + pad : 0)
    })
    const tallest = Math.max(...need)
    let y = 0
    let x = 0
    stages.forEach((name, order) => {
      const indexes = byStage.get(name) || []
      const left = x
      const boxWidth = widths[order]
      const boxHeight = small ? need[order] : tallest
      drawing.append(svg('rect', { class: 'step', x: left, y, width: boxWidth, height: boxHeight, rx: 16 }))
      addLabel({ text: indexes.length, x: small ? left + boxWidth - pad - 60 : left + pad, y: y + (small ? 29 : 42), width: 60, className: `is-figure${small ? ' is-stacked' : ''}${indexes.length ? '' : ' is-none'}` })
      addLabel({ text: name, x: left + pad, y: y + (small ? 29 : 78), width: boxWidth - pad - (small ? pad + 60 : 4), className: indexes.length ? 'is-step' : 'is-step is-none' })
      indexes.forEach((index, at) => {
        targets[index] = { x: left + pad + (at % across(name)) * (w + between) + w / 2, y: y + head + Math.floor(at / across(name)) * (h + between) + h / 2, w, h }
      })
      if (small) y += boxHeight + gap
      else x += boxWidth + gap
    })
    return { targets, height: small ? y - gap : tallest, mode: 'chip' }
  }

  function atHome(locate, size) {
    const targets = marks.map(() => ({ x: stage.clientWidth / 2, y: 0, ...size }))
    for (const member of legislature.members) {
      const [x, y] = locate(member)
      for (const index of member.home) targets[index] = { x, y, ...size }
    }
    return targets
  }

  const rostrums = {
    H: { d: 'M227 752H580Q594 752 594 738V706Q594 688 612 688H709Q727 688 727 706V738Q727 752 741 752H1097Q1111 752 1111 766V806Q1111 820 1097 820H227Q213 820 213 806V766Q213 752 227 752Z', name: 'Speaker', x: 660, y: 786 },
    S: { d: 'M405 556L447 550Q500 532 546 526V508H770V526Q820 530 866 548L908 556V583H900V611H872Q760 566 657 565Q550 566 442 610H414V580H405Z', name: 'President', x: 657, y: 540 }
  }

  function chamber(width) {
    const small = narrow()
    const which = chosen.chamber
    const [left, top, across] = legislature.rooms[which].box
    // Some rows sit too close together for faces, so they are spread apart. Seat order is unchanged.
    const [stretch, down, radius] = which === 'H' ? [1.24, 705, 25.5] : small ? [1.4, 728, 33] : [1, 520, 30]
    const pad = small ? 12 : 32
    // On a phone the two sides of the House stack, because 16 faces do not fit across.
    const stacked = small && which === 'H'
    const k = stacked ? Math.min((width - pad * 2) / 516, .72) : Math.min((width - pad * 2) / across, small ? 9 : .92)
    const inset = (width - across * k) / 2
    const side = 528 * k + 40
    const height = stacked ? pad * 2 + side * 2 + 76 : down * k + pad * 2
    const spot = ([x, y]) => {
      if (!stacked) return [inset + (x - left) * k, pad + (y - top) * stretch * k]
      if (y > 600) return [width / 2, pad + side * 2 + 26]
      const right = x > 660
      return [width / 2 + (x - (right ? 960 : 356.3)) * k, pad + (right ? side : 0) + 32 + (y - 149) * stretch * k + radius * k]
    }
    drawing.append(svg('rect', { class: 'room', x: 0, y: 0, width, height, rx: small ? 16 : 22 }))
    const { d, name, x, y } = rostrums[which]
    const caption = (text, x, y, size) => {
      const node = svg('text', { class: 'rostrum-name', x, y, 'font-size': size })
      node.textContent = text
      return node
    }
    if (stacked) {
      const base = pad + side * 2
      drawing.append(caption('Left side', width / 2, pad + 14, 13), caption('Right side', width / 2, pad + side + 14, 13),
        svg('rect', { class: 'rostrum', x: width / 2 - 70, y: base, width: 140, height: 76, rx: 12 }), caption(name, width / 2, base + 64, 13))
    } else {
      const room = svg('g', { transform: `translate(${inset - left * k} ${pad - top * k}) scale(${k})` })
      const spread = which === 'S' ? stretch : 1
      room.append(svg('path', { class: 'rostrum', d, transform: `translate(0 ${top * (1 - spread)}) scale(1 ${spread})` }),
        caption(name, x, top + (y - top) * spread + 6, small ? 34 : 17))
      drawing.append(room)
    }
    const compact = small && !stacked
    const members = legislature.members.filter(member => member.c === which).sort((a, b) => a.seat[1] - b.seat[1])
    members.forEach((member, order) => {
      const [cx, cy] = spot(member.seat)
      const sponsor = member.bills.length > 0
      const node = element('div', `seat${sponsor ? ' has-bills' : ''}${compact ? ' is-compact' : ''}`)
      const size = 2 * (compact ? (sponsor ? 13 : 10) : radius * k)
      Object.assign(node.style, { left: `${cx}px`, top: `${cy}px`, width: `${size}px`, height: `${size}px`, animationDelay: `${order * 420 / members.length}ms` })
      node.setAttribute('aria-hidden', 'true')
      node.append(portrait(member))
      if (sponsor && !compact) node.append(element('span', 'seat-count', member.bills.length))
      labels.append(node)
      places.push({ node, member, cx, cy })
    })
    const reach = radius * k
    const cover = svg('rect', { class: 'cover', x: 0, y: 0, width, height })
    const nearest = event => {
      const [px, py] = stagePoint(event)
      const found = places.reduce((best, seat) => {
        const far = Math.hypot(seat.cx - px, seat.cy - py)
        return far < best.far ? { far, seat } : best
      }, { far: small ? 24 : reach * 1.25 }).seat
      cover.style.cursor = found ? 'pointer' : ''
      return found
    }
    cover.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return
      const seat = nearest(event)
      hover(seat && [seat.member])
      if (seat) showMember(seat.member, seat.cx, seat.cy - reach * 1.6, seat.cy + reach * 1.6)
      else hideCard()
    })
    cover.addEventListener('pointerleave', () => {
      hover()
      hideCard()
    })
    cover.addEventListener('click', event => {
      const seat = nearest(event)
      if (!seat) return
      choose([seat.member])
      if (touch) showMember(seat.member, seat.cx, seat.cy - reach * 1.6, seat.cy + reach * 1.6)
    })
    drawing.append(cover)
    const other = [width / 2, height]
    return { targets: atHome(member => member.c === which ? spot(member.seat) : other, { w: reach * 2, h: reach * 2 }), height, mode: 'home' }
  }

  function hover(members = []) {
    for (const { node, member } of places) node.classList.toggle('is-hovered', members.includes(member))
  }

  function districts(width) {
    const small = narrow()
    const which = chosen.districts
    const [mapWidth, mapHeight] = legislature.size
    const height = Math.min(width * mapHeight / mapWidth, small ? 400 : Math.max(460, Math.min(680, innerHeight - 215)))
    const fit = height / mapHeight
    map = { width, height, fit, left: (width - mapWidth * fit) / 2, k: 1, x: 0, y: 0 }
    map.shapes = svg('g', { class: 'district-map' })
    for (const chamberCode of [which === 'H' ? 'S' : 'H', which]) {
      for (const member of legislature.members.filter(member => member.c === chamberCode)) {
        member.shape = svg('path', { d: member.path, class: chamberCode === which ? 'district' : 'district is-under' })
        if (member.bills.length) member.shape.classList.add('has-bills')
        if (chamberCode === which) places.push({ node: member.shape, member })
        map.shapes.append(member.shape)
      }
    }
    drawing.append(map.shapes)
    const at = event => {
      const [x, y] = stagePoint(event)
      const point = new DOMPoint((x - map.left - map.x) / map.fit / map.k, (y - map.y) / map.fit / map.k)
      return legislature.members.filter(member => member.shape.isPointInFill(point)).sort((a, b) => (b.c === which) - (a.c === which))
    }
    map.shapes.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return
      const [member] = at(event)
      if (!member) return
      const [x, y] = stagePoint(event)
      hover([member])
      showMember(member, x, y - 6, y + 14)
    })
    map.shapes.addEventListener('pointerleave', () => {
      hover()
      hideCard()
    })
    map.shapes.addEventListener('click', event => {
      const found = at(event)
      if (found.length) choose(found)
    })
    if (selected.length) zoom()
    aim()
    return { targets: atHome(member => project(...member.at), { w: 16, h: 16 }), height, mode: 'home' }
  }

  function project(x, y) {
    return [map.left + x * map.fit * map.k + map.x, y * map.fit * map.k + map.y]
  }

  function zoom() {
    const area = selected[0].shape.getBBox()
    map.k = Math.max(1, Math.min(8, .5 * Math.min(map.width / (area.width * map.fit), map.height / (area.height * map.fit))))
    map.x = map.width / 2 - map.left - (area.x + area.width / 2) * map.fit * map.k
    map.y = map.height / 2 - (area.y + area.height / 2) * map.fit * map.k
  }

  function aim() {
    map.shapes.style.transform = `translate(${map.left + map.x}px, ${map.y}px) scale(${map.fit * map.k})`
    labels.replaceChildren()
    for (const [name, x, y] of legislature.cities) {
      const [cx, cy] = project(x, y)
      if (cx < 8 || cx > map.width - 8 || cy < 10 || cy > map.height - 10) continue
      const flip = cx + 90 > map.width
      addLabel({ text: name, x: flip ? cx - 98 : cx + 8, y: cy, width: 90, className: flip ? 'is-city is-end' : 'is-city' })
    }
  }

  const layouts = { wall, connections, groups, chamber, districts, progress }

  const most = key => [...groupBy(bills, key)].sort((a, b) => b[1].length - a[1].length)[0]
  const captions = {
    wall: () => typed ? (asked.length ? 'Select a bill to see what it would do.' : 'Try a bill number, a sponsor or a broader word.') : issues[prompts[turn].topic]?.[2] || '',
    connections: () => 'Each line is one bill, from its topic to its committee.',
    groups: () => ({
      topic: () => { const [name, list] = most(bill => bill.topicName); return `${name} lead with ${billCount(list.length)}.` },
      committee: () => { const [name, list] = most(committeeOf); return `${name} has the most, with ${billCount(list.length)}.` },
      chamber: () => 'Where each bill started. Matching House and Senate versions count separately.',
      sponsor: () => { const [name, list] = most(bill => bill.sponsorText); return `${name.replace(/"[^"]*" /, '')} introduced the most, with ${billCount(list.length)}.` }
    })[chosen.groups](),
    chamber: () => {
      const members = legislature.members.filter(member => member.c === chosen.chamber)
      const count = members.filter(member => member.bills.length).length
      const who = chosen.chamber === 'H' ? 'representatives' : 'senators'
      return asked.length === bills.length
        ? `${count} of ${members.length} ${who} introduced tracked AI bills.`
        : 'Topic-colored rings mark sponsors of the selected bills.'
    },
    districts: () => 'Select where you live to see your representative and senator.',
    progress: () => {
      const waiting = bills.filter(bill => bill.row.dataset.stage === stages[0]).length
      return waiting === bills.length ? `All ${bills.length} bills are still at the first step.` : `${waiting} of ${bills.length} bills are still at the first step.`
    }
  }

  function slide(group) {
    const on = group.querySelector('[aria-pressed="true"]')
    if (!on) return
    for (const [key, value] of [['x', on.offsetLeft], ['y', on.offsetTop], ['w', on.offsetWidth], ['h', on.offsetHeight]]) {
      group.style.setProperty(`--${key}`, `${value}px`)
    }
  }

  function renderOptions() {
    const list = choices[view]
    options.hidden = !list
    if (!list) return
    options.classList.toggle('chamber-switch', view === 'chamber' || view === 'districts')
    options.setAttribute('aria-label', view === 'chamber' || view === 'districts' ? 'Choose a chamber' : 'Choose what to show')
    if (options.dataset.view !== view) {
      options.dataset.view = view
      options.replaceChildren(...list.map(([value, text]) => {
        const button = element('button', '', text)
        button.type = 'button'
        button.dataset.value = value
        if (view === 'chamber' || view === 'districts') {
          button.textContent = text === 'House' ? 'House of Representatives' : 'Senate'
        }
        button.addEventListener('click', () => {
          chosen[view] = value
          if (view === 'chamber' || view === 'districts') onChamber(value)
          selected = []
          show(view)
        })
        return button
      }))
    }
    for (const button of options.children) button.setAttribute('aria-pressed', String(button.dataset.value === chosen[view]))
    slide(options)
  }

  let request = 0
  async function show(name, { quick = false } = {}) {
    const turn = ++request
    const seated = name === 'chamber' || name === 'districts'
    if (seated && !legislature) {
      try {
        await loadLegislature()
      } catch {
        caption.textContent = 'The legislator map could not load. Check your connection and try again.'
        return
      }
      if (turn !== request) return
    }
    if (name !== view) selected = []
    view = name
    hero.dataset.view = name
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === name))
    slide(views)
    renderOptions()
    panel.hidden = !seated
    const focusedLabel = labels.contains(document.activeElement)
    hideCard()
    threads = []
    labelled = []
    places = []
    drawing.replaceChildren()
    labels.replaceChildren()
    shown = name === 'wall' ? wallOrder.filter(index => asked.includes(index)) : wallOrder
    if (!shown.includes(current)) current = shown[0]
    const { targets, height, mode } = layouts[name](stage.clientWidth)
    marks.forEach((mark, index) => {
      const { link } = mark
      const here = shown.includes(index)
      if (name === 'wall' && here && link.classList.contains('is-away')) {
        const { x, y, w, h, delay } = targets[index]
        Object.assign(mark, { x, y: y + 28, w, h })
        link.style.setProperty('--delay', `${delay}ms`)
      } else link.style.setProperty('--delay', '0ms')
      link.classList.toggle('is-away', !here)
      link.tabIndex = index === current ? 0 : -1
    })
    stage.style.height = `${height}px`
    tiles.dataset.mode = mode
    tiles.inert = mode === 'home'
    caption.setAttribute('aria-live', name === 'wall' ? 'off' : 'polite')
    caption.textContent = captions[name]()
    if (seated) renderPeople()
    if (focusedLabel) marks[current]?.link.focus({ preventScroll: true })
    move(targets, quick ? { duration: 0 } : name === 'connections' ? { duration: 1700, stagger: 10 } : {})
    rest()
  }

  // Legislators

  let loading
  function loadLegislature() {
    loading ||= fetch('data/legislature.json?v=2').then(response => {
      if (!response.ok) throw new Error(response.status)
      return response.json()
    }).then(data => {
      for (const member of data.members) member.bills = member.home = []
      bills.forEach((bill, index) => {
        const code = bill.row.dataset.chamber === 'House' ? 'H' : 'S'
        const sponsors = data.members.filter(member => member.c === code && bill.sponsorText.includes(member.n))
          .sort((a, b) => bill.sponsorText.indexOf(a.n) - bill.sponsorText.indexOf(b.n))
        for (const member of sponsors) member.bills = [...member.bills, index]
        if (sponsors[0]) sponsors[0].home = [...sponsors[0].home, index]
      })
      legislature = data
      for (const [code, label] of Object.entries(chambers)) {
        const group = element('optgroup')
        group.label = label
        group.append(...data.members.filter(member => member.c === code)
          .sort((a, b) => surname(a.n).localeCompare(surname(b.n)) || a.n.localeCompare(b.n))
          .map(member => new Option(`${surname(member.n)}, ${member.n.replace(` ${surname(member.n)}`, '')} (${member.d})`, `${code}${member.d}`)))
        picker.append(group)
      }
    }).catch(error => {
      loading = undefined
      throw error
    })
    return loading
  }

  function choose(members) {
    selected = members
    hideCard()
    if (view === 'districts') {
      zoom()
      aim()
    }
    renderPeople()
    rest()
  }

  function billList(member) {
    const list = element('ul')
    list.append(...member.bills.map(index => {
      const item = element('li')
      const bill = element('a', '', bills[index].title)
      bill.href = bills[index].href
      item.append(bill, element('span', '', bills[index].number))
      return item
    }))
    return list
  }

  function renderPeople() {
    wholeState.hidden = !selected.length
    wholeState.textContent = view === 'districts' ? 'Show the whole state' : `Show the whole ${chambers[chosen.chamber]}`
    picker.value = selected.length === 1 ? `${selected[0].c}${selected[0].d}` : ''
    for (const { node, member } of places) node.classList.toggle('is-selected', selected.includes(member))
    if (view === 'districts') {
      for (const { node, member } of places) if (selected.includes(member)) map.shapes.append(node)
    }
    if (selected.length) {
      people.replaceChildren(...selected.map(member => {
        const block = element('section', 'person')
        const name = element('h3')
        const link = element('a', '', titled(member))
        link.href = `legislators.html?m=${chambers[member.c].toLowerCase()}-${member.d}`
        name.append(link)
        const head = element('div', 'person-head')
        const text = element('div')
        text.append(name, element('p', '', represents(member)))
        head.append(portrait(member), text)
        block.append(head, member.bills.length ? billList(member) : element('p', '', 'Has not introduced a bill on this list.'))
        return block
      }))
      return
    }
    const code = chosen[view]
    const block = element('section', 'person')
    const list = element('ol', 'person-ranks')
    const leaders = legislature.members.filter(member => member.c === code && member.bills.length)
      .sort((a, b) => b.bills.length - a.bills.length).slice(0, narrow() ? undefined : 5)
    list.append(...leaders.map(member => {
      const item = element('li')
      const button = element('button', '', titled(member))
      button.type = 'button'
      button.addEventListener('click', () => choose([member]))
      button.prepend(portrait(member))
      item.append(button, element('span', '', billCount(member.bills.length)))
      return item
    }))
    block.append(element('h3', '', `Most bills in the ${chambers[code]}`), list)
    people.replaceChildren(block, element('p', 'hero-note', view === 'chamber'
      ? 'Desks follow the official 2026 chart. New members appear at their predecessor’s desk until the 2027 chart is posted.'
      : 'These are the district lines used in the 2026 elections.'))
  }

  picker.addEventListener('change', async () => {
    const member = legislature.members.find(member => `${member.c}${member.d}` === picker.value)
    if (!member) return
    if (member.c !== chosen[view]) {
      chosen[view] = member.c
      await show(view)
    }
    choose([member])
  })
  wholeState.addEventListener('click', () => {
    selected = []
    if (view === 'districts') {
      Object.assign(map, { k: 1, x: 0, y: 0 })
      aim()
    }
    renderPeople()
    rest()
    picker.focus()
  })

  // The question. Until someone picks a topic, it moves through the ones these bills cover.

  let turn = Math.max(0, prompts.findIndex(item => item.topic === initialTopic))
  let typed = ''
  let picked = false
  let timer

  function fitQuestion() {
    topicButton.style.fontSize = ''
    const scale = ask.clientWidth / topicButton.offsetWidth
    if (scale < 1) topicButton.style.fontSize = `${scale * .985}em`
  }

  function ready(indexes, tint) {
    const same = view === 'wall' && indexes.length === asked.length && indexes.every(index => asked.includes(index))
    asked = indexes
    askedColor = tint
    hero.style.setProperty('--tint', tint)
    answer.textContent = indexes.length ? `See ${billCount(indexes.length)}` : 'No matching bills'
    answer.disabled = !indexes.length
    if (view === 'wall' && !same) show('wall')
    else {
      if (view === 'wall') caption.textContent = captions.wall()
      if (card.hidden) rest()
    }
  }

  function prompt(notify = false, manual = false) {
    const { text, topic, color } = prompts[turn]
    topicText.textContent = `${text}?`
    topicButton.setAttribute('aria-label', `${text}. Choose a topic`)
    menu.set(topic)
    fitQuestion()
    ready(indexesFor(topic), color)
    if (notify) onTopic(topic, manual)
  }

  function pick(topic) {
    picked = true
    typed = ''
    turn = prompts.findIndex(item => item.topic === topic)
    prompt(true, true)
  }

  function type(text) {
    picked = true
    typed = text.trim()
    if (!typed) return prompt()
    topicText.textContent = `${typed}?`
    topicButton.setAttribute('aria-label', `${typed}. Choose a topic`)
    menu.set()
    fitQuestion()
    const found = new Set(search(typed))
    ready(bills.flatMap((bill, index) => found.has(bill) ? [index] : []), blue)
  }

  const menu = createMenu({
    button: topicButton, label: 'Topics', centered: true, onPick: pick, onType: type,
    items: prompts.map(({ topic, text, color }) => ({ value: topic, text: topic === 'all' ? 'Artificial intelligence · All bills' : text[0].toUpperCase() + text.slice(1), color, count: indexesFor(topic).length }))
  })

  const held = () => !card.hidden || menu.isOpen() || hero.querySelector('button:hover, button:active, button:focus-visible')
    || pinned !== undefined || tiles.contains(document.activeElement)

  function next() {
    clearTimeout(timer)
    if (!rotate || calm.matches || picked) return
    timer = setTimeout(async () => {
      if (!held() && !document.hidden && hero.getBoundingClientRect().bottom > 0) {
        await topicText.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-.18em)' }], { duration: topicFadeOut, easing: 'ease-in' }).finished
        if (picked || held()) return next()
        turn = (turn + 1) % prompts.length
        prompt(true)
        topicText.animate([{ opacity: 0, transform: 'translateY(.22em)' }, { opacity: 1, transform: 'none' }], { duration: topicFadeIn, easing: 'cubic-bezier(.2, .8, .2, 1)' })
      }
      next()
    }, rotationDelay)
  }

  byId('ask-choose').addEventListener('click', menu.open)
  answer.addEventListener('click', () => typed ? askAll(typed) : select('topic', prompts[turn].topic))
  for (const tab of tabs) tab.addEventListener('click', () => show(tab.dataset.view))

  let lastWidth = innerWidth
  window.addEventListener('resize', () => {
    if (innerWidth === lastWidth) return
    lastWidth = innerWidth
    fitQuestion()
    show(view, { quick: true })
  })

  if (stopOnPageInteraction) {
    for (const event of ['scroll', 'wheel', 'pointerdown', 'keydown', 'focusin']) {
      window.addEventListener(event, () => {
        picked = true
        clearTimeout(timer)
      }, { capture: true, passive: true, once: true })
    }
  }
  document.addEventListener('visibilitychange', next)
  prompt()
  show(start, { quick: calm.matches })
  next()
  return {
    setTopic(topic) {
      const index = prompts.findIndex(item => item.topic === topic)
      if (index < 0 || (index === turn && !typed)) return
      typed = ''
      turn = index
      prompt()
    }
  }
}
