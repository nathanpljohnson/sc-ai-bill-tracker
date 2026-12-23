const svgNamespace = 'http://www.w3.org/2000/svg'
const colors = ['#5666b5', '#a76a32', '#26746a', '#90527a', '#527b48', '#34778c']

function svgElement(name, attributes, label) {
  const element = document.createElementNS(svgNamespace, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  if (label) element.textContent = label
  return element
}

export function createReferralChart(groups, selectRoute) {
  const section = document.querySelector('.referrals')
  const chart = document.getElementById('referral-chart')
  const picker = document.getElementById('referral-route')
  const committees = new Map()
  const topics = groups.map(({ rows }, index) => {
    const topic = rows[0].dataset.topic
    const label = rows[0].closest('.bill-group').querySelector('h3').firstChild.textContent.trim()
    const node = { label, color: colors[index % colors.length], size: 0, routes: new Map() }
    for (const row of rows) {
      const name = row.dataset.committee
      if (!name) continue
      if (!committees.has(name)) committees.set(name, { label: name, size: 0, positionTotal: 0 })
      const committee = committees.get(name)
      if (!node.routes.has(name)) node.routes.set(name, { topic, committee, count: 0 })
      node.routes.get(name).count += 1
      node.size += 1
      committee.size += 1
      committee.positionTotal += index
    }
    return node
  }).filter(node => node.size)
  if (!topics.length) return () => {}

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
  const height = Math.max(position(topics), position(destinations))
  chart.setAttribute('viewBox', `0 0 1100 ${height}`)
  chart.setAttribute('width', '1100')
  chart.setAttribute('height', height)

  const left = 250
  const right = 746
  const controlLeft = left + 195
  const controlRight = right - 195
  const routes = []
  for (const topic of topics) {
    for (const committee of destinations) {
      const route = topic.routes.get(committee.label)
      if (!route) continue
      const thickness = route.count * heightPerBill
      const y1 = topic.nextY
      const y2 = committee.nextY
      topic.nextY += thickness
      committee.nextY += thickness

      const path = `M ${left} ${y1} C ${controlLeft} ${y1}, ${controlRight} ${y2}, ${right} ${y2}
        v ${thickness} C ${controlRight} ${y2 + thickness}, ${controlLeft} ${y1 + thickness}, ${left} ${y1 + thickness} Z`
      const label = `${topic.label} → ${committee.label} · ${route.count} ${route.count === 1 ? 'bill' : 'bills'}`
      const query = new URLSearchParams({ topic: route.topic, committee: committee.label })
      const link = svgElement('a', { href: `?${query}#bill-results`, 'aria-label': label, class: 'referral-band' })
      link.append(svgElement('title', {}, label), svgElement('path', { d: path, fill: topic.color }))
      link.addEventListener('click', event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        selectRoute(route.topic, committee.label)
      })
      chart.append(link)
      route.link = link
      route.value = query.toString()
      routes.push(route)
      picker.add(new Option(label, route.value))
    }
  }

  function drawColumn(nodes, x, end, heading) {
    const labelX = end ? x - 13 : x + 13
    const anchor = end ? 'end' : 'start'
    const column = svgElement('g', { 'aria-hidden': 'true', 'pointer-events': 'none' })
    column.append(svgElement('text', { x: labelX, y: 24, 'text-anchor': anchor, class: 'chart-heading' }, heading))
    for (const node of nodes) {
      const barHeight = node.size * heightPerBill
      column.append(
        svgElement('rect', { x: end ? x - 7 : x, y: node.y, width: 7, height: barHeight, fill: node.color || '#1e2a78' }),
        svgElement('text', { x: labelX, y: node.y + barHeight / 2, 'text-anchor': anchor, 'dominant-baseline': 'central' }, node.label)
      )
    }
    chart.append(column)
  }
  drawColumn(topics, left, true, 'Topic')
  drawColumn(destinations, right, false, 'Committee')
  picker.addEventListener('change', () => {
    const route = routes.find(item => item.value === picker.value)
    if (route) selectRoute(route.topic, route.committee.label)
  })
  section.hidden = false

  return (topic, committee) => {
    const active = routes.find(route => route.topic === topic && route.committee.label === committee)
    for (const route of routes) {
      if (route === active) route.link.setAttribute('aria-current', 'true')
      else route.link.removeAttribute('aria-current')
    }
    chart.classList.toggle('has-selection', Boolean(active))
    picker.value = active?.value || ''
  }
}
