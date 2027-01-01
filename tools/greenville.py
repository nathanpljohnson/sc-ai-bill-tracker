"""Draw the Greenville County and Greenville City pages from tools/local.json, in the same layout as the statewide ones."""
import html
import json
import re
from collections import Counter
from datetime import date, datetime, timedelta
from types import SimpleNamespace

import votes
from hearings import Hearing
from publication import BASE, atom_feed, calendar_file
from summaries import region

COUNCILS = {'city': 'Greenville City Council', 'county': 'Greenville County Council'}
NAMES = {'city': 'Greenville City AI Tracker', 'county': 'Greenville County AI Tracker'}
TOPICS = {
    'Data centers': 'AI & data centers',
    'License plate readers': 'AI & license plate readers',
    'Public safety': 'AI, police & emergency services',
    'Local services': 'AI in local services',
}
STAGES = ['Being discussed', 'In committee', 'One vote left', 'Approved', 'In use']
STATE_TOPICS = {'Data centers': 'Data+centers', 'License plate readers': 'License+plate+readers', 'Public safety': 'Government+use+%26+rights', 'Local services': 'Government+use+%26+rights'}
SPEAK = {
    'county': '<p>When the agenda includes public comments, sign up in person between 5:15 and 5:45 p.m. that evening. Each person gets up to five minutes, and speakers share 30 minutes. Call <a href="tel:+18644677115">864-467-7115</a> with questions. '
              '<a href="https://www.greenvillecounty.org/AnswerBook/CountyCouncilFAQ.aspx">County rules</a></p>',
    'city': '<p>To speak at a formal meeting, call the city clerk at <a href="tel:+18644674431">864-467-4431</a> by noon that day. You get up to three minutes. '
            '<a href="https://www.greenvillesc.gov/city-council">City rules</a></p>',
}


def bar(place, up=''):
    """The bar on top of every page. Statewide pages have the same switch, written by hand."""
    at = lambda key: ' aria-current="true"' if key == place else ''
    return f'''<div class="site-bar">
  <div class="site-bar-inner">
    <a class="site-name" href="{up}index.html"><span>South Carolina</span> AI Tracker</a>
    <nav class="site-places" aria-label="Choose a place"><a href="{up}index.html">Statewide</a><a href="{up}county.html"{at('county')}><span>Greenville</span> County</a><a href="{up}city.html"{at('city')}><span>Greenville</span> City</a></nav>
    <nav class="site-nav" aria-label="Site"><a href="{up}{place}.html">Home</a><a href="{up}{place}.html#bills">Items</a><a href="{up}{place}-council.html">Council</a><a href="{up}{place}-committees.html">Committees</a><a href="{up}{place}.html#this-week">This week</a></nav>
    <a class="site-ask" href="{up}{place}-affects.html">How does this affect me?</a>
  </div>
</div>'''


def only(record, place):
    """The record with one council's items, meetings and mentions."""
    mine = {**record, **{key: [item for item in record[key] if item['place'] == place] for key in ('items', 'meetings', 'new')}}
    return mine if place == 'county' else {**mine, 'county_gap': None}


def attr(text):
    return html.escape(text, quote=True)


def full(day):
    day = date.fromisoformat(day)
    return f'{day:%B} {day.day}, {day.year}'


def short(day):
    day = date.fromisoformat(day)
    return f'{day:%b} {day.day}, {day.year}'


def links(pairs):
    return ''.join(f'<a href="{attr(link)}">{html.escape(name)}</a>' for name, link in pairs)


def check(record):
    ids = {item['id'] for item in record['items']}
    for item in record['items']:
        if item['place'] not in COUNCILS or item['topic'] not in TOPICS or item['stage'] not in STAGES:
            raise ValueError(f'{item["id"]}: unknown place, topic or stage')
        if not item['links'] or not item['history'] or not set(item['related']) <= ids:
            raise ValueError(f'{item["id"]}: needs a record, a history and real related items')
        if item.get('votes') and not item.get('ask'):
            raise ValueError(f'{item["id"]}: needs a short name to finish “How did the council vote on”')
        for vote in item.get('votes', []):
            counted = '–'.join(str(len(vote.get(side, []))) for side in ('yes', 'no'))
            if counted != vote['tally']:
                raise ValueError(f'{item["id"]}: names add up to {counted}, not {vote["tally"]}')


