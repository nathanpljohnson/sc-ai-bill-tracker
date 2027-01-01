"""Collect member-by-member votes from the official vote history and Senate Journal."""
import html
import re
import subprocess
import unicodedata
from datetime import datetime, timedelta

from hearings import SITE, clean, get

GROUPS = {'YEAS': 'yes', 'AYES': 'yes', 'NAYS': 'no', 'ABSTAIN': 'abstained', 'RECUSED': 'abstained', 'ABSTAIN/RECUSED': 'abstained',
          'PRESENT': 'present', 'EXCUSED ABSENCE': 'absent', 'NOT VOTING': 'not voting'}
POSITIONS = {'yes': 'Yes', 'no': 'No', 'abstained': 'Abstained or recused', 'present': 'Present', 'away': 'Absent', 'absent': 'Excused absence', 'not voting': 'Did not vote'}
OTHER = {'House': 'Senate', 'Senate': 'House'}
LABELS = {
    'passage': 'Final passage vote',
    'first': 'First of two floor votes',
    'floor': 'Floor vote on the bill',
    'agree': 'Vote on the final version',
    'veto': 'Vote on the governor’s veto',
    'amendment': 'Vote on an amendment, not on the bill',
    'procedural': 'Procedural vote, not on the bill itself',
    'committee': 'Committee vote',
}


def words(name):
    name = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    return re.findall(r'[a-z]+', re.sub(r"[.'’]", '', name))


def match(name, members):
    """Find the one member a record means. An unclear name stays as printed."""
    last, _, rest = name.partition(',')
    last, given = words(last), [word for word in words(rest) if word not in ('jr', 'sr', 'ii', 'iii', 'iv', 'phd')]
    found = []
    for member in members:
        own = [word for word in words(member['n']) if word not in ('jr', 'sr', 'ii', 'iii', 'iv', 'phd')]
        if own[-len(last):] != last:
            continue
        first = own[:-len(last)]
        if not given or {word for word in given if len(word) > 1} & set(first):
            found.append((sum(a in first for a in given), member['id']))
    best = max(found, default=(0, None))[0]
    top = [key for score, key in found if score == best]
    return top[0] if len(top) == 1 else None


def listing(page):
    """Read the vote history table for a chamber."""
    rows = {}
    for row in re.findall(r'<tr style="background-color:#[^>]*>(.*?)</tr>', page, re.S):
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)
        if len(cells) != 13:
            continue
        key = re.search(r'\?KEY=(\d+)', cells[0])
        number = re.fullmatch(r'([HS])\s*0*(\d+)', clean(cells[1]))
        when = re.match(r'\d\d/\d\d/\d{4} \d\d:\d\d [ap]m', clean(cells[3]).replace('\xa0', ' '))
        if not key or not number or not when:
            continue
        motion = clean(re.sub(r'<span[^>]*>\s*\([^<]*\)\s*</span>', '', cells[2]))
        rows[key[1]] = {
            'bill': number[1] + number[2],
            'time': datetime.strptime(when[0], '%m/%d/%Y %I:%M %p').isoformat(timespec='minutes'),
            'counts': [int(clean(cell) or 0) for cell in cells[5:11]],
            'result': clean(cells[12]),
            'motion': motion,
        }
    return rows


def roll_call(text, members):
    """Read the names in one roll call record."""
    head = re.search(r'(House|Senate) .*?Vote Number (\d+)', text)
    if not head:
        raise ValueError('not a roll call record')
    lines = text.replace('\f', '\n').split('\n')
    when = next(i for i, line in enumerate(lines) if re.search(r'\d\d/\d\d/\d{4} \d\d:\d\d [ap]m', line))
    stop = next(i for i, line in enumerate(lines) if 'RESULT:' in line)
    positions, counts, group = {}, {}, None
    for line in lines[stop:]:
        heading = re.fullmatch(r'([A-Z][A-Z /]+?) - (\d+)', line.strip())
        if heading:
            if heading[1] not in GROUPS:
                raise ValueError(f'new vote heading: {heading[1]}')
            group = GROUPS[heading[1]]
            counts[group] = counts.get(group, 0) + int(heading[2])
            positions.setdefault(group, [])
        elif group and not re.search(r'Page \d+ of \d+|https?://', line):
            positions[group] += [name for name in re.split(r'\s{2,}', line.strip()) if name]
    joined = {}
    for group, names in positions.items():
        joined[group] = split_names(names, counts[group])
    return {'chamber': head[1], 'number': int(head[2]), 'motion': ' '.join(' '.join(lines[when + 1:stop]).split()),
            'positions': joined}


