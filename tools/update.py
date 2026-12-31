import html
import json
import re
import sys
import time
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from filings import FOLDER, look
from hearings import SITE, get, upcoming
from publication import calendar_file, fetch_chairs, feeds, participation
import local
import votes
from notes import versions
from summaries import Review, load, partners, region, sync_home, sync_page, sync_people

ROOT = Path(__file__).resolve().parent.parent
SESSION = 127
OPENS = date(2027, 1, 12)
STAGES = ['In committee', 'Cleared committee', 'Passed one chamber', 'Passed both chambers', 'Became law']
OTHER = {'House': 'Senate', 'Senate': 'House'}
ROUTINE = re.compile(r"Scrivener|Member\(s\) request|Sponsor\(s\)|Roll call|Requests? for debate|Effective date|Act No\.|Unanimous consent|Prefiled|Introduced|Debate|Reconsider|Special order|Amended|Committee Amendment|Referred to (?!Committee)|Read third time$|\w+ amendment amended|\w+ recedes|Delegation report|Objection|Point of order|Carried over|Ordered to|Retaining place|Conference report", re.I)


class Bill:
    def __init__(self, number, kind, rows):
        self.number, self.kind, self.rows = number, kind, rows
        self.home = 'House' if number[0] == 'H' else 'Senate'
        self.committee = None
        self.where = 'committee'
        self.passed = set()
        self.cleared = self.introduced = False
        self.overrides = 0
        self.moves, self.amended, self.unknown = [], None, []
        self.latest = None
        self.advanced = False
        self.referrals = 0
        self.happened = ''
        self.roll_calls, self.polls, self.reports = {}, [], []
        for day, chamber, text in rows:
            move = self.read(day, chamber, text)
            if move or self.where == 'subcommittee':
                self.advanced = True
            if move:
                self.moves.append((day, move))
                self.happened = plain(move, text)
            if not re.match(r"Scrivener|Member\(s\)|Sponsor\(s\)|Roll call|Requests? for debate|Act No|Effective date", text):
                self.latest = (day, chamber, text, move)

    def read(self, day, chamber, text):
        committee = f'{self.committee[0]} {self.committee[1]}' if self.committee else 'committee'
        has = lambda pattern: re.match(pattern, text, re.I)
        if has('Committee Amendment Adopted|Amended$|.* amendment amended|Conference report .*adopted|Read third time .*amend|Returned to (House|Senate) with amend'):
            self.amended = day
            self.advanced = True
        if has('Introduced'):
            self.introduced = True
            if 'without reference' in text or 'placed on local' in text:
                self.where, self.cleared = 'floor', True
                return f'skipped committee and went straight to the {chamber} floor'
        elif found := has(r'(Referred|Recommitted|Committed|Rereferred) to Committee on (.+)'):
            self.referrals += 1
            if self.referrals > 1:
                self.advanced = True
            back = found[1] != 'Referred' and self.where != 'committee'
            self.committee = (chamber, found[2].strip())
            self.where = 'committee'
            if chamber == self.home:
                self.cleared = False
            return f'went back to {chamber} {found[2].strip()}' if back else None
        elif has('Referred to Subcommittee'):
            self.where = 'subcommittee'
        elif has('(Committee|Delegation) report: Unfavorable'):
            self.where = 'stopped'
            return f'was voted down by {committee}'
        elif has('(Committee|Delegation) report|Polled out'):
            self.where, self.cleared = 'floor', True
            return f'cleared {committee}' + (', with changes' if 'with amendment' in text else '')
        elif has('Recalled from'):
            self.where, self.cleared = 'floor', True
            return f'was pulled from {committee} to the {chamber} floor'
        elif has('Read second time'):
            self.where, self.cleared = 'second', True
            return f'won its first {chamber} floor vote'
        elif has('Read third time and|Returned to (House|Senate) with amend'):
            again = len(self.passed) == 2
            self.passed.add(chamber)
            self.cleared = True
            if 'enrolled' in text:
                self.where = 'enrolled'
                return f'passed the {chamber}, its last vote'
            if 'amend' in text:
                self.where = f'changes:{OTHER[chamber]}'
                return f'went back to the {OTHER[chamber]} with more changes' if again else f'passed the {chamber}, with changes'
            self.where = 'sent'
            return f'passed the {chamber}'
        elif has('Reconsidered vote whereby read third time'):
            self.passed.discard(chamber)
            self.where = 'second'
            return f'lost its {chamber} approval while members reconsider'
        elif has('Non-concurrence'):
            self.where = 'conference'
            return f'had its {OTHER[chamber]} changes rejected by the {chamber}'
        elif has('.*conference committee appointed'):
            self.where = 'conference'
        elif has('Concurred in .*enrolled|Ordered enrolled'):
            already = self.where == 'enrolled'
            self.where = 'enrolled'
            return None if already else 'got final approval from both chambers'
        elif has('Ratified'):
            self.where, self.passed = 'governor', set(OTHER)
            return 'went to the governor'
        elif has('Signed By Governor'):
            self.where = 'law'
            return 'was signed into law'
        elif has('Became law without'):
            self.where = 'law'
            return 'became law without the governor’s signature'
        elif has('Vetoed'):
            self.where = 'vetoed'
            return 'was vetoed by the governor'
        elif has('Veto overridden'):
            self.overrides += 1
            if self.overrides == 2:
                self.where = 'law'
                return 'became law over the governor’s veto'
            return f'had its veto overridden by the {chamber}'
        elif has('Veto sustained'):
            self.where = 'stopped'
            return 'stayed vetoed'
        elif has('(Tabled|Rejected|Continued)$'):
            self.where = 'stopped'
            return f'was set aside by the {chamber}'
        elif has('Act No'):
            self.where = 'law'
        elif self.amended == day and has('Committee Amendment Adopted|Amended$|.* amendment amended'):
            return f'was amended in the {chamber}'
        elif not ROUTINE.match(text):
            self.unknown.append(text)

    def link(self, records):
        """Note which action each roll call decided, and where committee votes are printed."""
        action = ''
        for day, chamber, text, links in records:
            key = re.search(r'votehistory\.php\?KEY=(\d+)', links)
            if text.startswith('Roll call') and key:
                self.roll_calls[key[1]] = action
                continue
            action = text
            report = re.match(r'Committee report: (?:Majority f|F)avorable(?: with amendment)?,?(?: minority unfavorable)? (.+)', text)
            if report:
                self.reports.append((day, f'{chamber} {report[1]}'))
            journal = re.search(r'/sess[\w-]+/sj\d\d/\d{8}\.htm', links)
            if text.startswith('Polled out') and journal:
                self.polls.append((day, SITE + journal[0]))

    @property
    def stage(self):
        return 4 if self.where == 'law' else len(self.passed) + 1 if self.passed else int(self.cleared)

    def next_step(self, today, hearing=None):
        step = self.path(today)
        if not hearing or self.where in ('law', 'stopped'):
            return step
        step = re.sub(r' Hearings are posted on the .*', '', step)
        agenda = f'<a href="{hearing.agenda}">agenda</a>' if hearing.agenda else 'agenda'
        spot = 'S' if hearing.place.startswith('Gressette') else 'H'
        name = 'Senate' if spot == 'S' else 'House'
        return (f'{step} It’s on the {agenda} for {hearing.day:%A}, {long(hearing.day, today)}, {html.escape(hearing.time[0].lower() + hearing.time[1:])}, '
                f'in {html.escape(hearing.place)}. Times change, so check the <a href="{SITE}/meetings.php?chamber={spot}">{name} meeting schedule</a> before you go.')

    def path(self, today):
        chamber = self.committee[0] if self.committee else self.home
        committee = f'{chamber} {self.committee[1]}' if self.committee else 'A committee'
        second = bool(self.passed - {chamber})
        if self.where in ('committee', 'subcommittee'):
            opening = f'The session opens {long(OPENS, today)}. ' if not self.introduced and today < OPENS else ''
            vote = f'A {committee} subcommittee has it now. The full committee votes next.' if self.where == 'subcommittee' else f'{committee} has to vote on it. If it passes, the full {chamber} votes next.'
            url = f'{SITE}/meetings.php?chamber={chamber[0]}'
            return f'{opening}{vote} Hearings are posted on the <a href="{url}">{chamber} meeting schedule</a>.'
        done = 'both chambers will have passed it' if second else f'it goes to the {OTHER[chamber]}'
        if self.where == 'floor':
            return f'The full {chamber} has to approve it in two votes. If it passes, {done}.'
        if self.where == 'second':
            return f'It needs one more {chamber} vote. If it passes, {done}.'
        if self.where == 'sent':
            return f'The {OTHER[next(iter(self.passed))]} has to assign it to a committee.'
        if self.where.startswith('changes:'):
            side = self.where.split(':')[1]
            return f'The {side} has to accept the {OTHER[side]}’s changes. If it doesn’t, both sides have to work out one version.'
        return {
            'conference': 'The House and Senate have to agree on one version. A small group from each chamber usually works it out.',
            'enrolled': 'It has to be ratified. Then it goes to the governor.',
            'governor': 'The governor can sign it, veto it or let it become law without a signature.',
            'vetoed': 'It’s dead unless two-thirds of each chamber votes to override the veto.',
            'stopped': 'It has stopped moving. Lawmakers would have to vote to bring it back.',
            'law': 'It’s law. The act says when it takes effect.',
        }[self.where]


