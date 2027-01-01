import { billCount, billLink, element, loadHomeBills, normalize, searchBills, toBills } from './bills.js?v=question-10'
import { createHero } from './hero.js?v=question-10'
import { site } from './site.js?v=question-10'

const byId = id => document.getElementById(id)

try {
  const bills = await loadHomeBills()
  const committees = [...Map.groupBy(bills, bill => bill.row.dataset.committee || 'No committee listed')].sort((a, b) => b[1].length - a[1].length)
  const slug = name => name.toLowerCase().replace(/[^a-z]+/g, '-')
  const directory = new Map(committees.map(([name, list]) => [
    name,
    element('section', { id: slug(name), tabIndex: -1 },
      element('h2', {}, name, element('span', {}, billCount(list.length))),
      element('ul', {}, ...list.map(bill => element('li', {}, billLink(bill)))))
  ]))
  byId('committees').append(...directory.values())
  const query = byId('committee-query')

  function filterCommittees() {
    const terms = normalize(query.value).split(' ').filter(Boolean)
    let visible = 0
    for (const [name, section] of directory) {
      section.hidden = !terms.every(term => normalize(name).includes(term))
      if (!section.hidden) visible++
    }
    byId('committee-count').textContent = visible
      ? `${visible} ${visible === 1 ? 'committee' : 'committees'}`
      : `No committees match. ${site.committees.hint}`
  }

  query.addEventListener('input', filterCommittees)
  filterCommittees()
  byId('all').hidden = false
  createHero({
    bills, title: site.committees.ask, views: ['wall'], allTopics: true,
    rotationDelay: 2780,
    initialTopic: 'Data centers', search: text => searchBills(bills, text), askAll: q => toBills({ q }),
    select: (key, value) => toBills({ [key]: value })
  })
} catch (error) {
  byId('problem').hidden = false
  throw error
}