def vote_record(record, members):
    names = {member['id']: {'name': member['n'], 'href': member['id']} for member in members}
    names |= {key: {'name': name} for key, name in record['former'].items()}
    made = [{'bill': item['id'], 'ask': item['ask'], 'chamber': item['place'].title(), 'kind': vote['kind'], 'committee': item['committee'], 'label': vote['label'], 'headline': vote['headline'], 'tally': vote['tally'],
             'time': vote['day'], 'url': vote['url'], 'meaning': vote.get('meaning', ''), 'unnamed': 0,
             'positions': {side: vote[side] for side in ('yes', 'no', 'away') if vote.get(side)}}
            for item in record['items'] for vote in item.get('votes', [])]
    used = {key for vote in made for side in vote['positions'].values() for key in side}
    return {'votes': made, 'names': {key: names[key] for key in sorted(used)}}


def involved(item, members):
    """Current members who raised an item. Everyone votes, so votes are listed on each member's page instead."""
    return [member['id'] for member in members if member['id'] in item.get('with', []) or member['n'] in item['by']]


def row(item, members, former={}):
    day, action = item['history'][0][:2]
    place = item['place'].title()
    names = {member['id']: member['n'] for member in members} | former
    voters = {names[key] for vote in item.get('votes', []) for side in ('yes', 'no') for key in vote.get(side, [])}
    words = ' '.join([item['title'], item['preview'], item['by'], item.get('number', ''), item['what'], item.get('covers', ''), *item['miss'],
                      *(part for entry in item['history'] for part in entry[1:3]), item['committee'], place, TOPICS[item['topic']], *sorted(voters)]).lower()
    return f'''<li class="bill" data-status="" data-hearing="" data-amended="" data-review="" data-topic="{attr(item['topic'])}" data-committee="{attr(item['committee'])}" data-chamber="{place}" data-stage="{item['stage']}" data-members="{' '.join(involved(item, members))}" data-q="{attr(words)}">
      <div class="bill-intro">
        <h4><a href="local/{item['id']}.html"><span class="num">{item['stage']}</span> {html.escape(item['title'])}</a></h4>
        <p class="bill-preview">{html.escape(item['preview'])}</p><p class="bill-short">{html.escape(item['short'])}</p>
      </div>
      <dl class="bill-facts">
        <div><dt>Raised by</dt><dd>{html.escape(item['by'])}</dd></div>
        <div><dt>Committee</dt><dd>{html.escape(item['committee'])}</dd></div>
        <div><dt>Latest action</dt><dd>{html.escape(action)} <time datetime="{day}">{short(day)}</time></dd></div>
      </dl>
    </li>'''


def groups(record, members):
    made = ''
    for order, (topic, name) in enumerate(TOPICS.items(), 1):
        items = [item for item in record['items'] if item['topic'] == topic]
        if items:
            count = f'{len(items)} {"item" if len(items) == 1 else "items"}'
            made += (f'<section class="bill-group" aria-labelledby="topic-{order}">\n  <h3 id="topic-{order}">{html.escape(name)} <span class="group-count">{count}</span></h3>\n'
                     f'<ul class="bills bill-grid" role="list">\n' + '\n'.join(row(item, members, record['former']) for item in items) + '\n</ul></section>\n')
    return made


def topic_index(record):
    used = {item['topic'] for item in record['items']}
    return ''.join(f'<li><a href="#topic-{order}">{html.escape(name)}</a></li>' for order, (topic, name) in enumerate(TOPICS.items(), 1) if topic in used)


def progress(record):
    stages = Counter(item['stage'] for item in record['items'])
    totals = [(len(record['items']), 'items tracked'), (stages['Approved'], 'approved'), (stages['In use'], 'already in use')]
    rail = ''
    for stage in STAGES:
        marks = ''.join(f'<a tabindex="-1" class="{item["core"]}" href="local/{item["id"]}.html" title="{attr(item["title"])}"></a>' for item in record['items'] if item['stage'] == stage)
        rail += f'<li><span class="stage">{stage}</span><span class="n">{stages[stage]}</span><span class="marks" aria-hidden="true">{marks}</span></li>'
    return f'<div class="session-totals">{"".join(f"<p><strong>{count}</strong> {label}</p>" for count, label in totals)}</div>\n<ol class="rail">{rail}</ol>'


def coming(record, today):
    return [item for item in record['meetings'] if item['day'] >= str(today)]


def meeting_key(item):
    return f'greenville-{item["day"]}-{item["place"]}-{re.sub(r"[^0-9apm]", "", item["time"]) or "day"}'


def calendars(record, today):
    made = {}
    for item in coming(record, today):
        day = date.fromisoformat(item['day'])
        spot = Hearing(day, item['time'], item['where'], item['name'], item['link'])
        made[meeting_key(item)] = calendar_file(meeting_key(item), spot, day, item['name'], f'{BASE}{item["place"]}.html')
    return made