PLAIN = [
    (r'cleared (.+), with changes', r'\1 approved it with changes'),
    (r'cleared (.+)', r'\1 approved it'),
    (r'skipped committee and went straight to the (\w+) floor', r'\1 sent it straight to the floor'),
    (r'went back to (House|Senate) (.+)', r'\1 sent it back to \2'),
    (r'was voted down by (.+)', r'\1 voted it down'),
    (r'was pulled from (?:House|Senate) (.+) to the (\w+) floor', r'\2 pulled it out of \1 and onto the floor'),
    (r'won its first (\w+) floor vote', r'\1 approved it once, with one vote to go'),
    (r'passed the (\w+), its last vote', r'\1 passed it, the last vote it needed'),
    (r'passed the (\w+), with changes', r'\1 passed it with changes'),
    (r'passed the (\w+)', r'\1 passed it'),
    (r'went back to the (\w+) with more changes', r'It went back to the \1 with more changes'),
    (r'lost its (\w+) approval while members reconsider', r'\1 took back its approval to reconsider'),
    (r'had its (\w+) changes rejected by the (\w+)', r'\2 rejected the \1’s changes'),
    (r'got final approval from both chambers', 'House and Senate agreed on the final version'),
    (r'went to the governor', 'It went to the governor'),
    (r'was signed into law', 'Governor signed it into law'),
    (r'became law without the governor’s signature', 'It became law without the governor’s signature'),
    (r'was vetoed by the governor', 'Governor vetoed it'),
    (r'became law over the governor’s veto', 'House and Senate overrode the veto'),
    (r'had its veto overridden by the (\w+)', r'\1 voted to override the veto'),
    (r'stayed vetoed', 'The veto stood'),
    (r'was amended in the (\w+)', r'\1 amended it'),
]
SET_ASIDE = {'tabled': 'tabled it', 'rejected': 'rejected it', 'continued': 'put it off'}


