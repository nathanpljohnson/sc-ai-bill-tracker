"""Render the generated participation, calendar and feed content."""
import html
import re
from datetime import timedelta
from urllib.parse import urljoin
from xml.etree import ElementTree as ET

from hearings import SITE, clean, clock_time, get

BASE = 'https://nathanpljohnson.github.io/sc-ai-bill-tracker/'
ZONE = 'America/New_York'
ATOM = 'http://www.w3.org/2005/Atom'
ET.register_namespace('', ATOM)


def committee_key(name):
    name = name.lower().replace('&', ' and ')
    name = re.sub(r'^reg(?:ulations)?[., ]+admin(?:istrative)?[., ]+proc(?:edures?)?[., ]+', '', name)
    name = re.sub(r'artificial intelligence', 'ai', name)
    return re.sub(r'[^a-z0-9]', '', re.sub(r'\bcom(?:mittee)?\.?$', '', name.strip()))


def parse_chairs(page, chamber):
    chairs = {}
    for cells in re.findall(r'((?:<div style="float:left;[^>]*>.*?</div>\s*){4})', page, re.S | re.I):
        parts = re.findall(r'<div[^>]*>(.*?)</div>', cells, re.S)
        name, chair, phone, room = map(clean, parts)
        if not re.fullmatch(r'\(\d{3}\) \d{3}-\d{4}', phone):
            continue
        link = re.search(r'href="(#[^"]+)"', parts[0], re.I)
        official = f'{SITE}/committee?chamber={chamber}'
        chairs[committee_key(name)] = (chair, phone, room, official + (link[1] if link else ''))
    return chairs


def fetch_chairs():
    return {chamber: parse_chairs(get(f'{SITE}/committee?chamber={chamber}').decode('utf-8', 'replace'), chamber)
            for chamber in 'HS'}


def participation(bill, hearing, chairs):
    if bill.where in ('law', 'stopped'):
        return ''
    if bill.where in ('committee', 'subcommittee'):
        chamber, name = bill.committee or (bill.home, '')
        chair = chairs.get(chamber[0], {}).get(committee_key(name))
        if chair:
            person, phone, _, url = chair
            if person and not re.search(r'vacant|^tbd$', person, re.I):
                digits = re.sub(r'\D', '', phone)
                contact = f'<p><a href="{url}">{html.escape(chamber + " " + name)}</a> chair: {html.escape(person)}. Call the committee at <a href="tel:+1{digits}">{phone}</a>.</p>'
            else:
                chair = None
        if not chair:
            contact = f'<p>Find contact information on the <a href="{SITE}/committee?chamber={chamber[0]}">{chamber} committee page</a>.</p>'
    else:
        contact = '<p><a href="../affects.html">Find your lawmakers</a> to tell them what you think.</p>'
    if hearing:
        agenda = f'<a href="{html.escape(hearing.agenda, quote=True)}">agenda</a>' if hearing.agenda else 'agenda'
        contact += f'<p>Check the {agenda} or call the committee about testifying. <a href="../calendar/{bill.number}.ics" download>Add to calendar</a></p>'
    return f'<section class="participation"><h2>What you can do</h2>{contact}</section>'


def ical_escape(value):
    return value.replace('\\', '\\\\').replace('\r\n', '\n').replace('\r', '\n').replace('\n', '\\n').replace(';', '\\;').replace(',', '\\,')


def fold_calendar(line):
    while len(line.encode()) > 75:
        length = next(i for i in range(len(line), 0, -1) if len(line[:i].encode()) <= 75)
        yield line[:length]
        line = ' ' + line[length:]
    yield line


