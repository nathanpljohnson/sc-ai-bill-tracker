const svgNamespace = 'http://www.w3.org/2000/svg'
const markSize = 20
const topicColors = ['#8fb4ff', '#c9d2ea', '#c7a3ff', '#6fdcc6', '#ffd763', '#ff9dbb', '#7bd3ff', '#d6ef7a', '#ff9d57', '#fff3d6', '#97a6d6']
const stages = ['In committee', 'Cleared committee', 'Passed one chamber', 'Passed both chambers', 'Became law']
const prompts = ['deepfakes', 'data centers', 'chatbots', 'license plate readers', 'insurance denials', 'schools']
const parties = { R: 'Republican', D: 'Democrat' }
const calm = matchMedia('(prefers-reduced-motion: reduce)')

function svg(name, attributes) {
  const element = document.createElementNS(svgNamespace, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  return element
}

function element(name, className, text) {
  const node = document.createElement(name)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const billCount = count => `${count} ${count === 1 ? 'bill' : 'bills'}`
const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
const mix = (a, b, t) => a + (b - a) * t

function groupBills(bills, key) {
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

function shortSponsor(text) {
  const [first, ...others] = sponsorNames(text)
  return surname(first) + (others.length ? ` + ${others.length} others` : '')
}

export function createHero({ bills, search, setQuery, askAll, select }) {
  const hero = document.getElementById('hero')
  const stage = document.getElementById('hero-stage')
  const scene = document.getElementById('hero-scene')
  const drawing = document.getElementById('hero-drawing')
  const labels = document.getElementById('hero-labels')
  const lights = document.getElementById('hero-lights')
  const card = document.getElementById('hero-card')
  const caption = document.getElementById('hero-caption')
  const panel = document.getElementById('hero-panel')
  const legislators = document.getElementById('hero-legislators')
  const picker = document.getElementById('hero-picker')
  const wholeState = document.getElementById('hero-whole-state')
  const ask = document.getElementById('ask')
  const question = document.getElementById('ask-input')
  const answer = document.getElementById('ask-answer')
  const tabs = [...document.querySelectorAll('#hero-views button')]

  const topics = [...new Set(bills.map(bill => bill.topicName))]
  const color = index => topicColors[topics.indexOf(bills[index].topicName) % topicColors.length]
  let view
  let threads = []
  let frame
  let touring = true
  let introTimer
  let promptTimer
  let pinned
  let touch = false
  let current = 0
  let legislature
  let selected = []
  let zoom = { k: 1, x: 0, y: 0 }

  const marks = bills.map((bill, index) => {
    const link = element('a', 'light')
    link.href = bill.href
    link.tabIndex = index ? -1 : 0
    link.setAttribute('aria-label', `${bill.number}, ${bill.title}. ${bill.topicName}. ${bill.row.dataset.committee || 'No committee listed'}`)
    link.style.setProperty('--light', color(index))
    link.style.setProperty('--phase', `${-(index * 37 % 50) / 10}s`)
    link.append(element('i'))
    lights.append(link)
    return { link, x: 0, y: 0, s: 1 }
  })

  function place(mark) {
    mark.link.style.transform = `translate(${mark.x}px, ${mark.y}px) scale(${mark.s})`
  }

  function move(targets, { duration = 900, stagger = 9 } = {}) {
    cancelAnimationFrame(frame)
    const from = marks.map(({ x, y, s }) => ({ x, y, s }))
    const jump = calm.matches || document.hidden || !duration
    const start = performance.now()
    function draw(now) {
      let busy = false
      targets.forEach((target, index) => {
        const mark = marks[index]
        const t = jump ? 1 : Math.max(0, Math.min(1, (now - start - index * stagger) / duration))
        if (t < 1) busy = true
        let point = target
        if (target.ride && t < 1) {
          const lead = .4
          point = target.ride(t < lead ? 0 : ease((t - lead) / (1 - lead)))
          if (t < lead) {
            const u = ease(t / lead)
            point = { x: mix(from[index].x, point.x, u), y: mix(from[index].y, point.y, u) }
          }
          mark.x = point.x
          mark.y = point.y
          mark.s = mix(from[index].s, target.s, Math.min(1, t / lead))
        } else {
          const u = ease(t)
          mark.x = mix(from[index].x, target.x, u)
          mark.y = mix(from[index].y, target.y, u)
          mark.s = mix(from[index].s, target.s, u)
        }
        place(mark)
        if (target.ride) threads[index].style.strokeDashoffset = t < .4 ? 1 : 1 - ease((t - .4) / .6)
        if (target.ride && t === 1) threads[index].style.strokeDasharray = 'none'
      })
      if (busy) frame = requestAnimationFrame(draw)
    }
    if (jump) draw(start)
    else frame = requestAnimationFrame(draw)
  }

  // Highlighting

  function light(indexes) {
    const lit = indexes && new Set(indexes)
    stage.classList.toggle('is-lit', Boolean(lit))
    marks.forEach(({ link }, index) => link.classList.toggle('is-on', Boolean(lit?.has(index))))
    threads.forEach((thread, index) => thread.classList.toggle('is-on', Boolean(lit?.has(index))))
  }

  let asked
  function rest() {
    const chosen = view === 'seats' ? selected.flatMap(member => member.bills) : []
    light(chosen.length ? chosen : asked)
  }

  function hideCard() {
    card.hidden = true
    pinned = undefined
  }

  function placeCard(x, y) {
    card.hidden = false
    const half = card.offsetWidth / 2
    const above = y - card.offsetHeight - 16
    card.style.left = `${Math.max(half, Math.min(stage.clientWidth - half, x))}px`
    card.style.top = `${above < 0 ? y + 18 : above}px`
  }

  function showBill(index, x = marks[index].x, y = marks[index].y) {
    const bill = bills[index]
    const topic = element('p', 'hero-card-topic', bill.topicName)
    topic.style.setProperty('--light', color(index))
    const title = element('p', 'hero-card-title', bill.title)
    const facts = element('p', 'hero-card-facts', `${bill.number} · ${bill.sponsorText} · ${bill.row.dataset.committee || 'No committee listed'}`)
    card.replaceChildren(topic, title, facts)
    if (touch) {
      const link = element('a', 'hero-card-link', 'Open this bill')
      link.href = bill.href
      card.append(link)
    }
    card.classList.toggle('is-touch', touch)
    placeCard(x, y)
    light([index])
  }

  function showLegislator(member, x, y) {
    card.replaceChildren(
      element('p', 'hero-card-title', `${member.c === 'H' ? 'Rep.' : 'Sen.'} ${member.n}`),
      element('p', 'hero-card-facts', `${member.c === 'H' ? 'House' : 'Senate'} District ${member.d} · ${member.bills.length ? billCount(member.bills.length) : 'No bills here'}`)
    )
    card.classList.remove('is-touch')
    placeCard(x, y)
    light(member.bills)
  }

  function stagePoint(event) {
    const box = stage.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }

  function byPerson() {
    return view === 'seats' || view === 'districts'
  }

  marks.forEach(({ link }, index) => {
    link.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') showBill(index)
    })
    link.addEventListener('pointerleave', event => {
      if (event.pointerType === 'touch') return
      hideCard()
      rest()
    })
    link.addEventListener('focus', () => {
      current = index
      if (link.matches(':focus-visible')) showBill(index)
    })
    link.addEventListener('blur', () => {
      if (pinned !== undefined) return
      hideCard()
      rest()
    })
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (byPerson() && event.detail) {
        event.preventDefault()
        const member = legislature.members.find(member => member.home.includes(index))
        if (member) choose([member])
        return
      }
      if (!touch || !event.detail) return
      event.preventDefault()
      pinned = index
      showBill(index)
    })
  })
  lights.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    marks[current].link.tabIndex = -1
    current = (current + step + marks.length) % marks.length
    marks[current].link.tabIndex = 0
    marks[current].link.focus()
  })
  document.addEventListener('pointerdown', event => {
    touch = event.pointerType === 'touch'
    if (pinned === undefined || card.contains(event.target)) return
    hideCard()
    rest()
  }, true)
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || card.hidden) return
    hideCard()
    rest()
  })

  // Labels

  function addLabel({ text, count, x, y, width, align = 'center', indexes, onSelect, tint, className = '' }) {
    const label = element(onSelect ? 'button' : 'div', `hero-label is-${align} ${className}`)
    if (onSelect) label.type = 'button'
    label.style.left = `${x}px`
    label.style.top = `${y}px`
    label.style.width = `${width}px`
    if (tint) label.style.setProperty('--light', tint)
    if (count !== undefined) label.append(element('strong', '', count))
    label.append(element('span', '', text))
    if (indexes) {
      label.setAttribute('aria-label', `${text}, ${billCount(indexes.length)}`)
      const on = event => {
        if (event.pointerType !== 'touch') light(indexes)
      }
      label.addEventListener('pointerenter', on)
      label.addEventListener('focus', on)
      label.addEventListener('pointerleave', rest)
      label.addEventListener('blur', rest)
    }
    if (onSelect) label.addEventListener('click', onSelect)
    labels.append(label)
  }

  // Views. Each returns one target per bill.

  const narrow = () => stage.clientWidth < 700

  function palmetto(width, height) {
    const small = narrow()
    const crown = { x: width * (small ? .5 : .76), y: height * (small ? .4 : .42) }
    const reach = small ? Math.min(width * .43, 190) : Math.min(height * .42, width * .22, 230)
    const base = { x: crown.x - reach * .1, y: height - 8 }
    const angles = [-118, -90, -62, -32, 0, 32, 62, 90, 118]
    const fronds = angles.map(degrees => {
      const angle = degrees * Math.PI / 180
      const side = Math.sin(angle)
      const lift = -Math.cos(angle)
      const length = reach * (1 - Math.abs(degrees) / 118 * .12)
      const middle = { x: crown.x + side * length * .62, y: crown.y + lift * length * .62 - reach * .2 }
      const tip = { x: crown.x + side * length, y: crown.y + lift * length * .82 + Math.abs(side) * reach * .24 }
      return t => ({
        x: (1 - t) ** 2 * crown.x + 2 * t * (1 - t) * middle.x + t * t * tip.x,
        y: (1 - t) ** 2 * crown.y + 2 * t * (1 - t) * middle.y + t * t * tip.y
      })
    })
    const half = reach * .06
    drawing.append(svg('path', {
      class: 'palmetto-trunk',
      d: `M${crown.x - half} ${crown.y} Q${crown.x - half * 1.7} ${(crown.y + base.y) / 2} ${base.x - half * 1.6} ${base.y}
        H${base.x + half * 1.6} Q${crown.x + half * .9} ${(crown.y + base.y) / 2} ${crown.x + half} ${crown.y}Z`
    }))
    for (const frond of fronds) {
      let blades = ''
      for (let t = .16; t <= 1; t += .055) {
        const at = frond(t)
        const ahead = frond(Math.min(1.02, t + .02))
        const direction = Math.atan2(ahead.y - at.y, ahead.x - at.x)
        const blade = reach * .27 * Math.sin(Math.PI * Math.min(.94, t * .82 + .14))
        for (const turn of [-.62, .62]) {
          blades += `M${at.x} ${at.y}q${Math.cos(direction + turn) * blade * .6} ${Math.sin(direction + turn) * blade * .6} ${Math.cos(direction + turn) * blade} ${Math.sin(direction + turn) * blade + blade * .22}`
        }
      }
      const end = frond(1)
      const bend = frond(.5)
      blades += `M${crown.x} ${crown.y}Q${2 * bend.x - (crown.x + end.x) / 2} ${2 * bend.y - (crown.y + end.y) / 2} ${end.x} ${end.y}`
      drawing.append(svg('path', { class: 'palmetto-frond', d: blades }))
    }
    const onTrunk = Math.min(10, marks.length)
    const rings = Math.ceil((marks.length - onTrunk) / fronds.length)
    return marks.map((_, index) => {
      if (index < onTrunk) {
        const t = (index + .8) / (onTrunk + .3)
        return { x: mix(crown.x, base.x, t) + (index % 2 ? 1 : -1) * half * .9, y: mix(crown.y, base.y, t), s: small ? .55 : .62 }
      }
      const slot = index - onTrunk
      const ring = Math.floor(slot / fronds.length)
      const at = fronds[slot % fronds.length](mix(.3, 1, rings > 1 ? ring / (rings - 1) : 1))
      return { ...at, s: small ? .6 : .72 }
    })
  }

  function connections(width, height) {
    const small = narrow()
    const left = small ? Math.max(92, width * .3) : Math.min(260, width * .23)
    const right = small ? width * .64 : width - Math.min(330, width * .3)
    const topicNodes = [...groupBills(bills, bill => bill.topicName)].map(([name, indexes]) => ({ name, indexes, key: 'topic', value: bills[indexes[0]].row.dataset.topic }))
    const committeeNodes = [...groupBills(bills, bill => bill.row.dataset.committee || 'No committee listed')]
      .map(([name, indexes]) => ({
        name, indexes, key: 'committee', value: name,
        rank: indexes.reduce((total, index) => total + topics.indexOf(bills[index].topicName), 0) / indexes.length
      })).sort((a, b) => a.rank - b.rank)
    const gap = small ? 12 : 8
    const least = small ? 30 : 20
    const span = (nodes, pitch) => nodes.reduce((total, node) => total + Math.max(least, node.indexes.length * pitch) + gap, -gap)
    let pitch = 12
    while (pitch > 3 && Math.max(span(topicNodes, pitch), span(committeeNodes, pitch)) > height - 24) pitch -= .1

    const ends = marks.map(() => ({}))
    function stack(nodes, side, order) {
      let y = (height - span(nodes, pitch)) / 2
      for (const node of nodes) {
        const slot = Math.max(least, node.indexes.length * pitch)
        const top = y + (slot - node.indexes.length * pitch) / 2;
        [...node.indexes].sort(order).forEach((index, place) => { ends[index][side] = top + (place + .5) * pitch })
        node.y = y + slot / 2
        y += slot + gap
      }
    }
    const committeeRank = index => committeeNodes.findIndex(node => node.indexes.includes(index))
    stack(topicNodes, 'from', (a, b) => committeeRank(a) - committeeRank(b) || a - b)
    stack(committeeNodes, 'to', (a, b) => a - b)

    const bend = (right - left) * .46
    threads = ends.map(({ from, to }, index) => {
      const thread = svg('path', {
        class: 'thread', d: `M${left} ${from}C${left + bend} ${from} ${right - bend} ${to} ${right} ${to}`,
        stroke: color(index), 'stroke-width': pitch + .4, pathLength: 1
      })
      thread.style.strokeDasharray = 1
      thread.style.strokeDashoffset = 1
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
      return thread
    })
    for (const node of topicNodes) {
      addLabel({
        text: node.name, x: 0, y: node.y, width: left - 14, align: 'end', indexes: node.indexes, tint: color(node.indexes[0]),
        onSelect: () => select(node.key, node.value)
      })
    }
    for (const node of committeeNodes) {
      addLabel({
        text: node.name, x: right + 18, y: node.y, width: width - right - 18, align: 'start', indexes: node.indexes,
        onSelect: () => select(node.key, node.value)
      })
    }
    return ends.map(({ from, to }) => ({
      x: right + 5, y: to, s: Math.min(.8, pitch * .92 / markSize),
      ride: t => {
        const a = (1 - t) ** 3
        const b = 3 * t * (1 - t) ** 2
        const c = 3 * t * t * (1 - t)
        const d = t ** 3
        return { x: a * left + b * (left + bend) + c * (right - bend) + d * right, y: (a + b) * from + (c + d) * to }
      }
    }))
  }

  function clusters(width, height, groups, { cell, shape = 1, short = text => text, tinted, onSelect }) {
    const small = narrow()
    const entries = [...groups].sort((a, b) => b[1].length - a[1].length)
    const rows = Math.ceil(entries.length / Math.max(2, Math.floor(width / cell)))
    const perRow = Math.ceil(entries.length / rows)
    const rowHeight = height / rows
    const cellWidth = width / perRow
    const footer = small ? 64 : 90
    const columnsFor = count => count <= 2 && shape < 1 ? 1 : Math.max(1, Math.round(Math.sqrt(count * shape)))
    const tallest = Math.max(...entries.map(([, indexes]) => Math.ceil(indexes.length / columnsFor(indexes.length))))
    const widest = Math.max(...entries.map(([, indexes]) => columnsFor(indexes.length)))
    const pitch = Math.min(small ? 26 : 46, cellWidth * .86 / widest, (rowHeight - footer - 8) / tallest)
    const targets = []
    entries.forEach(([name, indexes], place) => {
      const row = Math.floor(place / perRow)
      const inRow = Math.min(perRow, entries.length - row * perRow)
      const x = (width - inRow * cellWidth) / 2 + (place % perRow + .5) * cellWidth
      const floor = (row + 1) * rowHeight - footer
      const columns = Math.min(indexes.length, columnsFor(indexes.length))
      indexes.forEach((index, order) => {
        const level = Math.floor(order / columns)
        const inLevel = Math.min(columns, indexes.length - level * columns)
        targets[index] = {
          x: x + (order % columns - (inLevel - 1) / 2) * pitch, y: floor - (level + .5) * pitch, s: pitch * .74 / markSize
        }
      })
      drawing.append(svg('path', { class: 'ground-line', d: `M${x - cellWidth * .4} ${floor + 4}H${x + cellWidth * .4}` }))
      addLabel({
        text: short(name), count: indexes.length, x: x - cellWidth / 2 + 3, y: floor + 8, width: cellWidth - 6,
        className: 'is-below', indexes, tint: tinted && color(indexes[0]), onSelect: () => onSelect(name, indexes)
      })
    })
    return targets
  }

  function swarm(count, x, y, pitch) {
    return Array.from({ length: count }, (_, order) => ({
      x: x + pitch * Math.sqrt(order) * Math.cos(order * 2.39996),
      y: y + pitch * Math.sqrt(order) * Math.sin(order * 2.39996)
    }))
  }

  function atHome(locate, pitch, s) {
    const targets = marks.map(() => ({ x: stage.clientWidth / 2, y: stage.clientHeight - 20, s }))
    for (const member of legislature.members) {
      const [x, y] = locate(member)
      swarm(member.home.length, x, y, pitch).forEach((point, order) => { targets[member.home[order]] = { ...point, s } })
    }
    return targets
  }

  function seats(width, height) {
    const small = narrow()
    const rooms = small
      ? { H: { x: 16, y: 46, w: width - 32 }, S: { x: 42, y: height * .5 + 26, w: width - 84 } }
      : { H: { x: 24, y: 62, w: width * .53 - 48 }, S: { x: width * .58 + 24, y: 62, w: width * .42 - 60 } }
    const stretch = small ? 1.18 : Math.min(1.75, (height - 130) / (rooms.H.w * .46))
    const locate = member => {
      const room = rooms[member.c]
      const flex = member.c === 'H' ? stretch : Math.min(1, (height - 130) / (room.w * .47))
      return [room.x + member.seat[0] * room.w, room.y + member.seat[1] * room.w * flex]
    }
    const size = small ? 11 : 17
    for (const [chamber, name] of [['H', 'House'], ['S', 'Senate']]) {
      const room = rooms[chamber]
      addLabel({ text: name, x: room.x, y: room.y - (small ? 32 : 42), width: room.w, className: 'is-room' })
    }
    for (const member of legislature.members) {
      const [x, y] = locate(member)
      const seat = svg('rect', {
        class: 'seat', x: x - size / 2, y: y - size * .32, width: size, height: size * .64, rx: 2
      })
      seat.classList.toggle('has-bills', Boolean(member.bills.length))
      const hit = svg('rect', { class: 'seat-hit', x: x - size * .75, y: y - size * .75, width: size * 1.5, height: size * 1.5 })
      member.seatMark = seat
      hit.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'touch') showLegislator(member, x, y - 6)
      })
      hit.addEventListener('pointerleave', () => {
        hideCard()
        rest()
      })
      hit.addEventListener('click', () => choose([member]))
      drawing.append(seat, hit)
    }
    return atHome(locate, small ? 5.6 : 7.4, small ? .42 : .56)
  }

  function districts(width, height) {
    const small = narrow()
    const [mapWidth, mapHeight] = legislature.size
    const room = innerWidth < 896 ? width : Math.min(width * .62, width - 380)
    const fit = Math.min(room / mapWidth, (height - 12) / mapHeight)
    const left = (room - mapWidth * fit) / 2
    const top = (height - mapHeight * fit) / 2
    const map = svg('g', { class: 'district-map' })
    drawing.classList.toggle('is-zoomed', zoom.k > 1)
    drawing.style.setProperty('--room', `${room}px`)
    const frame = svg('svg', { x: 0, y: 0, width: room, height, viewBox: `0 0 ${room} ${height}` })
    for (const chamber of ['H', 'S']) {
      for (const member of legislature.members.filter(member => member.c === chamber)) {
        const shape = svg('path', { d: member.path, class: `district is-${chamber}` })
        shape.classList.toggle('has-bills', Boolean(member.bills.length))
        member.shape = shape
        map.append(shape)
      }
    }
    frame.append(map)
    drawing.append(frame)
    const project = (x, y) => [
      left + (x * fit) * zoom.k + zoom.x,
      top + (y * fit) * zoom.k + zoom.y
    ]
    map.style.transform = `translate(${left + zoom.x}px, ${top + zoom.y}px) scale(${fit * zoom.k})`
    legislature.cities.forEach(([name, x, y]) => {
      const [cx, cy] = project(x, y)
      if (cx < 0 || cx > room - 20 || cy < 8 || cy > height - 8) return
      const flip = cx + 90 > room
      addLabel({ text: name, x: flip ? cx - 95 : cx + 5, y: cy, width: 90, align: flip ? 'end' : 'start', className: 'is-city' })
    })
    function membersAt(event) {
      const [x, y] = stagePoint(event)
      const point = new DOMPoint((x - left - zoom.x) / fit / zoom.k, (y - top - zoom.y) / fit / zoom.k)
      return legislature.members.filter(member => member.shape.isPointInFill(point))
    }
    map.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return
      const found = membersAt(event)
      for (const member of legislature.members) member.shape.classList.toggle('is-hovered', found.includes(member))
    })
    map.addEventListener('pointerleave', () => {
      for (const member of legislature.members) member.shape.classList.remove('is-hovered')
    })
    map.addEventListener('click', event => {
      const found = membersAt(event)
      if (found.length) choose(found)
    })
    districts.frame = { room, height, fit, left, top }
    const targets = atHome(member => project(...member.at), small ? 4.6 : 6.2, small ? .36 : .5)
    return targets.map(target => target.x < -20 || target.x > room + 10 || target.y < -20 || target.y > height + 20
      ? { ...target, x: Math.max(-40, Math.min(room, target.x)), s: 0 } : target)
  }

  function road(width, height) {
    const small = narrow()
    const widths = small ? [.215, .185, .165, .165, .27] : [.2, .15, .15, .15, .35]
    const step = widths[0] * width
    let left = 0
    const rise = small ? 34 : Math.min(48, height * .09)
    const face = small ? 82 : 78
    const byStage = groupBills(bills, bill => bill.row.dataset.stage)
    const pitch = step * .94 / (small ? 5 : 8)
    const across = small ? 5 : 8
    const targets = []
    stages.forEach((name, order) => {
      const top = height - face - order * rise
      const indexes = byStage.get(name) || []
      drawing.append(svg('path', { class: `road-step${indexes.length ? ' is-reached' : ''}`, d: `M${left} ${top}H${width}V${height}H${left}Z` }))
      const stepWidth = widths[order] * width
      const middle = left + stepWidth / 2
      addLabel({ text: name, count: indexes.length, x: left + 1, y: top + 8, width: stepWidth - 2, className: 'is-below is-step' })
      indexes.forEach((index, place) => {
        const level = Math.floor(place / across)
        const inLevel = Math.min(across, indexes.length - level * across)
        targets[index] = {
          x: middle + (place % across - (inLevel - 1) / 2) * pitch,
          y: top - (level + .55) * pitch, s: pitch * .74 / markSize
        }
      })
      left += stepWidth
    })
    const building = widths.at(-1) * width * .96
    scene.style.setProperty('--house-width', `${building}px`)
    scene.style.setProperty('--house-left', `${width - widths.at(-1) * width * .98}px`)
    scene.style.setProperty('--house-bottom', `${face + 4 * rise - 1}px`)
    return targets.map(target => target || { x: 0, y: height, s: .5 })
  }

  const layouts = {
    palmetto,
    connections,
    topic: (width, height) => clusters(width, height, groupBills(bills, bill => bill.topicName), {
      cell: 100, shape: narrow() ? 1 : .38, tinted: true, onSelect: (_, indexes) => select('topic', bills[indexes[0]].row.dataset.topic)
    }),
    committee: (width, height) => clusters(width, height, groupBills(bills, bill => bill.row.dataset.committee || 'No committee listed'), {
      cell: 104, shape: narrow() ? 1 : .38, onSelect: name => select('committee', name)
    }),
    chamber: (width, height) => clusters(width, height, groupBills(bills, bill => bill.row.dataset.chamber), {
      cell: 160, shape: narrow() ? 1 : 1.4, onSelect: name => select('chamber', name)
    }),
    sponsor: (width, height) => clusters(width, height, groupBills(bills, bill => bill.sponsorText), {
      cell: 84, short: shortSponsor, onSelect: name => askAll(sponsorNames(name)[0])
    }),
    seats, districts, road
  }

  function most(key) {
    return [...groupBills(bills, key)].sort((a, b) => b[1].length - a[1].length)[0]
  }

  const captions = {
    palmetto: () => `Every light is a bill. ${matchMedia('(hover: none)').matches ? 'Tap' : 'Point at'} one to see what it would do.`,
    connections: () => 'Each ribbon is one bill, running from its topic to the committee that has it.',
    topic: () => { const [name, list] = most(bill => bill.topicName); return `The biggest group is ${name.toLowerCase()}, with ${billCount(list.length)}.` },
    committee: () => { const [name, list] = most(bill => bill.row.dataset.committee); return `${name} has the most, with ${billCount(list.length)}.` },
    chamber: () => 'Where each bill started. Matching House and Senate versions count separately.',
    sponsor: () => { const [name, list] = most(bill => bill.sponsorText); return `${name.replace(/"[^"]*" /, '')} introduced the most, with ${billCount(list.length)}.` },
    seats: () => `${legislature.members.filter(member => member.bills.length).length} of ${legislature.members.length} legislators introduced these bills. Select a lit desk.`,
    districts: () => 'Select where you live to see who represents you and what they introduced.',
    road: () => {
      const waiting = bills.filter(bill => bill.row.dataset.stage === stages[0]).length
      return waiting === bills.length ? `All ${bills.length} bills are still on the first step.` : `${waiting} of ${bills.length} bills are still on the first step.`
    }
  }

  function heightFor(name) {
    if (name === 'districts' && innerWidth < 896) return Math.round(stage.clientWidth * .82) + 16
    if (!narrow() && name === 'seats') return Math.max(400, Math.min(540, innerHeight - hero.querySelector('.hero-top').offsetHeight - 84))
    if (narrow()) return { sponsor: 700, topic: 640, committee: 640, seats: 440, chamber: 470, road: 390 }[name] || 600
    return Math.max(430, Math.min(620, innerHeight - hero.querySelector('.hero-top').offsetHeight - 24))
  }

  let request = 0
  async function show(name, options = {}) {
    const turn = ++request
    if ((name === 'seats' || name === 'districts') && !legislature) {
      caption.textContent = 'Loading the General Assembly…'
      try {
        await loadLegislature()
      } catch {
        caption.textContent = 'The legislator map could not load. Check your connection and try again.'
        return
      }
      if (turn !== request) return
    }
    if (name !== view) {
      selected = []
      zoom = { k: 1, x: 0, y: 0 }
    }
    view = name
    hero.dataset.view = name
    drawing.classList.remove('is-zoomed')
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === name))
    const focusedLabel = labels.contains(document.activeElement)
    stage.style.height = `${heightFor(name)}px`
    hideCard()
    threads = []
    drawing.replaceChildren()
    labels.replaceChildren()
    const width = stage.clientWidth
    const height = heightFor(name)
    drawing.setAttribute('viewBox', `0 0 ${width} ${height}`)
    const targets = layouts[name](width, height)
    caption.textContent = captions[name]()
    panel.hidden = !byPerson()
    if (byPerson()) renderLegislators()
    if (focusedLabel) lights.querySelector('[tabindex="0"]').focus({ preventScroll: true })
    move(targets, name === 'connections' && !options.quick ? { duration: 1900, stagger: 14 } : { duration: options.quick ? 0 : 900 })
    rest()
  }

  // Legislators

  let loading
  function loadLegislature() {
    loading ||= fetch('data/legislature.json?v=1').then(response => {
      if (!response.ok) throw new Error(response.status)
      return response.json()
    }).then(data => {
      for (const member of data.members) member.bills = member.home = []
      bills.forEach((bill, index) => {
        const chamber = bill.row.dataset.chamber === 'House' ? 'H' : 'S'
        const sponsors = data.members.filter(member => member.c === chamber && bill.sponsorText.includes(member.n))
          .sort((a, b) => bill.sponsorText.indexOf(a.n) - bill.sponsorText.indexOf(b.n))
        for (const member of sponsors) member.bills = [...member.bills, index]
        if (sponsors[0]) sponsors[0].home = [...sponsors[0].home, index]
      })
      legislature = data
      for (const [chamber, label] of [['H', 'House'], ['S', 'Senate']]) {
        const group = element('optgroup')
        group.label = label
        group.append(...data.members.filter(member => member.c === chamber)
          .sort((a, b) => surname(a.n).localeCompare(surname(b.n)) || a.n.localeCompare(b.n))
          .map(member => new Option(`${surname(member.n)}, ${member.n.replace(` ${surname(member.n)}`, '')} (District ${member.d})`, `${chamber}${member.d}`)))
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
    rest()
    if (view === 'districts') {
      const area = members.find(member => member.c === 'S') || members[0]
      const box = area.shape.getBBox()
      const { room, height, fit, left, top } = districts.frame
      const k = Math.max(1, Math.min(7, .62 * Math.min(room / (box.width * fit), height / (box.height * fit))))
      zoom = {
        k, x: room / 2 - left - (box.x + box.width / 2) * fit * k, y: height / 2 - top - (box.y + box.height / 2) * fit * k
      }
      drawing.replaceChildren()
      labels.replaceChildren()
      move(districts(stage.clientWidth, heightFor('districts')), { duration: 650, stagger: 0 })
    }
    renderLegislators()
  }

  function renderLegislators() {
    picker.value = selected.length === 1 ? `${selected[0].c}${selected[0].d}` : ''
    wholeState.hidden = view !== 'districts' || zoom.k === 1
    for (const member of legislature.members) {
      member.shape?.classList.toggle('is-selected', selected.includes(member))
      member.seatMark?.classList.toggle('is-selected', selected.includes(member))
    }
    const note = element('p', 'hero-panel-note', view === 'seats'
      ? 'Desks follow the 2026 chamber charts. New members are shown at their predecessor’s desk until the 2027 charts are posted.'
      : 'Districts are the lines used in the 2026 elections. Brighter lines are Senate districts.')
    legislators.replaceChildren(...selected.map(member => {
      const block = element('section', 'legislator')
      const name = element('h3')
      const link = element('a', '', `${member.c === 'H' ? 'Rep.' : 'Sen.'} ${member.n}`)
      link.href = `https://www.scstatehouse.gov/member.php?code=${member.id}`
      name.append(link)
      block.append(name, element('p', '', `${parties[member.p] || member.p} · ${member.c === 'H' ? 'House' : 'Senate'} District ${member.d}`))
      if (member.bills.length) {
        const list = element('ul')
        list.append(...member.bills.map(index => {
          const item = element('li')
          const bill = element('a', '', bills[index].title)
          bill.href = bills[index].href
          item.style.setProperty('--light', color(index))
          item.append(bill, element('span', '', bills[index].number))
          item.addEventListener('pointerenter', () => light([index]))
          item.addEventListener('pointerleave', rest)
          return item
        }))
        block.append(list)
      } else {
        block.append(element('p', 'legislator-none', 'Has not introduced a bill on this list.'))
      }
      return block
    }), note)
  }

  picker.addEventListener('change', () => {
    const member = legislature.members.find(member => `${member.c}${member.d}` === picker.value)
    choose(member ? [member] : [])
  })
  wholeState.addEventListener('click', () => {
    selected = []
    zoom = { k: 1, x: 0, y: 0 }
    show('districts')
    picker.focus()
  })

  // Question

  function findBills(text) {
    const found = new Set(search(text))
    return bills.flatMap((bill, index) => found.has(bill) ? [index] : [])
  }

  const measure = document.createElement('canvas').getContext('2d')
  function fitQuestion() {
    const style = getComputedStyle(question)
    const text = question.value || question.placeholder
    measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    question.style.width = `${measure.measureText(text).width + (parseFloat(style.letterSpacing) || 0) * text.length + 5}px`
  }

  function prompt(text) {
    question.placeholder = text
    fitQuestion()
  }

  function sync(text) {
    if (question.value !== text) question.value = text
    fitQuestion()
    asked = text.trim() ? findBills(text) : undefined
    answer.hidden = !asked
    if (asked) answer.textContent = asked.length ? `See ${billCount(asked.length)}` : 'No matching bills'
    answer.disabled = Boolean(asked && !asked.length)
    rest()
  }

  function stopTour() {
    touring = false
    clearTimeout(introTimer)
    clearTimeout(promptTimer)
    prompt('type any topic')
    if (!question.value) {
      asked = undefined
      rest()
    }
  }

  function tour(turn = 0) {
    if (turn >= prompts.length) {
      stopTour()
      prompt(prompts[0])
      return
    }
    prompt(prompts[turn])
    question.classList.remove('is-turning')
    void question.offsetWidth
    question.classList.add('is-turning')
    asked = findBills(prompts[turn])
    if (card.hidden) rest()
    promptTimer = setTimeout(tour, 2300, turn + 1)
  }

  question.addEventListener('focus', stopTour)
  question.addEventListener('input', () => setQuery(question.value))
  ask.addEventListener('submit', event => {
    event.preventDefault()
    askAll(question.value.trim() || (question.placeholder === 'type any topic' ? '' : question.placeholder))
  })
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      stopTour()
      show(tab.dataset.view)
    })
  }

  let lastWidth = innerWidth
  window.addEventListener('resize', () => {
    if (innerWidth === lastWidth) return
    lastWidth = innerWidth
    fitQuestion()
    zoom = { k: 1, x: 0, y: 0 }
    show(view, { quick: true })
  })

  prompt(prompts[0])
  document.fonts.ready.then(fitQuestion)
  const linked = location.search || location.hash
  if (linked || calm.matches) {
    touring = false
    show('connections', { quick: true })
  } else {
    const width = stage.clientWidth
    marks.forEach((mark, index) => {
      mark.x = width * ((index * 29 % marks.length) + .5) / marks.length
      mark.y = heightFor('palmetto') + 30
      mark.s = .3
      place(mark)
    })
    show('palmetto')
    introTimer = setTimeout(() => {
      show('connections')
      introTimer = setTimeout(() => touring && tour(), 3400)
    }, 3400)
    stage.addEventListener('pointerdown', () => touring && stopTour(), { once: true })
  }
  return { sync }
}