def plain(move, action):
    """Say who did what. Feed entries keep the older wording, so their ids never change."""
    if found := re.fullmatch(r'was set aside by the (\w+)', move):
        return f'{found[1]} {SET_ASIDE[action.lower()]}'
    for pattern, text in PLAIN:
        if found := re.fullmatch(pattern, move):
            return found.expand(text)
    raise ValueError(f'no plain wording for: {move}')


def long(day, today):
    return f'{day:%B} {day.day}' + ('' if day.year == today.year else f', {day.year}')


def clean(text):
    text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', text))).strip()
    return re.sub(r'\s*\( ?(House|Senate) Journal.*', '', text)


def parse(page):
    bills = {}
    for block in page.split('class="bill-list-item"')[1:]:
        letter, digits, kind = re.search(r'font-weight:bold;">\s*([HS])[\s*]+0*(\d+)\s+(?:\(.*?\)\s*)?([\w ]+?),', block).groups()
        cells = re.findall(r'<td class="actiondate[^>]*>(.*?)</td>\s*<td class="actionchamber[^>]*>(.*?)</td>\s*<td class="actionitem[^>]*>(.*?)</td>', block, re.S)
        rows = [(datetime.strptime(clean(day), '%m/%d/%y').date(), clean(chamber), clean(text)) for day, chamber, text in cells]
        bill = Bill(letter + digits, kind, rows)
        bill.link([(*row, cell[2]) for row, cell in zip(rows, cells)])
        bill.official = json.loads(re.search(r'billStatusJsonArray\.push\((\[.*?\])\);', block, re.S)[1])
        bills[bill.number] = bill
    return bills


