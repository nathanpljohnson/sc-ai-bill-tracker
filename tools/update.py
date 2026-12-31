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
        for day, chamber, text in rows:
            move = self.read(day, chamber, text)
            if move:
                self.moves.append((day, move))
            if not re.match(r"Scrivener|Member\(s\)|Sponsor\(s\)|Roll call|Requests? for debate|Act No|Effective date", text):
                self.latest = (day, chamber, text, move)

    def read(self, day, chamber, text):
        committee = f'{self.committee[0]} {self.committee[1]}' if self.committee else 'committee'
        has = lambda pattern: re.match(pattern, text, re.I)
        if has('Introduced'):
            self.introduced = True
            if 'without reference' in text or 'placed on local' in text:
                self.where, self.cleared = 'floor', True
                return f'skipped committee and went straight to the {chamber} floor'
        elif found := has(r'(Referred|Recommitted|Committed|Rereferred) to Committee on (.+)'):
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
        elif not ROUTINE.match(text):
            self.unknown.append(text)
        if has('Committee Amendment Adopted|Amended$|.* amendment amended|Conference report .*adopted'):
            self.amended = day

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


def bill_page(text, bill, today, hearing=None):
    track = ''.join(
        f'<li class="{"done" if order <= bill.stage else ""}"{" aria-current=step" if order == bill.stage else ""}>{name}</li>'
        for order, name in enumerate(STAGES))
    label = '' if bill.where in ('law', 'stopped') else '<b>Next:</b> '
    text = swap(text, r'<ol class="track">.*?</ol>(\n<p class="next">.*?</p>)?', f'<ol class="track">{track}</ol>\n<p class="next">{label}{bill.next_step(today, hearing)}</p>')
    if bill.committee:
        chamber, name = bill.committee
        text = swap(text, r'<dt>Committee</dt><dd>.*?</dd>', f'<dt>Committee</dt><dd>{html.escape(name if chamber == bill.home else f"{chamber} {name}")}</dd>')
    day, chamber, action, _ = bill.latest
    text = swap(text, r'<dt>Latest action</dt><dd>.*?</dd>', f'<dt>Latest action</dt><dd>{html.escape(f"{chamber} {action}".strip())} ({day:%B} {day.day}, {day.year})</dd>')
    read = date.fromisoformat(re.search(r'<p class="what" data-read="([\d-]+)">', text)[1])
    note = ''
    if bill.amended and bill.amended > read:
        note = f'<p class="amended">Amended {long(bill.amended, today)}. This summary may not cover the changes yet.</p>'
    return swap(text, r'(<p class="amended">.*?</p>)?<p class="what" ', note + '<p class="what" ')


def home_row(row, bill):
    old_committee = re.search(r'data-committee="([^"]*)"', row)[1]
    old_action = clean(re.search(r'<dt>Latest action</dt><dd>(.*?) ?<time', row, re.S)[1])
    committee = ' '.join(bill.committee) if bill.committee else html.unescape(old_committee)
    day, _, action, move = bill.latest
    action = 'Referred to committee' if action.startswith('Referred to Committee') else move[0].upper() + move[1:] if move else action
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


def added(new):
    if not new:
        return ''
    items = ''.join(f'<li><a href="{FOLDER}/bills/{number[1:]}.htm"><b>{number[0]}.{number[1:]}</b> {html.escape(name)}</a></li>' for number, name in new.items())
    return f'<p>New bills that mention AI, not summarized here yet:</p><ul>{items}</ul>'


