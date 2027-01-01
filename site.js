const state = {
  name: 'South Carolina AI Bill Tracker',
  question: 'What is South Carolina doing about',
  home: './', members: 'legislators.html', memberData: 'data/legislature.json?v=2', votes: 'data/votes.json',
  people: 'data/people.json?v=2', places: 'data/places.json',
  one: 'bill', many: 'bills',
  issues: {
    'Data centers': ['AI and data centers', '#0066cc', 'The giant computing sites that power AI.'],
    'Deepfakes & likeness': ['AI deepfakes', '#d30f45', 'Fake images, video and voices made with AI.'],
    'Chatbots & minors': ['AI chatbots and kids', '#8944ab', 'AI companions and chatbots that talk with minors.'],
    'Healthcare & insurance': ['AI in health care', '#0a7a74', 'AI that helps decide treatment and insurance claims.'],
    'License plate readers': ['AI and license plate readers', '#4240b8', 'Cameras and AI systems that read plates and log where cars go.'],
    'Education': ['AI in schools', '#c93400', 'AI tools in classrooms and on school devices.'],
    'Government use & rights': ['AI and government', '#00758a', 'Limits on how government uses AI, and on AI’s legal status.'],
    'Consumer protection': ['AI in hiring and lending', '#b0207a', 'AI that helps decide who gets jobs, loans and housing.'],
    'Autonomous vehicles': ['AI and driverless cars', '#1d7a35', 'Cars driven by AI instead of a person.'],
    'Computing rights': ['the right to use AI', '#7a5f3e', 'Limits on when government can restrict computing, including AI.'],
    'Other bills that mention AI': [null, '#5f5f66']
  },
  stages: ['In committee', 'Cleared committee', 'Passed one chamber', 'Passed both chambers', 'Became law'],
  chambers: { H: 'House', S: 'Senate' },
  chamberNames: { H: 'House of Representatives', S: 'Senate' },
  chamberLabel: 'Chamber', chamberGroup: 'House or Senate',
  views: { wall: 'Bills', connections: 'Connections', groups: 'Groups', chamber: 'Chamber', districts: 'District map', progress: 'Progress' },
  groups: ['topic', 'committee', 'chamber', 'sponsor'],
  find: 'Find a legislator', whole: { H: 'the whole state', S: 'the whole state' },
  title: member => `${member.c === 'H' ? 'Rep.' : 'Sen.'} ${member.n}`,
  address: member => `m=${member.c === 'H' ? 'house' : 'senate'}-${member.d}`,
  involved: (member, bill) => bill.sponsorText.includes(member.n),
  most: code => `Most bills in the ${state.chambers[code]}`,
  none: 'Has not introduced a bill on this list.',
  captions: {
    searching: 'Try a bill number, a sponsor or a broader word.',
    chamber: 'Where each bill started. Matching House and Senate versions count separately.',
    people: (count, total, code) => `${count} of ${total} ${code === 'H' ? 'representatives' : 'senators'} introduced tracked AI bills.`,
    rings: 'Topic-colored rings mark sponsors of the selected bills.',
    districts: 'Select where you live to see your representative and senator.',
    progress: bills => {
      const waiting = bills.filter(bill => bill.row.dataset.stage === state.stages[0]).length
      return waiting === bills.length ? `All ${bills.length} bills are still at the first step.` : `${waiting} of ${bills.length} bills are still at the first step.`
    }
  },
  seatNote: 'Desks follow the official 2026 chart. New members appear at their predecessor’s desk until the 2027 chart is posted.',
  mapNote: 'These are the district lines used in the 2026 elections.',
  couldRead: bill => `Read ${bill.number}`,
  open: () => true,
  follow: topic => topic ? `follow.html?feed=${topic}` : 'follow.html',
  profile: {
    ask: 'Who’s writing bills about', back: 'All legislators',
    official: member => `https://www.scstatehouse.gov/member.php?code=${member.id}`,
    some: count => `${count} AI-related ${count === 1 ? 'bill' : 'bills'} introduced`, none: 'No AI-related bills introduced',
    nothing: (title, total) => `${title} hasn’t introduced any of the ${total} bills on this site.`,
    lines: 'using the lines from the 2026 election', area: { H: 'Senators for this area', S: 'Representatives for this area' }
  },
  committees: { ask: 'Which committees are handling', hint: 'Try a different name or chamber.' },
  examples: ['Greenville', 'Rock Hill', 'Summerville', 'Columbia', 'Aiken', 'Florence', 'Spartanburg', 'Myrtle Beach', 'Charleston', 'Beaufort']
}