def disagreement(bill):
    done = {(item['text'].split(' - ')[0], item['chamber']) for item in bill.official if item['checked']}
    passed = {name for name in OTHER if ('Passed', name[0]) in done}
    law = ('Act', 'B') in done
    if law and bill.where != 'law' or passed != bill.passed:
        return f'{bill.number}: read as {bill.where}, passed {sorted(bill.passed)}; official record says law={law}, passed {sorted(passed)}'


def fetch(numbers):
    bills = {}
    digits = [number[1:] for number in numbers]
    for start in range(0, len(digits), 20):
        url = f'{SITE}/billsearch.php?billnumbers={",".join(digits[start:start + 20])}&session={SESSION}&summary=B'
        bills |= parse(get(url).decode('utf-8', 'replace'))
        time.sleep(1)
    return bills


def swap(text, pattern, new):
    text, count = re.subn(pattern, lambda _: new, text, flags=re.S)
    if count != 1:
        raise ValueError(f'expected one match, found {count}: {pattern}')
    return text


def bill_page(text, bill, today, hearing=None, chairs=None, review=None, partner=None, record=None):
    text = swap(text, r'<!-- participation:start -->.*?<!-- participation:end -->',
                f'<!-- participation:start -->{participation(bill, hearing, chairs or {})}<!-- participation:end -->')
    track = ''.join(
        f'<li class="{"done" if order <= bill.stage else ""}"{" aria-current=step" if order == bill.stage else ""}>{name}</li>'
        for order, name in enumerate(STAGES))
    label = '' if bill.where in ('law', 'stopped') else '<b>Next:</b> '
    happened = f'\n<p class="happened"><b>{html.escape(bill.happened)}</b> {long(bill.moves[-1][0], today)}</p>' if bill.moves else ''
    text = swap(text, r'<ol class="track">.*?</ol>(\n<p class="happened">.*?</p>)?(\n<p class="next">.*?</p>)?',
                f'<ol class="track">{track}</ol>{happened}\n<p class="next">{label}{bill.next_step(today, hearing)}</p>')
    if bill.committee:
        chamber, name = bill.committee
        text = swap(text, r'<dt>Committee</dt><dd>.*?</dd>', f'<dt>Committee</dt><dd>{html.escape(name if chamber == bill.home else f"{chamber} {name}")}</dd>')
    day, chamber, action, _ = bill.latest
    text = swap(text, r'<dt>Latest action</dt><dd>.*?</dd>', f'<dt>Latest action</dt><dd>{html.escape(f"{chamber} {action}".strip())} ({day:%B} {day.day}, {day.year})</dd>')
    if review:
        text = sync_page(text, review, partner)
        text = region(text, 'votes', votes.section(bill.number, bill, record))
    return text


