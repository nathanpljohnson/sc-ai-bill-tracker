// The Census Bureau matches addresses to the districts used since the 2026 election.
// It has no fetch access for other sites, so its script reply runs in an empty sandboxed frame.
const service = 'https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress'
const attribute = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

function ask(address) {
  const query = new URLSearchParams({ address, benchmark: 'Public_AR_Current', vintage: 'Current_Current', layers: 'all', format: 'jsonp', callback: 'done' })
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  frame.srcdoc = `<meta name="referrer" content="no-referrer"><script>const done = reply => parent.postMessage(reply, '*')</script><script src="${attribute(`${service}?${query}`)}" onerror="done(null)"></script>`
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(null), 15000)
    function finish(reply) {
      clearTimeout(timer)
      removeEventListener('message', listen)
      frame.remove()
      if (reply?.result) resolve(reply.result)
      else reject(new Error('The address service did not answer.'))
    }
    function listen(event) {
      if (event.source === frame.contentWindow) finish(event.data)
    }
    addEventListener('message', listen)
    document.body.append(frame)
  })
}

const layer = (places, name) => Object.entries(places).find(([key]) => name.test(key))?.[1]?.[0]

export async function findDistricts(address) {
  const { addressMatches } = await ask(/\b(sc|south carolina)\b/i.test(address) ? address : `${address}, SC`)
  const found = new Map()
  for (const { matchedAddress, geographies, coordinates } of addressMatches) {
    if (layer(geographies, /^States$/)?.BASENAME !== 'South Carolina') continue
    const house = Number(layer(geographies, /State Legislative Districts - Lower$/)?.BASENAME)
    const senate = Number(layer(geographies, /State Legislative Districts - Upper$/)?.BASENAME)
    if (!house || !senate) continue
    found.set(matchedAddress, { address: matchedAddress, house, senate, county: layer(geographies, /^Counties$/)?.BASENAME, town: layer(geographies, /^Incorporated Places$/)?.BASENAME, at: [coordinates.x, coordinates.y] })
  }
  return [...found.values()]
}
