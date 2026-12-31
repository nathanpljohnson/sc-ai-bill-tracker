const svgNamespace = 'http://www.w3.org/2000/svg'

function svgElement(name, attributes, label) {
  const element = document.createElementNS(svgNamespace, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  if (label) element.textContent = label
  return element
}

export function createReferralChart(groups) {
  const section = document.querySelector('.referrals')
  const chart = document.getElementById('referral-chart')
  const topicPicker = document.getElementById('referral-topic')
  const committeePicker = document.getElementById('referral-committee')
  const overview = document.getElementById('referral-overview')
  const viewBills = document.getElementById('referral-view-bills')
  const results = section.querySelector('.referral-results')
  const resultsTitle = document.getElementById('referral-results-title')
  const resultsList = section.querySelector('.referral-results-list')
  const summary = document.getElementById('referral-results-summary')
  const status = document.getElementById('referral-status')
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
  const heightPerBill = 8
  const nodeGap = 16
  function position(nodes) {
    let y = 45
    for (const node of nodes) {
      node.y = y
      node.nextY = y
      y += node.size * heightPerBill + nodeGap
    }
    return y
  }
  const width = 1100
  const height = Math.max(position(topics), position(destinations))
  chart.setAttribute('viewBox', `0 0 ${width} ${height}`)
  chart.setAttribute('width', width)
  chart.setAttribute('height', height)

  const left = 250
  const right = 746
  const join = 4
  const shoulder = 12
  const terminalWidth = 8
  const controlLeft = left + 224
  const controlRight = right - 224
  const routes = []
  const endpoints = []
  let hovered
  let focused
  let selected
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
    const active = hovered || focused || selected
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
    element.addEventListener('click', () => selectEndpoint(selected === node ? undefined : node))
    element.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      if (!event.repeat) selectEndpoint(selected === node ? undefined : node)
    })
  }

  for (const topic of topics) {
    topicPicker.add(new Option(topic.label, topic.id))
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

  for (const committee of [...destinations].sort((a, b) => a.label.localeCompare(b.label))) {
    committeePicker.add(new Option(committee.label, committee.value))
  }

  function drawColumn(nodes, x, end, heading) {
    const labelX = end ? x - 16 : x + 16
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
        'aria-pressed': 'false',
        'aria-controls': 'referral-results',
        'data-topic': node.id || '',
        'aria-label': `${node.label}, ${describe(node)}`
      })
      const inset = 8
      const hitX = end ? inset : x
      endpoint.append(
        svgElement('rect', {
          class: 'referral-endpoint-hit', x: hitX, y: node.y - 5,
          width: end ? x - inset : width - x - inset, height: barHeight + 10, rx: 5,
          'aria-hidden': 'true'
        }),
        svgElement('path', { class: 'referral-terminal', d: terminal, 'aria-hidden': 'true' }),
        svgElement('text', { x: labelX, y: node.y + barHeight / 2, 'text-anchor': anchor, 'dominant-baseline': 'central', 'aria-hidden': 'true' }, node.label)
      )
      endpoints.push({ element: endpoint, node, connections })
      wireEndpoint(endpoint, node)
      column.append(endpoint)
    }
    chart.append(column)
  }
  drawColumn(topics, left, true, 'Topic')
  drawColumn(destinations, right, false, 'Committee')

  function renderBills(node) {
    const groups = [...connectionsFor(node)].sort((a, b) => b.bills.length - a.bills.length).map(route => {
      const counterpart = node.routes ? route.committee : route.topic
      const group = document.createElement('section')
      group.className = 'referral-result-group'
      const heading = document.createElement('h4')
      heading.textContent = `${counterpart.label} · ${billCount(route.bills.length)}`
      const list = document.createElement('ul')
      list.setAttribute('role', 'list')
      const recentBills = [...route.bills].sort((a, b) => {
        const first = a.querySelector('time')?.dateTime || ''
        const second = b.querySelector('time')?.dateTime || ''
        return second.localeCompare(first)
      })
      list.append(...recentBills.map(row => {
        const item = document.createElement('li')
        item.className = 'bill'
        item.append(...[...row.children].map(child => child.cloneNode(true)))
        const proposal = row.closest('.companion-set')?.querySelector('.companion-proposal')
        if (proposal) item.querySelector('.bill-intro').prepend(proposal.cloneNode(true))
        return item
      }))
      group.append(heading, list)
      return group
    })
    resultsList.replaceChildren(...groups)
  }

  function selectEndpoint(node) {
    selected = node
    topicPicker.value = node?.id || ''
    committeePicker.value = node && !node.routes ? node.value : ''
    for (const { element, node: endpoint } of endpoints) {
      element.setAttribute('aria-pressed', String(endpoint === selected))
    }

    const url = new URL(location.href)
    url.searchParams.delete('band')
    if (node) url.searchParams.set('referral', node.id || node.value)
    else url.searchParams.delete('referral')
    history.replaceState(null, '', url)

    results.hidden = viewBills.hidden = !node
    if (node) {
      summary.textContent = describe(node)
      resultsTitle.textContent = node.label
      renderBills(node)
      status.textContent = `${node.label}. ${describe(node)}. Bills are listed below.`
    } else {
      resultsList.replaceChildren()
      status.textContent = ''
    }
    drawHighlight()
  }

  topicPicker.addEventListener('change', () => selectEndpoint(topics.find(topic => topic.id === topicPicker.value)))
  committeePicker.addEventListener('change', () => selectEndpoint(committees.get(committeePicker.value)))
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && section.contains(document.activeElement)) {
      hovered = focused = undefined
      selectEndpoint()
    }
  })
  section.hidden = false
  const params = new URLSearchParams(location.search)
  const initial = params.get('referral')
  const legacy = new URLSearchParams(params.get('band') || '')
  const legacyRoute = topics.find(topic => topic.value === legacy.get('topic'))?.routes.get(legacy.get('committee'))
  selectEndpoint(topics.find(topic => topic.id === initial) || committees.get(initial) || legacyRoute?.committee)
}