def news(bills, names, today, hearings={}, new={}):
    moves = {}
    for bill in bills.values():
        if bill.moves:
            day, move = bill.moves[-1]
            moves[day, bill.number] = move
    order = sorted(moves, key=lambda key: (-key[0].toordinal(), key[1]))
    recent = [key for key in order if key[0] > today - timedelta(days=7)]
    checked = f'<p class="quiet">Checked against the official record {today:%B} {today.day}, {today.year}. Updated every weekday.</p>'
    title = lambda number: f'<a href="bills/{number}.html"><b>{number[0]}.{number[1:]}</b> {names[number]}</a>'
    coming = ''
    if hearings:
        items = ''.join(f'<li><time datetime="{spot.day}">{long(spot.day, today)}</time> {title(number)} <span>{html.escape(spot.name)}, {html.escape(spot.time[0].lower() + spot.time[1:])}</span></li>'
                        for number, spot in sorted(hearings.items(), key=lambda item: (item[1].day, item[0])) if number in names)
        coming = f'<p>Coming up:</p><ul class="moves coming">{items}</ul>'
    checked = added(new) + checked
    if order:
        lead = f'{len(recent)} bill{"" if len(recent) == 1 else "s"} moved in the past week:' if recent else 'No bill moved in the past week. The latest:'
        items = ''.join(f'<li><time datetime="{day}">{long(day, today)}</time> {title(number)} <span>{moves[day, number]}</span></li>' for day, number in recent or order[:5])
        return f'<div>{coming}<p>{lead}</p><ul class="moves">{items}</ul>{checked}</div>'
    filed = {bill.number: bill.rows[0][0] for bill in bills.values()}
    newest = max(filed.values())
    items = ''.join(f'<li>{title(number)}</li>' for number in names if filed[number] == newest)
    return f'<div>{coming}<p>No bill has moved yet. The newest filings are from {newest:%B} {newest.day}, {newest.year}:</p><ul>{items}</ul>{checked}</div>'


def home_page(text, bills, today, hearings={}, new={}):
    text = re.sub(r'<li class="bill".*?</li>', lambda row: home_row(row[0], bills[re.search(r'href="bills/(\w+)\.html"', row[0])[1]]), text, flags=re.S)
    marks = re.findall(r'<a tabindex="-1" class="\w+" href="bills/(\w+)\.html" title="\S+ [^"]*"></a>', text)
    anchors = {number: re.search(rf'<a tabindex="-1" class="\w+" href="bills/{number}\.html" title="\S+ ([^"]*)"></a>', text) for number in marks}
    names = {number: found[1] for number, found in anchors.items()}
    rail = ''
    for order, name in enumerate(STAGES):
        here = [anchors[number][0] for number in marks if bills[number].stage == order]
        rail += f'<li><span class="stage">{name}</span><span class="n">{len(here)}</span><span class="marks" aria-hidden="true">{"".join(here)}</span></li>'
    text = swap(text, r'<ol class="rail">.*?</ol>', f'<ol class="rail">{rail}</ol>')
    return swap(text, r'(?<=<h2 id="this-week">This week</h2>)<div>.*?</div>(?=</section>)', news(bills, names, today, hearings, new))


def main():
    today = datetime.now(ZoneInfo('America/New_York')).date()
    pages = {path.stem: path for path in sorted((ROOT / 'bills').glob('*.html'))}
    bills = fetch(list(pages))
    problems = [f'{number}: missing from the official results' for number in pages if number not in bills]
    problems += filter(None, map(disagreement, bills.values()))
    if problems:
        sys.exit('Nothing was changed.\n' + '\n'.join(problems))
    for bill in bills.values():
        for text in bill.unknown:
            print(f'::warning::{bill.number}: new wording in the official record: {text}')
    hearings = upcoming(set(pages), today)
    record = ROOT / 'tools/found.json'
    found = look(json.loads(record.read_text()), set(pages))
    home = ROOT / 'index.html'
    changed = {path: bill_page(path.read_text(), bills[number], today, hearings.get(number)) for number, path in pages.items()}
    changed[home] = home_page(home.read_text(), bills, today, hearings, found['new'])
    changed[record] = json.dumps(found, indent=2)
    for path, text in changed.items():
        path.write_text(text)
    print(f'Checked {len(pages)} bills:', dict(Counter(STAGES[bill.stage] for bill in bills.values())), f'{len(hearings)} on an agenda, {len(found["new"])} new')


if __name__ == '__main__':
    main()
