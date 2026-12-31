"""Watch Greenville City Council and Greenville County Council records for AI-related items.

A person writes the items in tools/local.json after reading the record. This only finds new mentions
and lists them as not reviewed, so nothing is described as a proposal or a vote until someone checks.
To clear a new mention, add its link to an item, or to "dismissed" with the reason.
"""
import html
import json
import re
import subprocess
from datetime import date, datetime, timedelta
from urllib.parse import parse_qs, quote, unquote, urlencode, urljoin, urlparse

from filings import AI
from hearings import clean, get

PLACES = {'city': 'Greenville City Council', 'county': 'Greenville County Council'}
KINDS = ('Proposal', 'Discussion', 'Vote', 'Adopted')
TOPICS = ('Data centers', 'License plate readers', 'AI in local government')
CITY = 'https://greenvillesc.api.civicclerk.com/v1/'
PORTAL = 'https://greenvillesc.portal.civicclerk.com/'
COUNTY = 'https://www.greenvillecounty.org/'
FOLDERS = COUNTY + 'apps/DirectoryListings/CountyCouncilAgendas/Default.aspx?'
BODIES = ('County Council', 'Committee of the Whole', 'Planning and Development', 'Public Safety Committee')
PLATES = re.compile(r'(?i:licen[sc]e plate (?:reader|recognition)|\bflock (?:camera|safety))|\bA?LPRs?\b')
WINDOW = timedelta(days=75)


def mentions(text):
    return sorted({re.sub(r'\s+', ' ', found[0]).lower() for pattern in (AI, PLATES) for found in pattern.finditer(text)
                   if found[0].lower() != 'generative'})


def pdf_text(data):
    return subprocess.run(['pdftotext', '-layout', '-', '-'], input=data, check=True, capture_output=True).stdout.decode('utf-8', 'replace')


def city_events(since, until):
    query = {'$filter': f"categoryName eq 'City Council' and startDateTime ge {since}T00:00:00Z and startDateTime le {until}T00:00:00Z",
             '$orderby': 'startDateTime desc'}
    url = CITY + 'Events?' + urlencode(query, quote_via=quote)
    while url:
        page = json.loads(get(url.replace(' ', '%20')))
        yield from page['value']
        url = page.get('@odata.nextLink')


def city_records(today):
    for event in city_events(today - WINDOW, today + timedelta(days=21)):
        for item in event['publishedFiles']:
            if item['type'] in ('Agenda', 'Approved Minutes'):
                link = f'{CITY}Meetings/GetMeetingFileStream(fileId={item["fileId"]},plainText=false)'
                yield f'city-{item["fileId"]}', event['startDateTime'][:10], event['eventName'].strip(), 'minutes' if 'Minutes' in item['type'] else 'agenda', link


def folders(path):
    page = get(FOLDERS + urlencode({'RecLoc': path, 'Type': 'd'})).decode('utf-8', 'replace')
    for link in re.findall(r'href="(\./Default[^"]+Type=d)"', page):
        found = parse_qs(urlparse(html.unescape(link)).query).get('RecLoc', [''])[0]
        if found.startswith(path + '\\'):
            yield found


def county_records(today):
    """Agendas are web pages, and a body's minutes are attached to its next agenda.

    The county has named January 2027 folders 2026.01.04, so the year comes from the folder above.
    """
    for year in sorted({(today - WINDOW).year, (today + timedelta(days=21)).year}):
        for body in BODIES:
            for path in folders(f'\\Meetings of {year}\\{body}'):
                found = re.search(r'\\\d{4}\.(\d\d)\.(\d\d)([^\\]*)$', path)
                if not found or date(year, int(found[1]), int(found[2])) < today - WINDOW:
                    continue
                day = f'{year}-{found[1]}-{found[2]}'
                link = COUNTY + 'Council/_Agenda' + quote(path.replace('\\', '/')) + '/agenda.htm'
                try:
                    page = get(link).decode('cp1252', 'replace')
                except subprocess.CalledProcessError:
                    continue
                name = body if body.endswith(('Council', 'Whole')) else f'{body.removesuffix(" Committee")} Committee'
                yield f'county-{path.strip(chr(92)).lower()}', day, name + found[3].rstrip(), 'agenda', link, page
                for href in re.findall(r'href=\s*"([^"#]+\.pdf)"', page, re.I):
                    file = urljoin(link, html.unescape(re.sub(r'\s+', ' ', href)).replace('\\', '/')).replace(' ', '%20')
                    if re.search(r'minutes', unquote(file.rsplit('/', 1)[1]), re.I):
                        yield f'county-{unquote(file).split("_Agenda/")[-1].lower()}', day, name, 'minutes', file


def county_gap(today):
    """The county is changing websites, so its old folders could stop without an error. Council meets by mid-January."""
    if today < date(today.year, 1, 15) or any(folders(f'\\Meetings of {today.year}\\County Council')):
        return None
    print(f'::warning::Greenville County has no {today.year} council folder on the site this reads')
    return today.year


