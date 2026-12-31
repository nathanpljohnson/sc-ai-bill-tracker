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
  const world = map.querySelector('.map-world')
  const empty = map.querySelector('.map-empty')
  const topicSelect = document.getElementById('map-topic')
  const dialog = document.getElementById('map-preview')
  const dialogBody = dialog.querySelector('.map-preview-body')
  const dialogTitle = document.getElementById('map-preview-title')
  let selected

  function preview(item) {
    const visibleRows = item.rows.filter(row => !row.hidden)
    dialogTitle.textContent = item.title
    const content = [item.summary.cloneNode(true)]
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

  const topics = groups.map(({ section, rows }) => {
    const heading = section.querySelector('h3')
    const title = heading.firstChild.textContent.trim()
    const card = element('section', 'map-cluster')
    const headingWrapper = element('h4')
    const zoom = element('button', 'map-cluster-title', title)
    zoom.type = 'button'
    const arrow = element('span', 'map-arrow', '→')
    arrow.setAttribute('aria-hidden', 'true')
    zoom.append(arrow)
    zoom.setAttribute('aria-label', `Browse ${title}`)
    const detailTitle = element('span', 'map-detail-title', title)
    headingWrapper.append(zoom, detailTitle)
    const tally = element('p', 'map-tally')
    const header = element('header', 'map-cluster-header')
    header.append(headingWrapper, tally)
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
      const control = element('button', 'map-bill')
      control.type = 'button'
      control.setAttribute('aria-haspopup', 'dialog')
      const number = element('span', 'map-bill-number')
      control.append(number, element('span', 'map-bill-title', item.title))
      control.addEventListener('click', () => preview(item))
      node.append(control)
      nodes.append(node)
      Object.assign(item, { node, button: control, number })
      if (companion) paired.set(companion, item)
      items.push(item)
    }
    card.dataset.topic = heading.id
    card.append(header, nodes)
    world.append(card)
    const option = new Option(title, heading.id)
    topicSelect.add(option)
    const topic = { id: heading.id, card, option, tally, items }
    headingWrapper.tabIndex = -1
    zoom.addEventListener('click', () => {
      showTopic(topic)
      headingWrapper.focus()
    })
    return topic
  })

  function showTopic(topic) {
    selected = topic
    topicSelect.value = topic?.id || ''
    world.classList.toggle('map-detail', Boolean(topic))
    for (const entry of topics) {
      entry.card.hidden = entry.option.hidden || Boolean(topic && topic !== entry)
    }
  }

  function update() {
    let visible = 0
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
      topic.option.hidden = !total
      if (total) visible++
    }
    world.hidden = !visible
    empty.hidden = Boolean(visible)
    topicSelect.disabled = !visible
    showTopic(selected?.option.hidden ? undefined : selected)
  }

  topicSelect.addEventListener('change', () => {
    const topic = topics.find(item => item.id === topicSelect.value && !item.option.hidden)
    showTopic(topic)
  })

  map.hidden = false
  document.getElementById('bill-source').hidden = true
  document.querySelector('.topic-index').hidden = true

  return {
    update,
    openTopic(id) {
      const topic = topics.find(item => item.id === id && !item.option.hidden)
      if (!topic) return false
      showTopic(topic)
      return true
    }
  }
}
