const requested = new URLSearchParams(location.search).get('feed') || 'all'
const key = /^(all|greenville|county|city|topic-(?:[1-9]|1[01])|[HS]\d{1,4})$/.test(requested) ? requested : 'all'
const field = document.getElementById('feed-url')
const state = document.getElementById('copy-state')
field.value = new URL(`feeds/${key}.xml`, location.href).href
document.getElementById('copy-feed').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(field.value)
    state.textContent = 'Link copied.'
  } catch {
    field.focus()
    field.select()
    state.textContent = 'Press Ctrl+C or Command+C to copy.'
  }
})