def home_row(row, bill, hearing=None):
    visible = bill.happened or (STAGES[bill.stage] if bill.advanced else '')
    if bill.where == 'subcommittee' and not bill.moves:
        visible = f'A {" ".join(bill.committee)} subcommittee has it' if bill.committee else 'A subcommittee has it'
    visible = html.escape(visible)
    row = re.sub(r' data-(?:status|hearing|amended)="[^"]*"', '', row)
    row = row.replace('<li class="bill"', f'<li class="bill" data-status="{visible}" data-hearing="{"true" if hearing else ""}" data-amended="{"true" if bill.amended else ""}"', 1)
    old_committee = re.search(r'data-committee="([^"]*)"', row)[1]
    old_action = clean(re.search(r'<dt>Latest action</dt><dd>(.*?) ?<time', row, re.S)[1])
    committee = ' '.join(bill.committee) if bill.committee else html.unescape(old_committee)
    day, _, action, move = bill.latest
    action = 'Referred to committee' if action.startswith('Referred to Committee') else plain(move, action) if move else action
    tail = lambda *parts: html.escape(' '.join(parts).lower())
    query = html.unescape(re.search(r'data-q="([^"]*)"', row)[1])
    ending = tail(html.unescape(old_committee), old_action)
    if not html.escape(query).endswith(ending):
        raise ValueError(f'{bill.number}: search text does not end with "{ending}"')
    row = swap(row, r'data-q="[^"]*"', f'data-q="{html.escape(query)[:-len(ending)]}{tail(committee, action)}"')
    row = swap(row, r'data-committee="[^"]*"', f'data-committee="{html.escape(committee)}"')
    row = swap(row, r'data-stage="[^"]*"', f'data-stage="{STAGES[bill.stage]}"')
    row = swap(row, r'<dt>(Current committee|Committee)</dt><dd>.*?</dd>', f'<dt>Committee</dt><dd>{html.escape(committee)}</dd>')
    return swap(row, r'<dt>Latest action</dt><dd>.*?</dd>', f'<dt>Latest action</dt><dd>{html.escape(action)} <time datetime="{day}">{day:%b} {day.day}, {day.year}</time></dd>')


def news(bills, names, today, hearings=None, new=None):
    hearings, new = hearings or {}, new or {}
    rows = []

    def title(number):
        return f'<a href="bills/{number}.html"><b>{number[0]}.{number[1:]}</b> {html.escape(names[number])}</a>'

    def row(kind, day, headline, detail):
        when = f'<time datetime="{day}">{long(day, today)}</time>' if day else ''
        return (f'<li><div class="week-meta"><strong>{kind}</strong>{when}</div>'
                f'<div class="week-story">{headline}{detail}</div></li>')

    for number, spot in sorted(hearings.items(), key=lambda item: (item[1].day, item[0])):
        agenda = f'<a href="{html.escape(spot.agenda, quote=True)}">Agenda</a>' if spot.agenda else ''
        calendar = f'<a href="calendar/{number}.ics" download>Add to calendar</a>'
        details = f'<small>{html.escape(spot.name)}, {html.escape(spot.time)}</small>'
        actions = f'<div class="week-actions">{agenda}{calendar}</div>'
        rows.append(row('Hearing', spot.day, title(number), details + actions))
    moves = sorted(((bill.moves[-1][0], number, bill.happened)
                    for number, bill in bills.items() if bill.moves and bill.moves[-1][0] > today - timedelta(days=7)),
                   key=lambda item: (-item[0].toordinal(), item[1]))
    for day, number, move in moves:
        rows.append(row('Bill moved', day, title(number), f'<small>{html.escape(move)}</small>'))
    for number, name in sorted(new.items()):
        label = f'{number[0]}.{number[1:]}'
        link = f'<a href="{FOLDER}/bills/{number[1:]}.htm"><b>{label}</b> {html.escape(name)}</a>'
        rows.append(row('New AI bill', None, link, ''))
    if not rows:
        return '<div><p>No hearings are posted, and no bills moved this week.</p></div>'
    first = f'<ul class="week-items">{"".join(rows[:3])}</ul>'
    rest = f'<details class="week-more"><summary>See all</summary><ul class="week-items">{"".join(rows[3:])}</ul></details>' if len(rows) > 3 else ''
    return f'<div>{first}{rest}</div>'


