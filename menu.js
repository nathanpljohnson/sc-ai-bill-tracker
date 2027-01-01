import { element, normalize } from './bills.js?v=question-10'

export function createMenu({ button, label, items, onPick, onType, filterPlaceholder, centered = false }) {
  let value
  const list = element('div', { role: 'listbox', ariaLabel: label, className: 'menu-list' })
  const options = items.map(item => {
    const option = element('button', { type: 'button', role: 'option', tabIndex: -1 }, element('span', {}, item.text))
    if (item.color) option.style.setProperty('--tint', item.color)
    if (item.count) option.append(element('span', { className: 'menu-count' }, item.count))
    option.onclick = () => {
      if (input) input.value = ''
      close()
      onPick(item.value)
    }
    return option
  })
  list.append(...options)
  const filter = filterPlaceholder && element('input', {
    type: 'search', autocomplete: 'off', placeholder: filterPlaceholder, ariaLabel: filterPlaceholder
  })
  const noMatches = filter && element('p', { className: 'menu-empty', role: 'status', hidden: true }, 'No places match.')
  const input = filter || (onType && element('input', { type: 'text', autocomplete: 'off', enterKeyHint: 'done', maxLength: 40, placeholder: 'Or type your own', ariaLabel: 'Type your own topic' }))
  const panel = element('div', { className: `menu${items.length > 12 ? ' is-wide' : ''}`, hidden: true }, ...(input ? [input] : []), list, ...(noMatches ? [noMatches] : []))
  document.body.append(panel)
  button.setAttribute('aria-haspopup', 'listbox')
  button.setAttribute('aria-expanded', 'false')

  function place() {
    const box = button.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const left = centered ? box.left + (box.width - panel.offsetWidth) / 2 : box.left
    panel.style.left = `${Math.max(16, Math.min(width - panel.offsetWidth - 16, left))}px`
    panel.style.top = `${box.bottom + scrollY + 10}px`
    list.style.maxHeight = `${Math.max(200, Math.min(440, innerHeight - box.bottom - (input ? 90 : 30)))}px`
  }

  function filterOptions() {
    const terms = normalize(filter.value).split(' ').filter(Boolean)
    let visible = 0
    options.forEach((option, index) => {
      option.hidden = !terms.every(term => normalize(items[index].text).includes(term))
      if (!option.hidden) visible++
    })
    noMatches.hidden = visible !== 0
    list.scrollTop = 0
  }

  function open({ focusSearch = true } = {}) {
    panel.hidden = false
    button.setAttribute('aria-expanded', 'true')
    options.forEach((option, index) => option.setAttribute('aria-selected', String(items[index].value === value)))
    if (filter) {
      filter.value = ''
      filterOptions()
      place()
      if (focusSearch) filter.focus({ preventScroll: true })
      return
    }
    place()
    const start = options.find((_, index) => items[index].value === value) || options[0]
    start.focus({ preventScroll: true })
    start.scrollIntoView({ block: 'nearest' })
  }

  function close(refocus = true) {
    if (panel.hidden) return
    panel.hidden = true
    button.setAttribute('aria-expanded', 'false')
    if (refocus) button.focus({ preventScroll: true })
  }

  button.addEventListener('click', event => panel.hidden ? open({ focusSearch: event.pointerType !== 'touch' }) : close())
  document.addEventListener('pointerdown', event => {
    if (!panel.contains(event.target) && !button.contains(event.target)) close(false)
  })
  let width = innerWidth
  addEventListener('resize', () => {
    if (innerWidth === width) return
    width = innerWidth
    close(false)
  })
  panel.addEventListener('keydown', event => {
    const shown = filter ? options.filter(option => !option.hidden) : options
    const at = shown.indexOf(document.activeElement)
    const go = { ArrowDown: at + 1, ArrowUp: at < 0 ? shown.length - 1 : at - 1, ...(at < 0 ? {} : { Home: 0, End: shown.length - 1 }) }[event.key]
    if (filter && event.key === 'Enter' && event.target === filter && shown.length) {
      event.preventDefault()
      shown[0].click()
    } else if (event.key === 'Escape' || event.key === 'Tab' && (!input || event.shiftKey === (event.target === input)) || event.key === 'Enter' && event.target === input) {
      event.preventDefault()
      close()
    } else if (go !== undefined) {
      event.preventDefault()
      if (shown.length) shown[(go + shown.length) % shown.length].focus()
    } else if (at >= 0 && /^[a-z]$/i.test(event.key) && !event.metaKey && !event.ctrlKey) {
      const starts = shown.filter(option => items[options.indexOf(option)].text.replace(/^AI (and |in )?/, '').toLowerCase().startsWith(event.key.toLowerCase()))
      starts[(starts.indexOf(document.activeElement) + 1) % starts.length]?.focus()
    }
  })
  if (filter) filter.addEventListener('input', filterOptions)
  else if (input) input.addEventListener('input', () => onType(input.value))

  return { open, set: next => { value = next }, isOpen: () => !panel.hidden }
}
