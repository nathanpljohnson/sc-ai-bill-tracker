import difflib
import json
import re
import subprocess
from datetime import date
from pathlib import Path

import greenville
from filings import FOLDER, mentions, official, plain
from hearings import SITE, get
from local import COUNTY

ROOT = Path(__file__).resolve().parent.parent


def sentences(text):
    text = re.sub(r'This web page was last updated.*', '', text[max(text.find('enacted by'), 0):])
    return [part.strip() for part in re.split(r'(?<=[.;:])\s+(?=[A-Z("“])', text) if len(part) > 12]


def changes(old, new):
    key = lambda part: re.sub(r'\d+-\d+-\d+|\b(article|chapter|section)\b|\W', '', part, flags=re.I).lower()
    before, after = sentences(old), sentences(new)
    lines = []
    for kind, a, b, c, d in difflib.SequenceMatcher(None, list(map(key, before)), list(map(key, after)), False).get_opcodes():
        if kind != 'equal':
            lines += [f'- Removed: {part}' for part in before[a:b]] + [f'- Added: {part}' for part in after[c:d]]
    return lines


def versions(number, session=FOLDER):
    page = get(f'{session}/bills/{number[1:]}.htm').decode('utf-8', 'replace')
    return sorted(set(re.findall(rf'prever/{number[1:]}_(\d{{8}}\w*)\.htm', page)))


def amended_note(number, read, session=FOLDER):
    dates = versions(number, session)
    text = lambda name: plain(get(f'{session}/prever/{number[1:]}_{name}.htm').decode('utf-8', 'replace'))
    earlier = [name for name in dates if name[:8] <= read.replace('-', '')] or dates[:1]
    lines = changes(text(earlier[-1]), text(dates[-1]))
    shown, size = [], 0
    for line in lines:
        size += len(line)
        if size > 50000:
            shown.append(f'- {len(lines) - len(shown)} more changes are in the full text.')
            break
        shown.append(line)
    return '\n'.join(shown)


def waiting():
    found = json.loads((ROOT / 'tools/found.json').read_text())
    for number, name in (found['new'] | found['maybe']).items():
        sure = number in found['new']
        label = f'{number[0]}.{number[1:]}'
        yield f'{"New AI bill:" if sure else "Is this an AI bill?"} {label} {name}', lambda number=number, sure=sure: (
            f'{"The site lists it as not summarized yet." if sure else "It mentions AI once, so the site doesn’t list it."}\n\nOfficial text: {FOLDER}/bills/{number[1:]}.htm\n\nWhere it mentions AI:\n'
            + '\n'.join(f'- …{line}…' for line in mentions(official(number))[:8])
            + (f'\n\nTo add it, write its page. To drop it, delete {number} from `tools/found.json`.' if sure else '\n\nTo add it, write its page. Otherwise, close this.'))
    for path in sorted((ROOT / 'bills').glob('*.html')):
        page, number = path.read_text(), path.stem
        if note := re.search(r'<p class="amended"><b>Amended (.*?)\. We haven’t', page):
            read, summary = re.search(r'<p class="what" data-read="([\d-]+)">(.*?)</p>', page, re.S).groups()
            if versions(number)[-1][:8] <= read.replace('-', ''):
                continue
            yield f'{number[0]}.{number[1:]} was amended {note[1]}: check the summary', lambda number=number, read=read, summary=summary: (
                f'Our summary:\n> {plain(summary)}\n\nWhat changed in the bill:\n{amended_note(number, read)}\n\n'
                f'Official page: {SITE}/billsearch.php?billnumbers={number[1:]}&session=127&summary=B\n\n'
                f'After reading the new version, add it to `{number}` in `tools/reviews.json`: the date, the version (`{versions(number)[-1]}`), what changed in plain English, and the new wording. '
                'The next update puts that wording on every page and clears the note.')


    nearby = json.loads((ROOT / 'tools/local.json').read_text())
    if year := nearby.get('county_gap'):
        yield f'Greenville County’s {year} agendas are missing', lambda: (
            f'The site reads {COUNTY}, which has no {year} council folder. The county said it was moving to https://public.govinity.com/portal/greenvillecounty, '
            'so `tools/local.py` may need to read that instead. The Greenville page says recent county items may be missing until this is fixed.')
    for item in nearby['items']:
        if day := greenville.overdue(item, date.today()):
            yield f'Add what happened on {day}: {item["title"]}', lambda item=item: (
                f'The Greenville page says: {item["next"]}\n\nThat date has passed, and the page now tells readers the result is missing.\n\n'
                f'Check the record, then update `{item["id"]}` in `tools/local.json`: its stage, next step, history and votes.')
    for item in nearby['new']:
        yield f'New Greenville mention: {item["meeting"]} {item["sort"]}, {item["day"]}', lambda item=item: (
            f'It mentions {", ".join(item["words"])}.\n\nOfficial record: {item["link"]}\n\n'
            'If it matters, add an item to `tools/local.json` that links to it. If not, add the link to `dismissed` with the reason.')


def main():
    gh = lambda *args: subprocess.run(['gh', *args], check=True, capture_output=True, text=True).stdout
    owner = gh('repo', 'view', '--json', 'owner', '-q', '.owner.login').strip()
    known = {issue['title'] for issue in json.loads(gh('issue', 'list', '--state', 'all', '--limit', '1000', '--json', 'title'))}
    for title, body in waiting():
        if title not in known:
            gh('issue', 'create', '--title', title, '--body', body(), '--assignee', owner)
            print('Opened:', title)


if __name__ == '__main__':
    main()
