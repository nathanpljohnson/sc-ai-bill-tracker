const form = document.querySelector('.filters')
const rows = [...document.querySelectorAll('.bill')]
const count = document.getElementById('count')
const clear = document.getElementById('clear')

function apply() {
  const f = Object.fromEntries(new FormData(form))
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean)
  let shown = 0
  for (const r of rows) {
    const ok = ['topic', 'chamber', 'stage'].every(k => !f[k] || r.dataset[k] === f[k]) &&
      words.every(w => r.dataset.q.includes(w))
    r.hidden = !ok
    shown += ok
  }
  const active = Object.entries(f).filter(([, v]) => v)
  count.textContent = shown ? `${shown} ${shown === 1 ? 'bill' : 'bills'}` : 'No bills match. Try fewer filters.'
  clear.hidden = !active.length
  history.replaceState(null, '', active.length ? '?' + new URLSearchParams(active) : location.pathname)
}

for (const [k, v] of new URLSearchParams(location.search)) if (form.elements[k]) form.elements[k].value = v
form.addEventListener('input', apply)
form.addEventListener('submit', e => e.preventDefault())
clear.addEventListener('click', () => { form.reset(); apply(); form.elements.q.focus() })
apply()