def calendar_file(number, hearing, updated, title=None, url=None):
    clock = clock_time(hearing)
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SC Bill Tracker//Hearings//EN', 'CALSCALE:GREGORIAN']
    if clock:
        lines += ['BEGIN:VTIMEZONE', f'TZID:{ZONE}', 'BEGIN:DAYLIGHT', 'DTSTART:20070311T020000',
                  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400',
                  'TZNAME:EDT', 'END:DAYLIGHT', 'BEGIN:STANDARD', 'DTSTART:20071104T020000',
                  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500',
                  'TZNAME:EST', 'END:STANDARD', 'END:VTIMEZONE']
    lines += ['BEGIN:VEVENT', f'UID:session127-{number}-{hearing.day}@nathanpljohnson.github.io',
              f'DTSTAMP:{updated:%Y%m%d}T000000Z']
    if clock:
        lines += [f'DTSTART;TZID={ZONE}:{clock:%Y%m%dT%H%M%S}']
    else:
        end = hearing.day + timedelta(days=1)
        lines += [f'DTSTART;VALUE=DATE:{hearing.day:%Y%m%d}', f'DTEND;VALUE=DATE:{end:%Y%m%d}']
    description = '\n'.join(filter(None, [hearing.name, hearing.time, hearing.agenda]))
    lines += [f'SUMMARY:{ical_escape(title or number[0] + "." + number[1:] + " hearing")}',
              f'LOCATION:{ical_escape(hearing.place)}', f'DESCRIPTION:{ical_escape(description)}',
              f'URL:{url or f"{BASE}bills/{number}.html"}', 'END:VEVENT', 'END:VCALENDAR']
    return ('\r\n'.join(part for line in lines for part in fold_calendar(line)) + '\r\n').encode()


def atom_feed(key, label, entries, fallback):
    def tag(parent, name, value='', **attrs):
        node = ET.SubElement(parent, f'{{{ATOM}}}{name}', attrs)
        node.text = value or None
        return node

    root = ET.Element(f'{{{ATOM}}}feed')
    url = f'{BASE}feeds/{key}.xml'
    tag(root, 'id', url)
    tag(root, 'title', label)
    tag(root, 'updated', f'{max((entry[0] for entry in entries), default=fallback)}T00:00:00Z')
    tag(tag(root, 'author'), 'name', 'South Carolina AI Bill Tracker')
    tag(root, 'link', href=url, rel='self', type='application/atom+xml')
    if key.startswith('topic-'):
        home = BASE + '#' + key
    elif key == 'all':
        home = BASE
    elif key in ('greenville', 'county', 'city'):
        home = f'{BASE}{key}.html'
    elif key.startswith(('H', 'S')) and any(entry[3].startswith(BASE) for entry in entries):
        home = f'{BASE}bills/{key}.html'
    else:
        home = urljoin(SITE, f'/sess127_2027-2028/bills/{key[1:]}.htm')
    tag(root, 'link', href=home, rel='alternate')
    for day, identity, title, link, summary in sorted(entries, reverse=True):
        node = tag(root, 'entry')
        tag(node, 'id', f'{BASE}feeds/events/{identity}')
        tag(node, 'title', title)
        tag(node, 'updated', f'{day}T00:00:00Z')
        tag(node, 'link', href=link)
        tag(node, 'summary', summary)
    return ET.tostring(root, encoding='utf-8', xml_declaration=True) + b'\n'


def feeds(bills, names, topics, hearings, discoveries, hearing_updates, fallback):
    entries = {}
    for number, bill in bills.items():
        label = f'{number[0]}.{number[1:]}'
        link = f'{BASE}bills/{number}.html'
        counts = {}
        events = []
        for day, move in bill.moves:
            counts[day, move] = counts.get((day, move), 0) + 1
            # The event key depends only on the official action, never on this run.
            action = re.sub(r'[^a-z0-9]+', '-', move.lower()).strip('-')
            events.append((str(day), f'{number}/move/{day}/{action}/{counts[day, move]}',
                           f'{label} {move}', link, names[number]))
        if number in hearings:
            hearing = hearings[number]
            events.append((hearing_updates[number]['updated'], f'{number}/hearing/{hearing.day}',
                           f'{label} hearing', link, f'{hearing.day:%B %d, %Y} · {hearing.time} · {hearing.place} · {hearing.agenda or hearing.name}'))
        entries[number] = events
    for number, data in discoveries.items():
        label = f'{number[0]}.{number[1:]}'
        link = f'{BASE}bills/{number}.html' if number in bills else f'{SITE}/sess127_2027-2028/bills/{number[1:]}.htm'
        entries.setdefault(number, []).append((data['day'], f'{number}/discovered', f'New filing: {label}', link, data['title']))
    files = {'all': atom_feed('all', 'All bills', [entry for events in entries.values() for entry in events], fallback)}
    for key, (label, numbers) in topics.items():
        files[key] = atom_feed(key, label, [entry for number in numbers for entry in entries[number]], fallback)
    for number, events in entries.items():
        label = f'{number[0]}.{number[1:]}'
        files[number] = atom_feed(number, label, events, fallback)
    return files