def split_names(names, count):
    # Long names can leave a single space between columns. A suffix such as Jr. doesn't start a new name.
    if len(names) != count:
        gap = r"(?<=[a-z.]) (?=[A-Z][\w'’-]+(?: [A-Z][\w'’-]+)*,(?! (?:Jr|Sr|II|III|IV|Ph)\b))"
        names = [part for name in names for part in re.split(gap, name)]
    if len(names) != count:
        raise ValueError(f'found {len(names)} names where the record counts {count}')
    return names


def poll(page, number):
    """Read the committee poll printed after a bill in the Senate Journal."""
    label = rf'{number[0]}\.\s*{number[1:]}'
    start = re.search(rf'polled out\s+{label}\b\s*([\w ]*)', page)
    if not start:
        return None
    rest = html.unescape(re.sub(r'<[^>]+>', '', page[start.end():]))
    rest = re.split(r"\n\s*Senator [A-Z'’. -]+ from the Committee", rest)[0]
    title = re.search(r'Poll of the\s+(.*?)\s*Committee\s+Polled\s+(\d+)', rest)
    if not title:
        return None
    positions = {}
    for heading, names, total in re.findall(r'^\s*(AYES|NAYS|NOT VOTING|ABSTAIN|PRESENT|EXCUSED ABSENCE)\s*$(.*?)Total--(\d+)', rest[title.end():], re.S | re.M):
        people = [name for name in re.split(r'\s{2,}|\n', names) if name.strip()]
        if len(people) != int(total):
            raise ValueError(f'{number}: committee poll names do not match its totals')
        positions[GROUPS[heading]] = people
    result = 'Failed' if start[1].strip().startswith('unfavorable') else 'Passed'
    return {'committee': clean(title[1]), 'result': result, 'polled': int(title[2]), 'positions': positions}


def find_poll(url, number):
    """The history can link a poll to the day after the Journal that prints it."""
    day = datetime.strptime(re.search(r'/(\d{8})\.htm', url)[1], '%Y%m%d')
    for back in range(5):
        tried = re.sub(r'/\d{8}\.htm', f'/{day - timedelta(days=back):%Y%m%d}.htm', url)
        try:
            found = poll(get(tried).decode('utf-8', 'replace'), number)
        except subprocess.CalledProcessError:
            continue
        if found:
            return found, tried
    return None, url


def kind(motion, action):
    """Say what the vote decided. The bill history separates the first floor vote from final passage."""
    text = motion.lower()
    action = action.lower()
    if re.search(r'\bamendments?\b', text) and not re.search(r'concur|senate amendment|house amendment', text):
        return 'amendment'
    if 'veto' in text or 'veto' in action:
        return 'veto'
    if re.search(r'concur|conference report', text) and 'table' not in text:
        return 'agree'
    if re.search(r'passage|(2nd|3rd|second|third) reading|adopt.*resolution', text):
        if '3rd' in text or 'third' in text or action.startswith('read third'):
            return 'passage'
        if '2nd' in text or 'second' in text or action.startswith('read second'):
            return 'first'
        return 'floor'
    return 'procedural'