def home_page(text, bills, today, hearings=None, new=None):
    hearings = hearings or {}

    def update_row(row):
        number = re.search(r'href="bills/(\w+)\.html"', row[0])[1]
        return home_row(row[0], bills[number], hearings.get(number))

    rows = re.findall(r'<li class="bill".*?</li>', text, re.S)
    numbers = [re.search(r'href="bills/(\w+)\.html"', row)[1] for row in rows]
    if Counter(numbers) != Counter(bills.keys()):
        raise ValueError('Expected one source row per bill page')
    text = re.sub(r'<li class="bill".*?</li>', update_row, text, flags=re.S)
    marks = re.findall(r'<a tabindex="-1" class="\w+" href="bills/(\w+)\.html" title="\S+ [^"]*"></a>', text)
    anchors = {number: re.search(rf'<a tabindex="-1" class="\w+" href="bills/{number}\.html" title="\S+ ([^"]*)"></a>', text) for number in marks}
    names = {number: found[1] for number, found in anchors.items()}
    rail = ''
    for order, name in enumerate(STAGES):
        here = [anchors[number][0] for number in marks if bills[number].stage == order]
        rail += f'<li><span class="stage">{name}</span><span class="n">{len(here)}</span><span class="marks" aria-hidden="true">{"".join(here)}</span></li>'
    text = swap(text, r'<ol class="rail">.*?</ol>', f'<ol class="rail">{rail}</ol>')
    totals = [
        (len(marks), 'bills tracked'),
        (sum(bills[number].stage > 0 for number in marks), 'past committee'),
        (sum(bills[number].where == 'law' for number in marks), 'became law'),
    ]
    stats = ''.join(f'<p><strong>{count}</strong> {label}</p>' for count, label in totals)
    text = swap(text, r'<div class="session-totals">.*?</div>', f'<div class="session-totals">{stats}</div>')
    past = totals[1][0]
    progress = 'None has made it out of committee yet.' if not past else f'{past} {"has" if past == 1 else "have"} made it out of committee.'
    text = swap(text, r'(?<=<meta name="description" content=")[^"]*', f'{len(marks)} AI-related bills are filed for the 2027–28 session, from chatbots and deepfakes to data centers. {progress}')
    recent = sum(1 for bill in bills.values() if bill.moves and bill.moves[-1][0] > today - timedelta(days=7))
    counts = [(len(hearings), 'hearing', 'hearings'), (recent, 'bill moved', 'bills moved'),
              (len(new or {}), 'new filing', 'new filings')]
    preview = ' · '.join(f'{n} {one if n == 1 else many}' for n, one, many in counts if n)
    preview = preview or 'No hearings or bill movement this week'
    text = swap(text, r'(?<=<strong>View this week’s updates</strong>)<small>.*?</small>', f'<small>{preview}</small>')
    return swap(text, r'(?<=<h2>This week</h2>)<div>.*?</div>(?=</details>)', news(bills, names, today, hearings, new))


def main():
    now = datetime.now(ZoneInfo('America/New_York'))
    today = now.date()
    pages = {path.stem: path for path in sorted((ROOT / 'bills').glob('*.html'))}
    bills = fetch(list(pages))
    problems = [f'{number}: missing from the official results' for number in pages if number not in bills]
    problems += filter(None, map(disagreement, bills.values()))
    if problems:
        sys.exit('Nothing was changed.\n' + '\n'.join(problems))
    for bill in bills.values():
        for text in bill.unknown:
            print(f'::warning::{bill.number}: new wording in the official record: {text}')
    hearings = upcoming(set(pages), today, now)
    record = ROOT / 'tools/found.json'
    found = look(json.loads(record.read_text()), set(pages))
    bills = {number: bills[number] for number in pages}
    posted = {number: versions(number) for number, bill in bills.items() if bill.amended}
    members = json.loads((ROOT / 'data/legislature.json').read_text())['members']
    record = attempt('votes', load(ROOT / 'data/votes.json', NO_VOTES), lambda old: votes.refresh(old, bills, members, SESSION))
    nearby = attempt('Greenville records', load(ROOT / 'tools/local.json', None), lambda old: local.refresh(old, today))
    publish(ROOT, today, bills, hearings, found, fetch_chairs(), posted, record, nearby)


NO_VOTES = {'votes': [], 'names': {}}


def attempt(what, old, refresh):
    """Keep the last good record if one source is down, so bill status still updates."""
    try:
        return refresh(old)
    except Exception as problem:
        print(f'::warning::Could not refresh {what}, so the last record was kept: {problem}')
        return old


