import html
import re
import subprocess
from collections import namedtuple
from datetime import datetime

SITE = 'https://www.scstatehouse.gov'
DAY = r'<span style="font-weight:bold;\s+text-decoration:underline;">([^<]+)</span>'
NUMBER = re.compile(r'\b(?:([HS])\.\s?(?:B\.\s?)?0*(\d{1,4})|([HS])\s?(?=\d{4}\b)0*(\d+))\b')
Hearing = namedtuple('Hearing', 'day time place name agenda')


def get(url):
    command = ['curl', '-fsSL', '--retry', '3', '--max-time', '60', '-A', 'Mozilla/5.0 (compatible; bill-status-checker)', url]
    return subprocess.run(command, check=True, capture_output=True).stdout


def clean(text):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', text))).strip()


def numbers(text):
    return {(a or c) + (b or d) for a, b, c, d in NUMBER.findall(text)}


def schedule(page):
    day = None
    for found in re.finditer(DAY + r'|<li style[^>]*>(.*?)(?=<li style|' + DAY.replace('(', '(?:') + '|$)', page, re.S):
        if found[1]:
            name = found[1].strip()
            if not re.search(r'\d{4}$', name):
                name += ', ' + re.search(r', (20\d\d)</', page[found.start():] + page)[1]
            day = datetime.strptime(name, '%A, %B %d, %Y').date()
            continue
        parts = clean(re.split(r'<br|<div', found[2])[0]).split(' -- ', 2)
        if len(parts) < 3 or re.search(r'\bcancel(?:ed|led|lation)\b', ' '.join(parts), re.I):
            continue
        agenda = re.search(r'/agendas/\w+\.pdf', found[2])
        yield Hearing(day, *parts, SITE + agenda[0] if agenda else None)


def agenda_text(url):
    return subprocess.run(['pdftotext', '-layout', '-', '-'], input=get(url), check=True, capture_output=True).stdout.decode('utf-8', 'replace')


def clock_time(hearing):
    value = re.sub(r'[.\s]', '', hearing.time.lower())
    match = re.fullmatch(r'(1[0-2]|0?[1-9])(?::([0-5]\d))?(am|pm)', value)
    if match:
        hour, minute, period = match.groups()
        return datetime.combine(hearing.day, datetime.min.time()).replace(
            hour=int(hour) % 12 + (12 if period == 'pm' else 0), minute=int(minute or 0))
    if value in ('noon', 'midnight'):
        return datetime.combine(hearing.day, datetime.min.time()).replace(hour=12 if value == 'noon' else 0)
    return None


def upcoming(tracked, today, now=None):
    coming = {}
    meetings = {meeting for chamber in 'HS' for meeting in schedule(get(f'{SITE}/meetings.php?chamber={chamber}').decode('utf-8', 'replace'))}
    for meeting in sorted(meetings, key=lambda meeting: (meeting.day, clock_time(meeting) or datetime.combine(meeting.day, datetime.max.time()), meeting.name)):
        start = clock_time(meeting)
        if meeting.day < today or (now and start and start < now.replace(tzinfo=None)):
            continue
        listed = numbers(meeting.name)
        if meeting.agenda:
            try:
                listed |= numbers(agenda_text(meeting.agenda))
            except subprocess.CalledProcessError:
                print(f'::warning::Could not read the agenda for {meeting.name}: {meeting.agenda}')
        for number in listed & tracked:
            coming.setdefault(number, meeting)
    return coming
