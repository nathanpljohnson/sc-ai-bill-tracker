const dotPositions = [
  [48, 43], [68, 68], [25, 65], [77, 28], [28, 22], [57, 86],
  [13, 43], [88, 53], [51, 14], [18, 86], [84, 87]
]
const labelZoom = .84
const mapColors = ['#516482', '#8d6438', '#28715c', '#8c5663', '#637641', '#3a7280']

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function billLabel(row) {
  const link = row.querySelector('.bill-intro a')
  return link.querySelector('.num')?.textContent || link.textContent.split('·').at(-1).trim()
}

function proposalTitle(row) {
  const proposal = row.closest('.companion-set')?.querySelector('.companion-proposal h4')
  if (proposal) return proposal.textContent
  const link = row.querySelector('.bill-intro a')
  return link.lastChild.textContent.trim()
}

export function createBillMap(groups) {
  const map = document.querySelector('.bill-map')
  const viewport = map.querySelector('.map-viewport')
  const world = map.querySelector('.map-world')
  const empty = map.querySelector('.map-empty')
  const topicSelect = document.getElementById('map-topic')
  const minus = document.getElementById('map-minus')
  const plus = document.getElementById('map-plus')
  const reset = document.getElementById('map-reset')
  const hint = document.querySelector('.map-quick-preview')
  const hintTitle = hint.querySelector('.map-quick-title')
  const hintSummary = hint.querySelector('.map-quick-summary')
  const canHover = window.matchMedia('(hover: hover)')
  const dialog = document.getElementById('map-preview')
  const dialogBody = dialog.querySelector('.map-preview-body')
  const dialogTitle = document.getElementById('map-preview-title')

  let scale = 1
  let x = 0
  let y = 0
  let fitScale = 1
  let selected
  let dragged = false
  let downPoint
  const pointers = new Map()
  let hintTarget
  let dismissTimer

  function hideHint() {
    clearTimeout(dismissTimer)
    hintTarget = undefined
    hint.hidden = true
  }

  function positionHint() {
    if (!hintTarget) return
    const target = hintTarget.getBoundingClientRect()
    const board = viewport.getBoundingClientRect()
    const screenWidth = document.documentElement.clientWidth
    const screenHeight = document.documentElement.clientHeight
    if (!hintTarget.getClientRects().length ||
      target.right <= board.left || target.left >= board.right ||
      target.bottom <= Math.max(board.top, 0) || target.top >= Math.min(board.bottom, screenHeight)) {
      hideHint()
      return
    }

    const gap = 10
    const roomRight = screenWidth - target.right - gap
    const roomLeft = target.left - gap
    let left = target.left
    let top = target.bottom + gap
    if (roomRight >= hint.offsetWidth || roomLeft >= hint.offsetWidth) {
      left = roomRight >= hint.offsetWidth ? target.right + gap : target.left - gap - hint.offsetWidth
      top = target.top + (target.height - hint.offsetHeight) / 2
    } else if (top + hint.offsetHeight > screenHeight - gap) {
      top = target.top - gap - hint.offsetHeight
    }
    hint.style.left = `${clamp(left, gap, screenWidth - gap - hint.offsetWidth)}px`
    hint.style.top = `${clamp(top, gap, screenHeight - gap - hint.offsetHeight)}px`
  }

  function showHint(target, item) {
    if (dialog.open || pointers.size) return
    clearTimeout(dismissTimer)
    hintTarget = target
    hintTitle.textContent = item.title
    hintSummary.textContent = item.summary.textContent
    hint.hidden = false
    positionHint()
  }

  function deferHintDismiss() {
    clearTimeout(dismissTimer)
    dismissTimer = setTimeout(() => {
      if (hintTarget === document.activeElement && hintTarget?.matches(':focus-visible')) return
      hideHint()
    }, 160)
  }

  hint.addEventListener('pointerenter', () => clearTimeout(dismissTimer))
  hint.addEventListener('pointerleave', deferHintDismiss)
  window.addEventListener('scroll', positionHint, { passive: true })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && hintTarget) {
      hideHint()
      event.preventDefault()
    }
  })

  function preview(item) {
    hideHint()
    const visibleRows = item.rows.filter(row => !row.hidden)
    dialogTitle.textContent = item.title
    const content = []
    content.push(item.summary.cloneNode(true))
    for (const row of visibleRows) {
      const version = element('div', 'map-preview-version')
      const link = row.querySelector('.bill-intro a')
      const heading = element('h4')
      const number = billLabel(row)
      const label = item.companion ? link.textContent : `Read more · ${number}`
      const detail = element('a', '', label)
      detail.href = link.href
      heading.append(detail)
      version.append(heading, row.querySelector('.bill-facts').cloneNode(true))
      content.push(version)
    }
    dialogBody.replaceChildren(...content)
    dialog.showModal()
  }

  const topics = groups.map(({ section, rows }, index) => {
    const heading = section.querySelector('h3')
    const title = heading.firstChild.textContent.trim()
    const card = element('section', 'map-cluster')
    const headingWrapper = element('h3')
    const zoom = element('button', 'map-cluster-title', title)
    zoom.type = 'button'
    zoom.setAttribute('aria-label', `Zoom to ${title}`)
    headingWrapper.append(zoom)
    const tally = element('p', 'map-tally')
    const nodes = element('ul', 'map-nodes')
    nodes.setAttribute('role', 'list')
    const items = []
    const paired = new Map()
    for (const row of rows) {
      const companion = row.closest('.companion-set')
      if (companion && paired.has(companion)) {
        paired.get(companion).rows.push(row)
        continue
      }
      const summary = companion?.querySelector('.companion-proposal .bill-preview') || row.querySelector('.bill-preview')
      const item = { rows: [row], title: proposalTitle(row), summary, companion }
      const node = element('li')
      const control = element(companion ? 'button' : 'a', 'map-bill')
      if (companion) {
        control.type = 'button'
        control.setAttribute('aria-haspopup', 'dialog')
      } else {
        control.href = row.querySelector('.bill-intro a').href
        control.draggable = false
      }

      const description = element('span', '', summary.textContent)
      description.id = `map-summary-${index}-${items.length}`
      description.hidden = true
      control.setAttribute('aria-describedby', description.id)

      const number = element('span', 'map-bill-number')
      const dot = element('span', 'map-dot')
      dot.setAttribute('aria-hidden', 'true')
      control.append(dot, element('span', 'map-bill-title', item.title), number)
      control.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') showHint(control, item)
      })
      control.addEventListener('pointerleave', deferHintDismiss)
      control.addEventListener('focus', () => {
        if (control.matches(':focus-visible')) showHint(control, item)
      })
      control.addEventListener('blur', () => {
        if (hintTarget === control && !control.matches(':hover')) deferHintDismiss()
      })
      control.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        if (companion || event.pointerType === 'touch' || !canHover.matches) {
          event.preventDefault()
          preview(item)
        }
      })
      node.append(control, description)
      nodes.append(node)
      Object.assign(item, { node, button: control, number })
      if (companion) paired.set(companion, item)
      items.push(item)
    }
    card.style.setProperty('--cluster-accent', mapColors[index % mapColors.length])
    card.append(headingWrapper, tally, nodes)
    world.append(card)
    const option = new Option(title, heading.id)
    topicSelect.add(option)
    const topic = { id: heading.id, card, option, tally, items }
    zoom.addEventListener('click', () => focusTopic(topic))
    return topic
  })

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value))
  }

  function constrain(offset, viewportSize, worldSize) {
    if (worldSize <= viewportSize) return (viewportSize - worldSize) / 2
    return clamp(offset, viewportSize - worldSize - 16, 16)
  }

  function draw() {
    x = constrain(x, viewport.clientWidth, world.offsetWidth * scale)
    y = constrain(y, viewport.clientHeight, world.offsetHeight * scale)
    world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
    world.classList.toggle('map-close', scale >= labelZoom)
    world.style.setProperty('--overview-heading-size', `${Math.max(25, 12 / scale)}px`)
    minus.disabled = scale <= fitScale + .001
    plus.disabled = scale >= 2
    positionHint()
  }

  function layout() {
    const compact = viewport.clientWidth < 540
    const columns = compact ? 3 : 4
    const width = compact ? 266 : 302
    const gap = compact ? 16 : 43
    const margin = 22
    const levels = Array.from({ length: columns }, (_, index) => margin + [12, 44, 0, 30][index])
    world.style.setProperty('--region-width', `${width}px`)
    world.classList.add('map-close')

    const regions = topics.filter(topic => !topic.card.hidden).map(topic => {
      topic.card.style.height = ''
      const height = Math.max(174, topic.card.offsetHeight + 8)
      return { topic, height }
    })
    regions.sort((a, b) => b.height - a.height)

    for (const [index, { topic, height }] of regions.entries()) {
      const column = levels.indexOf(Math.min(...levels))
      const drift = compact ? 0 : [4, -8, 12, -4][index % 4]
      topic.card.style.left = `${margin + column * (width + gap) + drift}px`
      topic.card.style.top = `${levels[column]}px`
      topic.card.style.height = `${height}px`
      levels[column] += height + gap

      const visible = topic.items.filter(item => !item.node.hidden)
      const dense = visible.length > dotPositions.length
      const dotRows = Math.ceil(visible.length / 4)
      visible.forEach((item, index) => {
        const [left, top] = dense
          ? [13 + (index % 4) * 25, 12 + Math.floor(index / 4) * (76 / (dotRows - 1))]
          : dotPositions[index]
        item.node.style.setProperty('--dot-x', `${left}%`)
        item.node.style.setProperty('--dot-y', `${top}%`)
      })
    }
    const occupied = Math.min(regions.length, columns)
    world.style.width = `${occupied * width + (occupied - 1) * gap + margin * 2}px`
    world.style.height = `${Math.max(...levels) - gap + margin}px`
  }

  function fit() {
    selected = undefined
    topicSelect.value = ''
    layout()
    fitScale = Math.min(
      (viewport.clientWidth - 24) / world.offsetWidth,
      (viewport.clientHeight - 24) / world.offsetHeight,
      1
    )
    scale = fitScale
    x = (viewport.clientWidth - world.offsetWidth * scale) / 2
    y = (viewport.clientHeight - world.offsetHeight * scale) / 2
    draw()
  }

  function focusTopic(topic) {
    selected = topic
    topicSelect.value = topic.id
    const { card } = topic
    scale = Math.max(fitScale, Math.min(
      (viewport.clientWidth - 28) / card.offsetWidth,
      1.5
    ))
    x = viewport.clientWidth / 2 - (card.offsetLeft + card.offsetWidth / 2) * scale
    const visibleHeight = Math.min(card.offsetHeight * scale, viewport.clientHeight - 28)
    y = (viewport.clientHeight - visibleHeight) / 2 - card.offsetTop * scale
    draw()
  }

  function zoomAt(factor, centerX = viewport.clientWidth / 2, centerY = viewport.clientHeight / 2) {
    const next = clamp(scale * factor, fitScale, 2)
    x = centerX - (centerX - x) * next / scale
    y = centerY - (centerY - y) * next / scale
    scale = next
    draw()
  }

  function update() {
    const visible = []
    for (const topic of topics) {
      let total = 0
      for (const item of topic.items) {
        const rows = item.rows.filter(row => !row.hidden)
        const label = rows.map(billLabel).join(' / ')
        item.node.hidden = !rows.length
        item.number.textContent = rows.length > 1 ? billLabel(rows[0]) + ' +' : label
        item.button.setAttribute('aria-label', `${label} · ${item.title}`)
        total += rows.length
      }
      topic.tally.textContent = `${total} ${total === 1 ? 'bill' : 'bills'}`
      topic.card.hidden = topic.option.hidden = !total
      if (total) visible.push(topic)
    }
    world.hidden = !visible.length
    empty.hidden = Boolean(visible.length)
    topicSelect.disabled = reset.disabled = !visible.length
    if (!visible.length) {
      plus.disabled = minus.disabled = true
      return
    }
    const current = selected
    fit()
    if (visible.length === 1) focusTopic(visible[0])
    else if (current && !current.card.hidden) focusTopic(current)
  }

  topicSelect.addEventListener('change', () => {
    const topic = topics.find(item => item.id === topicSelect.value)
    if (topic) focusTopic(topic)
    else fit()
  })
  reset.addEventListener('click', fit)
  minus.addEventListener('click', () => zoomAt(1 / 1.3))
  plus.addEventListener('click', () => zoomAt(1.3))
  viewport.addEventListener('keydown', event => {
    const direction = { ArrowLeft: [55, 0], ArrowRight: [-55, 0], ArrowUp: [0, 55], ArrowDown: [0, -55] }[event.key]
    if (!direction || world.hidden) return
    event.preventDefault()
    x += direction[0]
    y += direction[1]
    draw()
  })
  viewport.addEventListener('focusin', event => {
    if (pointers.size || event.target === viewport) return
    const node = event.target.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    if (node.left < bounds.left || node.right > bounds.right) x += bounds.left + bounds.width / 2 - (node.left + node.width / 2)
    if (node.top < bounds.top || node.bottom > bounds.bottom) y += bounds.top + bounds.height / 2 - (node.top + node.height / 2)
    draw()
  })

  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || world.hidden) return
    if (!pointers.size) {
      hideHint()
      downPoint = { x: event.clientX, y: event.clientY }
      dragged = false
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  })
  viewport.addEventListener('pointermove', event => {
    const before = pointers.get(event.pointerId)
    if (!before) return
    const next = { x: event.clientX, y: event.clientY }
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1]
    if (other) {
      const bounds = viewport.getBoundingClientRect()
      const distance = Math.hypot(before.x - other.x, before.y - other.y)
      if (distance > 0) {
        zoomAt(Math.hypot(next.x - other.x, next.y - other.y) / distance,
          (before.x + other.x) / 2 - bounds.left, (before.y + other.y) / 2 - bounds.top)
      }
      x += (next.x - before.x) / 2
      y += (next.y - before.y) / 2
      dragged = true
    } else {
      if (!dragged && Math.hypot(next.x - downPoint.x, next.y - downPoint.y) < 5) return
      x += next.x - before.x
      y += next.y - before.y
      dragged = true
    }
    pointers.set(event.pointerId, next)
    if (!viewport.hasPointerCapture(event.pointerId)) viewport.setPointerCapture(event.pointerId)
    viewport.classList.add('is-dragging')
    draw()
  })
  function endPointer(event) {
    pointers.delete(event.pointerId)
    if (!pointers.size) viewport.classList.remove('is-dragging')
  }
  viewport.addEventListener('pointerup', endPointer)
  viewport.addEventListener('pointercancel', endPointer)
  viewport.addEventListener('lostpointercapture', endPointer)
  viewport.addEventListener('pointerleave', event => {
    if (!viewport.hasPointerCapture(event.pointerId)) endPointer(event)
  })
  viewport.addEventListener('click', event => {
    if (dragged && event.detail) {
      event.preventDefault()
      event.stopPropagation()
    }
  }, true)

  map.hidden = false
  document.getElementById('bill-source').hidden = true
  document.querySelector('.topic-index').hidden = true
  function refreshLayout() {
    if (world.hidden) return
    const topic = selected
    fit()
    if (topic) focusTopic(topic)
  }
  const observer = new ResizeObserver(refreshLayout)
  observer.observe(viewport)
  document.fonts.ready.then(refreshLayout)

  return {
    update,
    openTopic(id) {
      const topic = topics.find(item => item.id === id && !item.card.hidden)
      if (!topic) return false
      focusTopic(topic)
      return true
    }
  }
}
