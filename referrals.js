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
  const picker = document.getElementById('referral-topic')
  const committeeList = document.getElementById('referral-committees')
  const mobileButtons = new Map()
  let displayedTopic
  const results = section.querySelector('.referral-results')
  const resultsList = section.querySelector('.referral-results-list')
  const summary = document.getElementById('referral-results-summary')
  const status = document.getElementById('referral-status')
  const committees = new Map()
  const topics = groups.map(({ section, rows }, index) => {
    const topic = rows[0].dataset.topic
    const heading = section.querySelector('h3')
    const label = heading.firstChild.textContent.trim()
    const node = { value: topic, id: heading.id, label, size: 0, routes: new Map() }
    for (const row of rows) {
      const name = row.dataset.committee
      if (!name) continue
      if (!committees.has(name)) committees.set(name, { label: name, size: 0, positionTotal: 0 })
      const committee = committees.get(name)
      if (!node.routes.has(name)) node.routes.set(name, { topic, committee, bills: [] })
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
  const terminalWidth = 8
  const controlLeft = left + 224
  const controlRight = right - 224
  const routes = []
  const endpoints = []
  let hovered
  let focused
  let highlighted

  function drawHighlight() {
    highlighted?.element.classList.remove('is-highlighted')
    highlighted = hovered || focused
    highlighted?.element.classList.add('is-highlighted')
    const connected = new Set(highlighted?.routes)
    chart.classList.toggle('has-highlight', Boolean(highlighted))
    for (const route of routes) {
      route.link.classList.toggle('is-highlighted', connected.has(route))
    }
    for (const { element, connections } of endpoints) {
      element.classList.toggle('is-connected', connections.some(route => connected.has(route)))
    }
  }

  function previewConnections(element, connections) {
    const target = { element, routes: connections }
    element.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return
      hovered = target
      drawHighlight()
    })
    element.addEventListener('pointerleave', () => {
      if (hovered !== target) return
      hovered = undefined
      drawHighlight()
    })
    element.addEventListener('focus', () => {
      if (!element.matches(':focus-visible')) return
      focused = target
      drawHighlight()
    })
    element.addEventListener('blur', () => {
      if (focused !== target) return
      focused = undefined
      drawHighlight()
    })
  }

  for (const topic of topics) {
    picker.add(new Option(topic.label, topic.value))
    for (const committee of destinations) {
      const route = topic.routes.get(committee.label)
      if (!route) continue
      const thickness = route.bills.length * heightPerBill
      const y1 = topic.nextY
      const y2 = committee.nextY
      topic.nextY += thickness
      committee.nextY += thickness

      const path = `M ${left - join} ${y1} H ${left}
        C ${controlLeft} ${y1}, ${controlRight} ${y2}, ${right} ${y2} H ${right + join}
        v ${thickness} H ${right}
        C ${controlRight} ${y2 + thickness}, ${controlLeft} ${y1 + thickness}, ${left} ${y1 + thickness}
        H ${left - join} Z`
      const count = route.bills.length
      route.label = `${topic.label} → ${committee.label} · ${count} ${count === 1 ? 'bill' : 'bills'}`
      route.value = new URLSearchParams({ topic: route.topic, committee: committee.label }).toString()
      const query = new URLSearchParams({ band: route.value })
      const link = svgElement('a', { href: `?${query}#referrals-title`, 'aria-label': route.label, class: 'referral-band', 'data-topic': topic.id })
      link.append(svgElement('title', {}, route.label), svgElement('path', { d: path }))
      link.addEventListener('click', event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        showRoute(route)
      })
      chart.append(link)
      route.link = link
      routes.push(route)
      previewConnections(link, [route])
    }
  }

  function drawColumn(nodes, x, end, heading) {
    const labelX = end ? x - 16 : x + 16
    const anchor = end ? 'end' : 'start'
    const column = svgElement('g', {})
    column.append(svgElement('text', { x: labelX, y: 24, 'text-anchor': anchor, class: 'chart-heading', 'aria-hidden': 'true' }, heading))
    for (const node of nodes) {
      const barHeight = node.size * heightPerBill
      const connections = end ? [...node.routes.values()] : routes.filter(route => route.committee === node)
      const endpoint = svgElement('g', {
        class: 'referral-endpoint',
        tabindex: '0',
        role: 'group',
        'data-topic': node.id || '',
        'aria-label': `${node.label}, ${connections.length} ${connections.length === 1 ? 'connection' : 'connections'}`
      })
      const inset = 8
      const hitX = end ? inset : x
      endpoint.append(
        svgElement('rect', {
          class: 'referral-endpoint-hit', x: hitX, y: node.y - 5,
          width: end ? x - inset : width - x - inset, height: barHeight + 10, rx: 5,
          'aria-hidden': 'true'
        }),
        svgElement('rect', {
          class: 'referral-terminal', x: end ? x - terminalWidth : x, y: node.y,
          width: terminalWidth, height: barHeight, rx: 2, 'aria-hidden': 'true'
        }),
        svgElement('text', { x: labelX, y: node.y + barHeight / 2, 'text-anchor': anchor, 'dominant-baseline': 'central', 'aria-hidden': 'true' }, node.label)
      )
      endpoints.push({ element: endpoint, connections })
      previewConnections(endpoint, connections)
      column.append(endpoint)
    }
    chart.append(column)
  }
  drawColumn(topics, left, true, 'Topic')
  drawColumn(destinations, right, false, 'Committee')
  function showTopic(topic) {
    if (topic === displayedTopic) return
    displayedTopic = topic
    picker.value = topic.value
    mobileButtons.clear()
    const topicRoutes = [...topic.routes.values()].sort(
      (a, b) => b.bills.length - a.bills.length || a.committee.label.localeCompare(b.committee.label)
    )
    const items = topicRoutes.map(route => {
      const item = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'mobile-referral'
      button.setAttribute('aria-controls', 'referral-results')
      button.setAttribute('aria-pressed', 'false')
      const band = document.createElement('span')
      band.className = 'mobile-referral-band'
      band.style.setProperty('--band-share', route.bills.length / topic.size)
      band.dataset.topic = topic.id
      band.setAttribute('aria-hidden', 'true')
      const name = document.createElement('span')
      name.textContent = route.committee.label
      const count = document.createElement('span')
      count.className = 'mobile-referral-count'
      count.textContent = `${route.bills.length} ${route.bills.length === 1 ? 'bill' : 'bills'}`
      button.append(band, name, count)
      button.addEventListener('click', () => showRoute(route))
      mobileButtons.set(route, button)
      item.append(button)
      return item
    })
    committeeList.replaceChildren(...items)
  }

  function showRoute(active) {
    for (const route of routes) {
      if (route === active) route.link.setAttribute('aria-current', 'true')
      else route.link.removeAttribute('aria-current')
    }
    chart.classList.toggle('has-selection', Boolean(active))
    if (active) showTopic(topics.find(topic => topic.value === active.topic))
    for (const [route, button] of mobileButtons) {
      button.setAttribute('aria-pressed', String(route === active))
    }
    const url = new URL(location.href)
    if (active) url.searchParams.set('band', active.value)
    else url.searchParams.delete('band')
    history.replaceState(null, '', url)

    results.hidden = !active
    summary.textContent = active?.label || ''
    resultsList.replaceChildren(...(active?.bills || []).map(row => {
      const item = document.createElement('li')
      item.className = 'bill'
      item.append(...[...row.children].map(child => child.cloneNode(true)))
      const proposal = row.closest('.companion-set')?.querySelector('.companion-proposal')
      if (proposal) item.querySelector('.bill-intro').prepend(proposal.cloneNode(true))
      return item
    }))
    status.textContent = active
      ? active.label + '. Matching bills are directly below the diagram.'
      : `${displayedTopic.routes.size} committees for ${displayedTopic.label}.`
  }

  picker.addEventListener('change', () => {
    showTopic(topics.find(topic => topic.value === picker.value))
    showRoute(null)
  })
  section.hidden = false
  const initial = new URLSearchParams(location.search).get('band')
  const route = routes.find(item => item.value === initial)
  if (route) showRoute(route)
  else showTopic(topics[0])
}