def week(record, today):
    rows = []

    def add(kind, day, headline, detail):
        rows.append(f'<li><div class="week-meta"><strong>{kind}</strong><time datetime="{day}">{full(day)}</time></div><div class="week-story">{headline}{detail}</div></li>')

    meetings = coming(record, today)
    for item in meetings:
        note = '' if item.get('comments', True) else ' The agenda has no public comment period.'
        place = ', '.join(filter(None, [item['where'], item['time']])).rstrip('.')
        add('Meeting', item['day'], f'<a href="{attr(item["link"])}">{html.escape(item["name"])}</a>',
            f'<small>{html.escape(f"{place}.{note}")}</small><div class="week-actions"><a href="{attr(item["link"])}">Agenda</a><a href="calendar/{meeting_key(item)}.ics" download>Add to calendar</a></div>')
    recent = [item for item in record['items'] if item['history'][0][0] > str(today - timedelta(days=7))]
    for item in recent:
        day, action = item['history'][0][:2]
        add('Item moved', day, f'<a href="local/{item["id"]}.html">{html.escape(item["title"])}</a>', f'<small>{html.escape(action)}</small>')
    for item in record['new']:
        words = ', '.join(word.replace('a.i.', 'AI').replace('ai', 'AI') if word in ('ai', 'a.i.') else word for word in item['words'][:3])
        add('New mention', item['day'], f'<a href="{attr(item["link"])}">{html.escape(item["meeting"])} {item["sort"]}</a>',
            f'<small>{html.escape(f"It mentions {words}. We haven’t reviewed it yet.")}</small>')
    counts = [(len(meetings), 'council meeting coming up', 'council meetings coming up'), (len(recent), 'item moved', 'items moved'), (len(record['new']), 'new mention', 'new mentions')]
    preview = ' · '.join(f'{n} {one if n == 1 else many}' for n, one, many in counts if n) or 'No meetings or new activity are posted'
    gap = f'<p class="quiet">We can’t find the county’s {record["county_gap"]} agendas, so recent items may be missing.</p>' if record.get('county_gap') else ''
    first = f'<ul class="week-items">{"".join(rows[:3])}</ul>' if rows else '<p>No council meetings are posted, and nothing moved this week.</p>'
    rest = f'<details class="week-more"><summary>See all</summary><ul class="week-items">{"".join(rows[3:])}</ul></details>' if len(rows) > 3 else ''
    return (f'<summary class="weekly-trigger"><span class="weekly-trigger-copy"><strong>View this week’s updates</strong><small>{preview}</small></span>'
            f'<span class="weekly-trigger-icon" aria-hidden="true">⌄</span></summary><h2>This week</h2><div>{first}{rest}{gap}</div>')


def overdue(item, today):
    """The first date in an item's next step that has passed, so a result is waiting to be written up."""
    days = [datetime.strptime(found, '%B %d, %Y').date() for found in re.findall(r'[A-Z][a-z]+ \d{1,2}, \d{4}', item['next'])]
    return min((day for day in days if day < today), default=None)


def item_page(item, record, made, today):
    named = {other['id']: other for other in record['items']}
    place, council = item['place'], COUNCILS[item['place']]
    url, primary = f'{BASE}local/{item["id"]}.html', item['links'][0]
    track = ''.join(f'<li class="{"done" if order <= item["at"] else ""}"{" aria-current=step" if order == item["at"] else ""}>{step}</li>' for order, step in enumerate(item['track']))
    day, action = item['history'][0][:2]
    exempt = ''.join(f'<dd>{html.escape(text)}</dd>' for text in item.get('exempt', []))
    covers = (f'<dl class="covers"><div><dt>Who it covers</dt><dd>{html.escape(item["covers"])}</dd></div>{f"<div><dt>Exemptions</dt>{exempt}</div>" if exempt else ""}</dl>'
              if item.get('covers') else '')
    history = ''.join(f'<li><time datetime="{when}">{full(when)}</time><div><h3>{html.escape(what)}</h3><p>{html.escape(more)}</p><div class="week-actions">{links(pairs)}</div></div></li>'
                      for when, what, more, pairs in item['history'])
    meetings = [meeting for meeting in coming(record, today) if meeting['place'] == place and 'Work Session' not in meeting['name']]
    nearest = ''
    if meetings:
        meeting = meetings[0]
        note = '' if meeting.get('comments', True) else ' The agenda has no public comment period.'
        nearest = (f'<p>Next meeting: <a href="{attr(meeting["link"])}">{html.escape(meeting["name"])}</a>, {full(meeting["day"])}{f", {meeting["time"]}" if meeting["time"] else ""}.{note} '
                   f'<a href="../calendar/{meeting_key(meeting)}.ics" download>Add to calendar</a></p>').replace('.m..', '.m.')
    number = f'<dt>Case number</dt><dd>{item["number"]}</dd>' if item.get('number') else ''
    related = ', '.join(f'<a href="{key}.html">{html.escape(named[key]["title"])}</a>' for key in item['related'])
    more = ' · '.join(f'<a href="{attr(link)}">{html.escape(name)}</a>' for name, link in item['links'][1:])
    title = html.escape(item['title'])
    button = f'<a class="btn" href="{attr(primary[1])}">Read the {html.escape(primary[0][0].lower() + primary[0][1:] if not re.match("[A-Z][a-z]+ [0-9]", primary[0]) else primary[0])}</a>'
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} | {NAMES[place]}</title>
<meta name="description" content="{attr(item['preview'])}">
<link rel="icon" href="../assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="../assets/icon-180.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{NAMES[place]}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{attr(item['preview'])}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{BASE}assets/share/{item['id']}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="../style.css?v=question-11">
</head>
<body data-place="{place}">
{bar(place, '../')}
<header class="top small"><div class="wrap">
<p class="big">{council}</p><h1>{title}</h1>
<ol class="track is-local">{track}</ol>
<p class="happened"><b>{html.escape(action)}</b> {full(day)}</p>
<p class="next"><b>Next:</b> {html.escape(item['next'])}{' That date has passed, and we haven’t added the result yet.' if overdue(item, today) else ''}</p>
</div></header>
<main class="wrap cols bill-page"><div>
<h2>What it does</h2><p class="what">{html.escape(item['what'])}</p>
{covers}
<section class="miss"><h2>Easy to miss</h2><ul>{"".join(f"<li>{html.escape(text)}</li>" for text in item['miss'])}</ul></section>