def headline(vote):
    chamber, passed = vote['chamber'], vote['result'].lower().startswith(('passed', 'adopted', 'agreed', 'sustained', 'overridden'))
    motion = vote['motion']
    if vote['kind'] == 'committee':
        return f'Senate {vote["committee"]} {"approved it" if passed else "voted it down"}'
    if vote['kind'] == 'passage':
        return f'{chamber} passed it' if passed else f'{chamber} voted it down'
    if vote['kind'] == 'first':
        return f'{chamber} approved it once, with one vote to go' if passed else f'{chamber} voted against moving it forward'
    if vote['kind'] == 'floor':
        return f'{chamber} approved it' if passed else f'{chamber} voted it down'
    if vote['kind'] == 'agree':
        if 'conference' in motion.lower():
            return f'{chamber} {"accepted" if passed else "rejected"} the compromise version'
        return f'{chamber} {"accepted" if passed else "rejected"} the {OTHER[chamber]}’s changes'
    if vote['kind'] == 'amendment':
        number = re.search(r'amendment\s+(?:number\s+)?(\w*\d\w*)', motion, re.I)
        which = f'amendment {number[1]}' if number else 'an amendment'
        if re.match(r'to (take up|consider)', motion, re.I):
            return f'{chamber} {"agreed" if passed else "refused"} to consider {which}'
        if re.match(r'(to )?table', motion, re.I):
            return f'{chamber} {"set aside" if passed else "refused to set aside"} {which}'
        return f'{chamber} {"adopted" if passed else "rejected"} {which}'
    if vote['kind'] == 'veto':
        return f'{chamber} vote on the veto'
    return f'{chamber} vote on a motion'


def meaning(vote):
    motion = vote['motion']
    if vote['kind'] == 'amendment' and re.match(r'(to )?table', motion, re.I):
        return 'A yes vote was to set the amendment aside.'
    if vote['kind'] in ('procedural', 'veto', 'floor'):
        unclear = ' It doesn’t say what the motion was about.' if motion.lower() in ('to adopt', 'to lay on the table') else ''
        return f'The official record calls it “{motion}” and lists the result as “{vote["result"]}.”{unclear}'
    return ''


def named(positions, members, names):
    """Swap printed names for member ids, and remember how to show each one."""
    found = {}
    for group, people in positions.items():
        found[group] = []
        for person in people:
            key = match(person, members)
            if key:
                member = next(member for member in members if member['id'] == key)
                names[key] = {'name': member['n'], 'href': f'{"house" if member["c"] == "H" else "senate"}-{member["d"]}'}
            else:
                key = person.strip()
                names[key] = {'name': key}
            found[group].append(key)
    return found


def record_text(key):
    pdf = get(f'{SITE}/votehistory.php?KEY={key}')
    return subprocess.run(['pdftotext', '-layout', '-', '-'], input=pdf, check=True, capture_output=True).stdout.decode('utf-8', 'replace')


def chamber_page(chamber, session):
    return get(f'{SITE}/votehistory.php?chamber={chamber}&session={session}').decode('utf-8', 'replace')


