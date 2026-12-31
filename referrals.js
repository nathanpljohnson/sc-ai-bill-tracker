const svgNamespace = 'http://www.w3.org/2000/svg'

function svgElement(name, attributes, label) {
  const element = document.createElementNS(svgNamespace, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  if (label) element.textContent = label
  return element
}

export function createReferralDiagram(groups, onSelect) {
  const chart = document.getElementById('referral-chart')
  chart.replaceChildren()
  const overview = document.getElementById('diagram-overview')
  const committees = new Map()
  const topics = groups.map(({ section, rows }, index) => {
    const topic = rows[0].dataset.topic
    const heading = section.querySelector('h3')
    const label = heading.firstChild.textContent.trim()
    const node = { id: heading.id, value: topic, label, size: 0, routes: new Map() }
    for (const row of rows) {
      const name = row.dataset.committee
      if (!name) continue
      if (!committees.has(name)) committees.set(name, { value: name, label: name, size: 0, positionTotal: 0, connections: [] })
      const committee = committees.get(name)
      if (!node.routes.has(name)) {
        const route = { topic: node, committee, bills: [] }
        node.routes.set(name, route)
        committee.connections.push(route)
      }
      node.routes.get(name).bills.push(row)
      node.size += 1
      committee.size += 1
      committee.positionTotal += index
    }
    return node
  }).filter(node => node.size)
  if (!topics.length) return

  const destinations = [...committees.values()].sort(
    (a, b) => a.positionTotal / a.size - b.positionTotal / b.size || a.label.localeCompare(b.label)
  )
  const width = Math.min(1100, chart.parentElement.clientWidth)
  const compact = width < 1000
  const left = compact ? Math.max(92, width * .31) : 250
  const right = compact ? width * .62 : 746
  const labelGap = compact ? 12 : 16
  const lineHeight = 14
  chart.classList.toggle('is-compact', compact)
  const measure = document.createElement('canvas').getContext('2d')
  // Highlighted labels turn bold, so measure at the wider weight.
  measure.font = `700 ${compact ? 12 : 14}px ${getComputedStyle(chart).fontFamily}`

  function wrapLabel(label, space) {
    const lines = []
    for (const word of label.split(' ')) {
      const joined = lines.length ? `${lines.at(-1)} ${word}` : word
      if (lines.length && measure.measureText(joined).width <= space) lines[lines.length - 1] = joined
      else lines.push(word)
    }
    return lines
  }
  for (const node of topics) node.lines = wrapLabel(node.label, left - labelGap)
  for (const node of destinations) node.lines = wrapLabel(node.label, width - right - labelGap)

  const heightPerBill = 8
  const nodeGap = 22
  function position(nodes) {
    let y = 45
    for (const node of nodes) {
      const barHeight = node.size * heightPerBill
      node.top = y
      node.slot = Math.max(barHeight, (node.lines.length - 1) * lineHeight)
      node.y = node.nextY = y + (node.slot - barHeight) / 2
      y += node.slot + nodeGap
    }
    return y
  }
  const height = Math.max(position(topics), position(destinations))
  chart.setAttribute('viewBox', `0 0 ${width} ${height}`)
  chart.setAttribute('width', width)
  chart.setAttribute('height', height)

  const join = 4
  const shoulder = 12
  const terminalWidth = 8
  const controlLeft = left + (right - left) * .45
  const controlRight = right - (right - left) * .45
  const routes = []
  const endpoints = []
  let hovered
  let focused
  const totals = `${topics.length} topics · ${destinations.length} committees · ${billCount(topics.reduce((total, topic) => total + topic.size, 0))}`

  function billCount(count) {
    return `${count} ${count === 1 ? 'bill' : 'bills'}`
  }

  function connectionsFor(node) {
    return node.routes ? [...node.routes.values()] : node.connections
  }

  function describe(node) {
    const count = connectionsFor(node).length
    const noun = node.routes ? 'committee' : 'topic'
    return `${billCount(node.size)} across ${count} ${noun}${count === 1 ? '' : 's'}`
  }

  function drawHighlight() {
    const active = hovered || focused
    const connected = new Set(active ? connectionsFor(active) : [])
    chart.classList.toggle('has-highlight', Boolean(active))
    overview.textContent = active ? `${active.label} · ${describe(active)}` : totals
    for (const route of routes) {
      route.path.classList.toggle('is-highlighted', connected.has(route))
    }
    for (const { element, node, connections } of endpoints) {
      element.classList.toggle('is-highlighted', node === active)
      element.classList.toggle('is-connected', connections.some(route => connected.has(route)))
    }
  }

  function wireEndpoint(element, node) {
    element.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return
      hovered = node
      drawHighlight()
    })
    element.addEventListener('pointerleave', () => {
      if (hovered !== node) return
      hovered = undefined
      drawHighlight()
    })
    element.addEventListener('focus', () => {
      if (!element.matches(':focus-visible')) return
      focused = node
      drawHighlight()
    })
    element.addEventListener('blur', () => {
      if (focused !== node) return
      focused = undefined
      drawHighlight()
    })
    element.addEventListener('click', () => onSelect(node.routes ? 'topic' : 'committee', node.value))
    element.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      if (!event.repeat) onSelect(node.routes ? 'topic' : 'committee', node.value)
    })
  }

  for (const topic of topics) {
    for (const committee of destinations) {
      const route = topic.routes.get(committee.label)
      if (!route) continue
      const thickness = route.bills.length * heightPerBill
      const y1 = topic.nextY
      const y2 = committee.nextY
      topic.nextY += thickness
      committee.nextY += thickness

      const path = `M ${left - join} ${y1} H ${left + shoulder}
        C ${controlLeft} ${y1}, ${controlRight} ${y2}, ${right - shoulder} ${y2} H ${right + join}
        v ${thickness} H ${right - shoulder}
        C ${controlRight} ${y2 + thickness}, ${controlLeft} ${y1 + thickness}, ${left + shoulder} ${y1 + thickness}
        H ${left - join} Z`
      route.path = svgElement('path', {
        d: path, class: 'referral-band', 'data-topic': topic.id, 'aria-hidden': 'true'
      })
      chart.append(route.path)
      routes.push(route)
    }
  }

  function drawColumn(nodes, x, end, heading) {
    const labelX = end ? x - labelGap : x + labelGap
    const anchor = end ? 'end' : 'start'
    const column = svgElement('g', {})
    column.append(svgElement('text', { x: labelX, y: 24, 'text-anchor': anchor, class: 'chart-heading', 'aria-hidden': 'true' }, heading))
    for (const node of nodes) {
      const barHeight = node.size * heightPerBill
      const connections = connectionsFor(node)
      const bottom = node.y + barHeight
      // A flat inner edge overlaps the ribbons and masks antialiasing at the join.
      const inner = end ? x + 1 : x - 1
      const outer = end ? x - terminalWidth : x + terminalWidth
      const corner = end ? outer + 2 : outer - 2
      const terminal = `M ${inner} ${node.y} H ${corner}
        Q ${outer} ${node.y} ${outer} ${node.y + 2} V ${bottom - 2}
        Q ${outer} ${bottom} ${corner} ${bottom} H ${inner} Z`
      const endpoint = svgElement('g', {
        class: 'referral-endpoint',
        tabindex: '0',
        role: 'button',
        'data-topic': node.id || '',
        'aria-label': `${node.label}, ${describe(node)}`
      })
      const inset = compact ? 0 : 8
      const label = svgElement('text', { 'text-anchor': anchor, 'dominant-baseline': 'central', 'aria-hidden': 'true' })
      const firstLine = node.y + barHeight / 2 - (node.lines.length - 1) * lineHeight / 2
      label.append(...node.lines.map((line, index) =>
        svgElement('tspan', { x: labelX, y: firstLine + index * lineHeight }, line)))
      const hitX = end ? inset : x
      endpoint.append(
        svgElement('rect', {
          class: 'referral-endpoint-hit', x: hitX, y: node.top - 9,
          width: end ? x - inset : width - x - inset, height: node.slot + 18, rx: 5,
          'aria-hidden': 'true'
        }),
        svgElement('path', { class: 'referral-terminal', d: terminal, 'aria-hidden': 'true' }),
        label
      )
      endpoints.push({ element: endpoint, node, connections })
      wireEndpoint(endpoint, node)
      column.append(endpoint)
    }
    chart.append(column)
  }
  drawColumn(topics, left, true, 'Topic')
  drawColumn(destinations, right, false, 'Committee')

  drawHighlight()
}