{votes.section(item['id'], SimpleNamespace(reports=[]), made, f'{place}-council.html', 'council members')}
<section class="history"><h2>What has happened</h2><ol>{history}</ol></section>
<section class="participation"><h2>What you can do</h2><p><a href="../{place}-affects.html">Find your council members</a> to tell them what you think.</p>{SPEAK[place]}{nearest}</section>
<p class="read-text read-mobile">{button}</p>
</div><aside>
<p class="go"><span class="read-desktop">{button}</span>{f"{more} · " if more else ""}<a href="../follow.html?feed={place}">Follow</a></p>
<dl><dt>Raised by</dt><dd>{html.escape(item['by'])}</dd><dt>Council</dt><dd>{council}</dd><dt>Committee</dt><dd>{html.escape(item['committee'])}</dd>{number}<dt>First found in the record</dt><dd>{full(item['history'][-1][0])}</dd><dt>Latest action</dt><dd>{html.escape(action)} ({full(day)})</dd><dt>Topic</dt><dd>{html.escape(TOPICS[item['topic']])}</dd><dt>Related items</dt><dd>{related}</dd><dt>At the State House</dt><dd><a href="../index.html?topic={STATE_TOPICS[item['topic']]}#bills">State bills on this topic</a></dd></dl></aside></main><footer><div class="wrap">
<p>Summaries are a plain-English reading of the public record, not legal advice. Check the linked record before relying on any point.</p>
<p>Items come from city and county agendas, minutes and attachments. This is an independent project, not a site of the city or the county.</p>
</div></footer>

</body>
</html>
'''


def feed(key, label, record):
    entries = []
    for item in record['items']:
        for when, what, more, _ in item['history']:
            slug = re.sub(r'[^a-z0-9]+', '-', what.lower()).strip('-')
            entries.append((when, f'greenville/{item["id"]}/{when}/{slug}', f'{item["place"].title()}: {item["title"]}. {what}', f'{BASE}local/{item["id"]}.html', more))
    return atom_feed(key, label, entries, '2025-01-01')


def publish(root, record, today):
    """Return both home pages and the votes file, then every item page, feed and calendar file."""
    check(record)
    members = json.loads((root / 'data/greenville.json').read_text())['members']
    made = vote_record(record, members)
    files = {root / 'data/greenville-votes.json': json.dumps(made, indent=1, ensure_ascii=False) + '\n'}
    # The combined feed stays for anyone who already follows it.
    found = {'greenville': feed('greenville', 'Greenville city and county', record)}
    for place, council in COUNCILS.items():
        mine, home = only(record, place), (root / f'{place}.html').read_text()
        for name, content in (('week', week(mine, today)), ('topics', topic_index(mine)), ('groups', groups(mine, members)), ('progress', progress(mine))):
            home = region(home, name, content)
        files[root / f'{place}.html'] = home
        found[place] = feed(place, council, mine)
    pages = {item['id']: item_page(item, record, made, today).encode() for item in record['items']}
    return files, pages, found, calendars(record, today)