def refresh(record, bills, members, session=127):
    """Add new votes and re-read any the state has corrected. Unchanged votes are kept as they are."""
    old = {vote['id']: vote for vote in record.get('votes', [])}
    names = dict(record.get('names', {}))
    votes = {}
    for letter, chamber in (('H', 'House'), ('S', 'Senate')):
        page = chamber_page(letter, session)
        if 'Vote History' not in page:
            raise ValueError(f'the {chamber} vote history did not load')
        rows = {key: row for key, row in listing(page).items() if row['bill'] in bills}
        if not listing(page) and 'found none' not in page:
            raise ValueError(f'the {chamber} vote history has a new layout')
        own = [member for member in members if member['c'] == letter]
        for key, row in rows.items():
            action = bills[row['bill']].roll_calls.get(key, '')
            previous = old.get(key)
            if previous and all(previous[field] == row[field] for field in ('bill', 'time', 'counts', 'result')) and previous['listed'] == row['motion']:
                vote = dict(previous)
            else:
                try:
                    read = roll_call(record_text(key), own)
                    if read['chamber'] != chamber:
                        raise ValueError(f'it belongs to the {read["chamber"]}')
                except (ValueError, StopIteration, subprocess.CalledProcessError) as problem:
                    print(f'::warning::{row["bill"]}: could not read vote {key}: {problem}')
                    if previous:
                        votes[key] = previous
                    continue
                found = named(read['positions'], own, names)
                vote = {'id': key, 'bill': row['bill'], 'chamber': chamber, 'number': read['number'], 'time': row['time'],
                        'motion': read['motion'].split(' Amendment number')[0], 'listed': row['motion'], 'result': row['result'],
                        'counts': row['counts'], 'positions': found, 'url': f'{SITE}/votehistory.php?KEY={key}'}
            unnamed = sum(vote['counts']) - sum(map(len, vote['positions'].values()))
            vote['unnamed'] = max(unnamed, 0)
            vote['kind'] = kind(vote['motion'], action)
            votes[key] = vote
    senate = [member for member in members if member['c'] == 'S']
    for number, bill in bills.items():
        for day, url in bill.polls:
            key = f'poll-{number}-{day}'
            if key in old:
                votes[key] = old[key]
                continue
            try:
                found, url = find_poll(url, number)
            except ValueError as problem:
                print(f'::warning::{problem}')
                continue
            if not found:
                print(f'::warning::{number}: no committee poll was found in {url}')
                continue
            positions = named(found['positions'], senate, names)
            votes[key] = {'id': key, 'bill': number, 'chamber': 'Senate', 'committee': found['committee'],
                          'time': str(datetime.strptime(re.search(r'/(\d{8})\.htm', url)[1], '%Y%m%d').date()),
                          'motion': 'Committee poll', 'result': found['result'], 'positions': positions, 'kind': 'committee', 'url': url,
                          'unnamed': max(found['polled'] - sum(map(len, positions.values())), 0)}
    return finish(votes.values(), names)


def finish(votes, names):
    votes = sorted(votes, key=lambda vote: (vote['time'], vote['id']), reverse=True)
    for vote in votes:
        vote['label'], vote['headline'], vote['meaning'] = LABELS[vote['kind']], headline(vote), meaning(vote)
        vote['tally'] = f'{len(vote["positions"].get("yes", []))}–{len(vote["positions"].get("no", []))}'
    used = {key for vote in votes for people in vote['positions'].values() for key in people}
    return {'votes': votes, 'names': {key: names[key] for key in sorted(used)}}


def day_of(vote):
    return datetime.fromisoformat(vote['time']).date()


def section(number, bill, record, page='legislators.html', who='lawmakers'):
    """Show a bill's votes on its page."""
    rows = []
    names = record['names']
    for vote in record['votes']:
        if vote['bill'] != number:
            continue
        day = day_of(vote)
        groups = ''
        for group, label in POSITIONS.items():
            people = vote['positions'].get(group)
            if not people:
                continue
            shown = ', '.join(
                f'<a href="../{page}?m={names[key]["href"]}">{html.escape(names[key]["name"])}</a>' if names[key].get('href') else html.escape(names[key]['name'])
                for key in people)
            groups += f'<h3>{label} <span>{len(people)}</span></h3><p>{shown}</p>'
        if vote['unnamed']:
            groups += f'<h3>Unknown <span>{vote["unnamed"]}</span></h3><p>The record counts these members but doesn’t name them.</p>'
        note = f'<p>{html.escape(vote["meaning"])}</p>' if vote['meaning'] else ''
        rows.append(f'<details class="vote"><summary><strong>{html.escape(vote["headline"])}, {vote["tally"]}</strong>'
                    f'<small>{vote["label"]} · {day:%B} {day.day}, {day.year}</small></summary>'
                    f'<div>{note}{groups}<p><a href="{html.escape(vote["url"], quote=True)}">Official record</a></p></div></details>')
    polled = {f'Senate {vote["committee"]}' for vote in record['votes'] if vote['bill'] == number and vote['kind'] == 'committee'}
    missing = [name for _, name in bill.reports if name not in polled]
    gap = ''
    if missing:
        gap = f'<p class="quiet">{html.escape(" and ".join(dict.fromkeys(missing)))} approved it, but the state doesn’t post how each committee member voted.</p>'
    if not rows and not gap:
        rows = ['<p class="quiet">No recorded votes yet.</p>']
    return f'<section class="votes" id="votes"><h2>How {who} voted</h2>{"".join(rows)}{gap}</section>'