def publish(root, today, bills, hearings, found, chairs, posted=None, record=None, nearby=None):
    hearings = {number: spot for number, spot in hearings.items()
                if spot.day >= today and bills[number].where not in ('law', 'stopped')}
    pages = {number: root / 'bills' / f'{number}.html' for number in bills}
    home = root / 'index.html'
    found_file = root / 'tools/found.json'
    source = home.read_text()
    names = {number: html.unescape(title) for number, title in re.findall(
        r'<a tabindex="-1" class="\w+" href="bills/(\w+)\.html" title="\S+ ([^"]*)"></a>', source)}
    topics = {}
    for key, label, rows in re.findall(r'<h3 id="(topic-\d+)">([^<]+)<span.*?</h3>(.*?)</section>', source, re.S):
        topics[key] = (html.unescape(label.strip()), re.findall(r'href="bills/(\w+)\.html"', rows))
    discoveries = found.setdefault('discoveries', {})
    for number, title in found['new'].items():
        discoveries.setdefault(number, {'day': str(today), 'title': title})
    previous_hearings = found.get('hearing_updates', {})
    hearing_updates = found['hearing_updates'] = {}
    for number, spot in hearings.items():
        signature = [str(spot.day), *spot[1:]]
        previous = previous_hearings.get(number, {})
        if previous.get('signature') == signature:
            hearing_updates[number] = previous
        else:
            hearing_updates[number] = {'signature': signature, 'updated': str(today)}
    fallback = min(str(bill.rows[0][0]) for bill in bills.values())
    feed_files = feeds(bills, names, topics, hearings, discoveries, hearing_updates, fallback)
    calendar_files = {number: calendar_file(number, spot, date.fromisoformat(hearing_updates[number]['updated']))
                      for number, spot in hearings.items()}

    votes_file, people_file, local_file = root / 'data/votes.json', root / 'data/people.json', root / 'tools/local.json'
    record = record or load(votes_file, NO_VOTES)
    nearby = nearby or load(local_file, None)
    people = json.loads(people_file.read_text())
    entries = json.loads((root / 'tools/reviews.json').read_text())
    reviews = {number: Review(number, bill, entries.get(number, {}), (posted or {}).get(number, []), people) for number, bill in bills.items()}
    pairs = partners(source)
    before = {number: path.read_text() for number, path in pages.items()}
    changed = {path: bill_page(before[number], bills[number], today, hearings.get(number), chairs,
                               reviews[number], reviews.get(pairs.get(number)), record) for number, path in pages.items()}
    changed[home] = home_page(sync_home(source, reviews, before), bills, today, hearings, found['new'])
    changed[found_file] = json.dumps(found, indent=2)
    changed[votes_file] = json.dumps(record, indent=1, ensure_ascii=False) + '\n'
    if sync_people(people, reviews) != json.loads(people_file.read_text()):
        changed[people_file] = json.dumps(people, indent=1, ensure_ascii=False) + '\n'
    if nearby:
        changed[local_file] = json.dumps(nearby, indent=2, ensure_ascii=False) + '\n'
        town = root / 'greenville.html'
        changed[town] = town.read_text()
        for name, content in (('summary', local.summary(nearby)), ('local', local.section(nearby)), ('meetings', local.calendar(nearby, today))):
            changed[town] = region(changed[town], name, content)
    for path, text in changed.items():
        if not path.exists() or path.read_text() != text:
            path.write_text(text)
    write_generated(root / 'feeds', '.xml', feed_files)
    write_generated(root / 'calendar', '.ics', calendar_files)
    print(f'Checked {len(pages)} bills:', dict(Counter(STAGES[bill.stage] for bill in bills.values())), f'{len(hearings)} on an agenda, {len(found["new"])} new')


def write_generated(folder, extension, files):
    if files:
        folder.mkdir(exist_ok=True)
    expected = {folder / (key + extension): content for key, content in files.items()}
    for path, content in expected.items():
        if not path.exists() or path.read_bytes() != content:
            path.write_bytes(content)
    for path in folder.glob('*' + extension):
        if path not in expected:
            path.unlink()


if __name__ == '__main__':
    main()