def refresh(record, today):
    """Read records that are new since the last run. An agenda is read again until its meeting is over."""
    seen, new = dict(record['seen']), {item['id']: item for item in record['new']}
    reviewed = {link for item in record['items'] for _, link in item['links']} | set(record['dismissed'])
    current, rows = {}, [*city_records(today), *county_records(today)]
    for key, day, meeting, sort, link, *page in rows:
        settled = sort == 'minutes' or day < str(today)
        if key in current or (key in seen and seen[key] == 'read'):
            current.setdefault(key, 'read')
            continue
        try:
            text = clean(page[0]) if page else pdf_text(get(link))
        except subprocess.CalledProcessError:
            print(f'::warning::Could not read {meeting}, {day}: {link}')
            continue
        current[key] = 'read' if settled else 'open'
        found = mentions(text)
        if found and link not in reviewed:
            new[key] = {'id': key, 'place': key.split('-')[0], 'day': day, 'meeting': meeting, 'sort': sort, 'words': found, 'link': link}
        elif key in new and not found:
            del new[key]
    kept = [item for item in new.values() if item['link'] not in reviewed]
    record = {key: value for key, value in record.items() if key != 'county_gap'}
    if gap := county_gap(today):
        record['county_gap'] = gap
    return {**record, 'new': sorted(kept, key=lambda item: (item['day'], item['id']), reverse=True),
            'meetings': sorted(upcoming(rows, today), key=lambda item: (item['day'], item['link'])), 'seen': dict(sorted(current.items()))}


def upcoming(rows, today):
    """Council meetings still to come. The city lists a meeting before its agenda is posted; the county posts both together."""
    for event in city_events(today, today + timedelta(days=30)):
        name = event['eventName'].strip()
        if not re.search(r'cancel|postpone', name, re.I):
            when = datetime.fromisoformat(event['startDateTime'].removesuffix('Z'))
            yield {'place': 'city', 'name': f'Greenville {name}', 'day': str(when.date()), 'time': clock(f'{when:%I:%M %p}'),
                   'where': (event.get('eventLocation') or {}).get('address1') or '', 'link': f'{PORTAL}event/{event["id"]}/files'}
    for key, day, name, sort, link, *page in rows:
        if not key.startswith('county') or sort != 'agenda' or day < str(today) or re.search(r'cancel|postpone', name, re.I):
            continue
        text = clean(page[0])
        when = date.fromisoformat(day)
        time = re.search(rf'{when:%B} {when.day}, {when.year}\s+(\d+:\d\d\s*[ap]\.?m)', text, re.I)
        yield {'place': 'county', 'name': f'Greenville {name}' if name.startswith('County') else f'Greenville County {name}', 'day': day,
               'time': clock(time[1]) if time else '', 'where': '301 University Ridge' if '301 University Ridge' in text else '',
               'link': link, 'comments': 'public comment' in text.lower()}


def clock(text):
    hour, minute, half = re.match(r'(\d+):(\d\d)\s*([ap])', text, re.I).groups()
    return f'{int(hour)}{"" if minute == "00" else f":{minute}"} {half.lower()}.m.'


def long(day):
    day = datetime.strptime(day, '%Y-%m-%d')
    return f'{day:%b} {day.day}, {day.year}'


def section(record):
    rows = []
    for item in record['new']:
        words = ', '.join(html.escape(word if word not in ('ai', 'a.i.') else 'AI') for word in item['words'][:3])
        rows.append(('Not reviewed yet', item['day'], 'New mention', item['place'], f'{item["meeting"]} {item["sort"]}',
                     f'It mentions {words}. We haven’t reviewed it yet.', [['Official record', item['link']]]))
    for item in record['items']:
        if item['kind'] not in KINDS or item['place'] not in PLACES or item['topic'] not in TOPICS:
            raise ValueError(f'{item["id"]}: unknown kind, place or topic')
        rows.append((item['topic'], item['day'], item['kind'], item['place'], item['title'], item['text'], item['links']))
    groups = ''
    for topic in ('Not reviewed yet', *TOPICS):
        shown = [f'<li data-place="{place}"><div class="week-meta"><strong>{kind}</strong><time datetime="{day}">{long(day)}</time></div>'
                 f'<div class="week-story"><small class="local-place">{PLACES[place]}</small><h3>{html.escape(title)}</h3><p>{html.escape(text)}</p>'
                 f'<div class="week-actions">{"".join(f"""<a href="{html.escape(link, quote=True)}">{html.escape(name)}</a>""" for name, link in links)}</div></div></li>'
                 for found, day, kind, place, title, text, links in sorted(rows, key=lambda row: row[1], reverse=True) if found == topic]
        if shown:
            groups += f'<section class="local-topic"><h2>{topic}</h2><ul class="week-items">{"".join(shown)}</ul></section>'
    return groups


def summary(record):
    kinds = [item['kind'] for item in record['items']]
    totals = [(len(kinds), 'items tracked'), (kinds.count('Proposal'), 'proposed'), (kinds.count('Adopted'), 'adopted')]
    lead = '' if 'Adopted' in kinds else 'Neither council has adopted a measure we’ve found so far.'
    if record.get('county_gap'):
        lead += f' We can’t find the county’s {record["county_gap"]} agendas, so recent county items may be missing.'
    return (f'<div class="session-totals">{"".join(f"<p><strong>{count}</strong> {label}</p>" for count, label in totals)}</div>'
            + (f'<p class="quiet">{lead.strip()}</p>' if lead else ''))


def calendar(record, today):
    rows = ''
    for item in record.get('meetings', []):
        day = date.fromisoformat(item['day'])
        if day < today:
            continue
        note = '' if item.get('comments', True) else ' The agenda has no public comment period.'
        where = f'{item["where"]}.' if item['where'] else ''
        rows += (f'<li data-place="{item["place"]}"><time datetime="{day}">{day:%a}, {day:%b} {day.day}{", " + item["time"] if item["time"] else ""}</time>'
                 f'<a href="{html.escape(item["link"], quote=True)}">{html.escape(item["name"])}</a><small>{html.escape((where + note).strip())}</small></li>')
    return f'<ul class="local-meetings">{rows}</ul>' if rows else '<p class="quiet">No council meetings are posted yet.</p>'
