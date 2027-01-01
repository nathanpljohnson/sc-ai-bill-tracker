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
  chambers: { H: 'House', S: 'Senate' },
  chamberNames: { H: 'House of Representatives', S: 'Senate' },
  chamberLabel: 'Chamber',
  views: { wall: 'Bills', chamber: 'Chamber', districts: 'District map' },
  find: 'Find a legislator', whole: { H: 'the whole state', S: 'the whole state' },
  title: member => `${member.c === 'H' ? 'Rep.' : 'Sen.'} ${member.n}`,
  address: member => `m=${member.c === 'H' ? 'house' : 'senate'}-${member.d}`,
  involved: (member, bill) => bill.sponsorText.includes(member.n),
  most: code => `Most bills in the ${state.chambers[code]}`,
  none: 'Has not introduced a bill on this list.',
  captions: {
    searching: 'Try a bill number, a sponsor or a broader word.',
    people: (count, total, code) => `${count} of ${total} ${code === 'H' ? 'representatives' : 'senators'} introduced tracked AI bills.`,
    rings: 'Topic-colored rings mark sponsors of the selected bills.',
    districts: 'Select where you live to see your representative and senator.'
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
  example: 'Greenville',
  placeNote: count => `The picker covers ${count} places. Lawmakers shown represent the Census reference point for each place. Use your street address to confirm your districts.`,
  examples: ['Greenville', 'Rock Hill', 'Summerville', 'Columbia', 'Aiken', 'Florence', 'Spartanburg', 'Myrtle Beach', 'Charleston', 'Beaufort']
}

const councils = {
  county: {
    name: 'Greenville County', council: 'County Council', whole: 'the whole county', services: ['AI in county services', 'AI that helps the county do its everyday work.'],
    seatNote: 'Members are shown in district order, not at their official seats. Four members are new as of January 4, 2027.',
    mapNote: 'These are the current County Council district lines.',
    near: 'City Council members for this area',
    places: 'data/greenville-places.json', example: 'Greenville',
    examples: ['Greenville', 'Greer', 'Mauldin', 'Simpsonville', 'Taylors', 'Travelers Rest', 'Five Forks', 'Fountain Inn', 'Berea', 'Wade Hampton'],
    placeNote: count => `The picker covers ${count} places. The council member shown represents the Census reference point for each place. Use your street address to confirm your district.`
  },
  city: {
    name: 'Greenville City', council: 'City Council', whole: 'the whole city', services: ['AI in city services', 'AI that helps the city do its everyday work.'],
    seatNote: 'Members are shown in district order, not at their official seats.',
    mapNote: 'These are the current City Council district lines. The mayor and two at-large members represent the whole city.',
    near: 'County councilors for this area',
    places: 'data/city-places.json', example: 'District 1',
    examples: ['District 1', 'District 2', 'District 3', 'District 4'],
    placeNote: () => 'The mayor and two at-large members represent everyone in the city. Use your street address to find your district.'
  }
}

const local = (place, { name, council, whole, services, seatNote, mapNote, near, places, example, examples, placeNote }) => ({
  name: `${name} AI Tracker`,
  question: `What is ${name} doing about`,
  home: `${place}.html`, members: `${place}-council.html`, memberData: 'data/greenville.json?v=2', votes: 'data/greenville-votes.json?v=2',
  people: 'data/greenville-people.json?v=2', places, example, examples, placeNote,
  one: 'item', many: 'items',
  issues: {
    'Data centers': ['AI and data centers', '#0066cc', 'The giant computing sites that power AI.'],
    'License plate readers': ['AI and license plate readers', '#4240b8', 'Cameras and AI systems that read plates and log where cars go.'],
    'Public safety': ['AI and public safety', '#d30f45', 'AI and camera tools for police, deputies and ambulances.'],
    'Local services': [services[0], '#00758a', services[1]]
  },
  chambers: { [place]: council.split(' ')[0] },
  chamberNames: { [place]: council },
  chamberLabel: 'Council',
  views: { wall: 'Items', chamber: 'Council', districts: 'District map' },
  find: 'Find a council member', whole: { [place]: whole },
  title: member => `${member.t} ${member.n}`,
  address: member => `m=${member.id}`,
  involved: (member, bill) => bill.row.dataset.members.split(' ').includes(member.id),
  none: 'No recorded votes on these items yet.',
  captions: {
    searching: 'Try a place, a council member or a broader word.',
    votes: 'Select a face to see how that member voted.',
    districts: 'Select where you live to see who represents you.'
  },
  seatNote, mapNote,
  couldRead: () => 'Read this item',
  open: bill => !['Approved', 'In use'].includes(bill.row.dataset.stage),
  follow: () => `follow.html?feed=${place}`,
  profile: {
    ask: `How did ${council} vote on`, back: 'All votes and members', who: `Who’s on ${council}`,
    official: member => member.url,
    some: count => `${count} AI-related ${count === 1 ? 'item' : 'items'} introduced or raised`,
    lines: 'using the current council lines', area: { [place]: near }
  },
  committees: { ask: 'Which committees are handling', hint: 'Try a different name.' }
})

export const { place } = document.body.dataset
export const site = place ? local(place, councils[place]) : state
