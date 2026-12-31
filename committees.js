import { billCount, billLink, element, loadHomeBills, searchBills, toBills } from './bills.js?v=question-3'
import { createHero } from './hero.js?v=question-3'

const byId = id => document.getElementById(id)

try {
  const bills = await loadHomeBills()
  const committees = [...Map.groupBy(bills, bill => bill.row.dataset.committee || 'No committee listed')].sort((a, b) => b[1].length - a[1].length)
  const slug = name => name.toLowerCase().replace(/[^a-z]+/g, '-')
  byId('committees').append(...committees.map(([name, list]) => element('section', { id: slug(name), tabIndex: -1 },
    element('h2', {}, name, element('span', {}, billCount(list.length))),
    element('ul', { role: 'list' }, ...list.map(bill => element('li', {}, billLink(bill)))))))
  byId('all').hidden = false
  createHero({
    bills, title: 'Which committees are handling', views: ['connections'], search: text => searchBills(bills, text), askAll: q => toBills({ q }),
    select(key, value) {
      if (key !== 'committee') return toBills({ [key]: value })
      byId(slug(value)).focus({ preventScroll: true })
      byId(slug(value)).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  })
} catch (error) {
  byId('problem').hidden = false
  throw error
}