const greenville = {
  name: 'Greenville AI Tracker',
  question: 'What is Greenville doing about',
  home: 'greenville.html', members: 'greenville-council.html', memberData: 'data/greenville.json', votes: 'data/greenville-votes.json',
  people: 'data/greenville-people.json', places: 'data/greenville-places.json',
  one: 'item', many: 'items',
  issues: {
    'Data centers': ['AI and data centers', '#0066cc', 'The giant computing sites that power AI.'],
    'License plate readers': ['AI and license plate readers', '#4240b8', 'Cameras and AI systems that read plates and log where cars go.'],
    'Public safety': ['AI and public safety', '#d30f45', 'AI and camera tools for police, deputies and ambulances.'],
    'Local services': ['AI in city and county services', '#00758a', 'AI that helps the city and county do their everyday work.']
  },
  stages: ['Being discussed', 'In committee', 'One vote left', 'Approved', 'In use'],
  chambers: { county: 'County', city: 'City' },
  chamberNames: { county: 'County Council', city: 'City Council' },
  chamberLabel: 'Council', chamberGroup: 'City or county',
  views: { wall: 'Items', connections: 'Connections', groups: 'Groups', chamber: 'Council', districts: 'District map', progress: 'Progress' },
  groups: ['topic', 'committee', 'chamber'],
  find: 'Find a council member', whole: { county: 'the whole county', city: 'the whole city' },
  title: member => `${member.t} ${member.n}`,
  address: member => `m=${member.id}`,
  involved: (member, bill) => bill.row.dataset.members.split(' ').includes(member.id),
  most: code => `Most items on ${greenville.chamberNames[code]}`,
  none: 'Has not raised or voted on an item on this list.',
  captions: {
    searching: 'Try a place, a council member or a broader word.',
    chamber: 'Which government each item belongs to.',
    people: (count, total, code) => `${count} of ${total} ${code === 'county' ? 'county' : 'city'} council members raised or voted on a tracked item.`,
    rings: 'Topic-colored rings mark members who raised or voted on the selected items.',
    districts: 'Select where you live to see who represents you.',
    progress: bills => `${bills.filter(bill => ['Approved', 'In use'].includes(bill.row.dataset.stage)).length} of ${bills.length} items are approved or already in use.`
  },
  seatNote: 'Members are shown in district order, not at their official seats. Four county members start their terms on January 4, 2027.',
  mapNote: 'These are the current council district lines. The mayor and two at-large members represent the whole city.',
  couldRead: () => 'Read this item',
  open: bill => !['Approved', 'In use'].includes(bill.row.dataset.stage),
  follow: () => 'follow.html?feed=greenville',
  profile: {
    ask: 'Who’s voting on', back: 'All council members',
    official: member => member.url,
    some: count => `${count} AI-related ${count === 1 ? 'item' : 'items'} raised or voted on`, none: 'No AI-related items raised or voted on',
    nothing: (title, total) => `${title} hasn’t raised or cast a recorded vote on any of the ${total} items on this site.`,
    lines: 'using the current council lines', area: { county: 'City Council members for this area', city: 'County councilors for this area' }
  },
  committees: { ask: 'Which committees are handling', hint: 'Try a different name.' },
  examples: ['Greenville', 'Greer', 'Mauldin', 'Simpsonville', 'Taylors', 'Travelers Rest', 'Five Forks', 'Fountain Inn', 'Berea', 'Wade Hampton']
}

export const isGreenville = document.body.dataset.place === 'greenville'
export const site = isGreenville ? greenville : state
