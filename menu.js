import { element } from './bills.js?v=question-3'

export function createMenu({ button, label, items, onPick, onType, centered = false }) {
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
  const input = onType && element('input', { type: 'text', autocomplete: 'off', enterKeyHint: 'done', maxLength: 40, placeholder: 'Or type your own', ariaLabel: 'Type your own topic' })
  const panel = element('div', { className: `menu${items.length > 12 ? ' is-wide' : ''}`, hidden: true }, ...(input ? [input] : []), list)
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

  function open() {
    panel.hidden = false
    button.setAttribute('aria-expanded', 'true')
    options.forEach((option, index) => option.setAttribute('aria-selected', String(items[index].value === value)))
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

  button.addEventListener('click', () => panel.hidden ? open() : close())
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
    const at = options.indexOf(document.activeElement)
    const go = { ArrowDown: at + 1, ArrowUp: at < 0 ? options.length - 1 : at - 1, ...(at < 0 ? {} : { Home: 0, End: options.length - 1 }) }[event.key]
    if (event.key === 'Escape' || event.key === 'Tab' && (!input || event.shiftKey === (event.target === input)) || event.key === 'Enter' && event.target === input) {
      event.preventDefault()
      close()
    } else if (go !== undefined) {
      event.preventDefault()
      options[(go + options.length) % options.length].focus()
    } else if (at >= 0 && /^[a-z]$/i.test(event.key) && !event.metaKey && !event.ctrlKey) {
      const starts = options.filter((_, index) => items[index].text.replace(/^AI (and |in )?/, '').toLowerCase().startsWith(event.key.toLowerCase()))
      starts[(starts.indexOf(document.activeElement) + 1) % starts.length]?.focus()
    }
  })
  if (input) input.addEventListener('input', () => onType(input.value))

  return { open, set: next => { value = next }, isOpen: () => !panel.hidden }
}
