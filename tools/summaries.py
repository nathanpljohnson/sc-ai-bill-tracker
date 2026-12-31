"""Keep reviewed wording in sync wherever a bill is described.

tools/reviews.json holds what a person has checked for each bill:
  covers, exempt   who the bill covers, and at most two exemptions
  amendments       [{"date", "version", "changes"}], newest last
  text             the wording for the newest reviewed amendment: what, preview, short, miss,
                   lines (one per person on "How does this affect me?", or null to drop it) and, if needed, title
New wording is only used once its version is on the official site.
"""
import html
import json
import re
from datetime import date

from hearings import SITE

SESSION = 'sess127_2027-2028'
NEEDED = ('what', 'preview', 'short', 'miss', 'lines')
FULL = r'<!-- {0}:start -->.*?<!-- {0}:end -->'


def label(number):
    return f'{number[0]}.{number[1:]}'


def full(day):
    return f'{day:%B} {day.day}, {day.year}'


def lower(markup):
    text = html.unescape(re.sub(r'<[^>]+>', '', markup))
    return html.escape(re.sub(r'\s+', ' ', text).strip().lower())


def version_link(number, version):
    return f'{SITE}/{SESSION}/prever/{number[1:]}_{version}.htm'


def version_day(version):
    return date(int(version[:4]), int(version[4:6]), int(version[6:8]))


class Review:
    """What has been checked for one bill, compared with the official versions."""

    def __init__(self, number, bill, entry, versions, people):
        self.number, self.entry, self.amended = number, entry, bill.amended
        self.covers, self.exempt = entry.get('covers', ''), entry.get('exempt', [])
        if len(self.exempt) > 2:
            raise ValueError(f'{number}: list at most two exemptions')
        posted = [item for item in entry.get('amendments', []) if item['version'] in versions]
        for item in entry.get('amendments', []):
            if item not in posted:
                print(f'::warning::{number}: version {item["version"]} is not on the official site, so its wording is not used')
        text = entry.get('text') or {}
        affected = {person['id'] for person in people for line in person['lines'] if number in line['bills']}
        missing = [key for key in NEEDED if key not in text] + [f'lines.{key}' for key in sorted(affected - set(text.get('lines', {})))]
        if posted and missing:
            print(f'::warning::{number}: the amendment review still needs {", ".join(missing)}')
            posted = []
        self.amendments = posted
        self.text = text if posted else None
        # A first amendment is only described once the text of the amended bill is posted.
        self.newest = next((name for name in reversed(versions) if bill.amended and version_day(name) >= bill.amended), None)
        done = posted and date.fromisoformat(posted[-1]['date']) >= bill.amended and self.newest == posted[-1]['version'] if bill.amended else None
        self.state = '' if not bill.amended else 'reviewed' if done else 'pending'

    def note(self, partner=None):
        if self.state == 'pending':
            covered = (f'The description below covers the {full(date.fromisoformat(self.amendments[-1]["date"]))} version.' if self.amendments
                       else 'The description below covers the bill as filed.')
            link = (f'<a href="{version_link(self.number, self.newest)}">Read the amended version</a>' if self.newest
                    else 'The amended text isn’t posted yet.')
            return f'<p class="amended"><b>Amended {full(self.amended)}. We haven’t reviewed what changed yet.</b> {covered} {link}</p>'
        if partner and partner.state and not self.state:
            return (f'<p class="amended"><a href="{partner.number}.html">{label(partner.number)}</a> was amended {full(partner.amended)}. '
                    'This bill wasn’t, so the two no longer match.</p>')
        return ''

    def changes(self):
        shown = ''
        for item in reversed(self.amendments):
            points = ''.join(f'<li>{html.escape(point)}</li>' for point in item['changes'])
            shown += (f'<h3>{full(date.fromisoformat(item["date"]))}</h3><ul>{points}</ul>'
                      f'<p><a href="{version_link(self.number, item["version"])}">Read this version</a></p>')
        return f'<section class="changes"><h2>What changed</h2>{shown}</section>' if shown else ''

    def coverage(self):
        if not self.covers:
            return ''
        exempt = ''
        if self.exempt:
            items = ''.join(f'<dd>{html.escape(item)}</dd>' for item in self.exempt)
            exempt = f'<div><dt>{"Exemption" if len(self.exempt) == 1 else "Exemptions"}</dt>{items}</div>'
        return f'<dl class="covers"><div><dt>Who it covers</dt><dd>{html.escape(self.covers)}</dd></div>{exempt}</dl>'


def region(text, name, content):
    text, count = re.subn(FULL.format(name), lambda _: f'<!-- {name}:start -->{content}<!-- {name}:end -->', text, flags=re.S)
    if count != 1:
        raise ValueError(f'expected one {name} section, found {count}')
    return text


def page_words(page):
    """The description and side notes on a bill page."""
    what = re.search(r'<p class="what"[^>]*>(.*?)</p>', page, re.S)[1]
    miss = re.search(r'<section class="miss"><h2>Easy to miss</h2><ul>(.*?)</ul></section>', page, re.S)
    return what, re.findall(r'<li>(.*?)</li>', miss[1], re.S) if miss else []


def sync_page(page, review, partner=None):
    if review.text:
        what, miss = html.escape(review.text['what'], quote=False), review.text['miss']
        read = version_day(review.amendments[-1]['version'])
        page = re.sub(r'<p class="what" data-read="[\d-]+">.*?</p>', lambda _: f'<p class="what" data-read="{read}">{what}</p>', page, count=1, flags=re.S)
        items = ''.join(f'<li>{html.escape(item, quote=False)}</li>' for item in miss)
        section = f'<section class="miss"><h2>Easy to miss</h2><ul>{items}</ul></section>' if items else ''
        page = re.sub(r'<section class="miss">.*?</section>', lambda _: section, page, count=1, flags=re.S)
        first = html.escape(re.split(r'(?<=[.!?]) ', review.text['what'])[0])
        page = re.sub(r'(<meta (?:name="description"|property="og:description") content=")[^"]*', lambda found: found[1] + first, page)
    page = re.sub(r'<p class="amended">.*?</p>(?=<p class="what")', '', page, flags=re.S)
    page = page.replace('<p class="what"', review.note(partner) + '<p class="what"', 1)
    page = region(page, 'covers', review.coverage())
    return region(page, 'changes', review.changes())


def sync_row(row, review, page, shared):
    """Update one bill on the home page. An amended companion gets its own wording."""
    row = re.sub(r' data-review="[^"]*"', '', row).replace('<li class="bill"', f'<li class="bill" data-review="{review.state}"', 1)
    if not review.text:
        return row
    text = review.text
    old = {name: re.search(rf'<p class="bill-{name}">(.*?)</p>', row, re.S) or re.search(rf'<p class="bill-{name}">(.*?)</p>', shared, re.S)
           for name in ('preview', 'short')}
    what, miss = page_words(page)
    query = re.search(r'data-q="([^"]*)"', row)[1]
    swaps = [(lower(old['preview'][1]), lower(html.escape(text['preview']))), (lower(what), lower(html.escape(text['what'])))]
    swaps.append((' '.join(map(lower, miss)), ' '.join(lower(html.escape(item)) for item in text['miss'])))
    for before, after in swaps:
        if before and before != after:
            if before not in query:
                raise ValueError(f'{review.number}: search text is missing the old wording')
            query = query.replace(before, after, 1)
    row = re.sub(r'data-q="[^"]*"', lambda _: f'data-q="{query}"', row, count=1)
    row = re.sub(r'\s*<p class="bill-preview">.*?</p>\s*<p class="bill-short">.*?</p>', '', row, flags=re.S)
    words = f'<p class="bill-preview">{html.escape(text["preview"], quote=False)}</p><p class="bill-short">{html.escape(text["short"], quote=False)}</p>'
    row = re.sub(r'(<div class="bill-intro">.*?</h[45]>)', lambda found: f'{found[1]}\n        {words}', row, count=1, flags=re.S)
    if text.get('title'):
        title = html.escape(text['title'])
        row = re.sub(r' data-title="[^"]*"', '', row).replace('<li class="bill"', f'<li class="bill" data-title="{title}"', 1)
        row = re.sub(r'(<span class="num">[^<]*</span> )[^<]*', lambda found: found[1] + title, row, count=1)
    return row


def sync_home(text, reviews, pages):
    def one(shared):
        return lambda found: sync_row(found[0], reviews[number_of(found[0])], pages[number_of(found[0])], shared)

    def pair(found):
        proposal = re.search(r'<div class="companion-proposal">.*?</div>', found[0], re.S)[0]
        return re.sub(r'<li class="bill".*?</li>', one(proposal), found[0], flags=re.S)

    parts = re.split(r'(<li class="companion-set">.*?</ul>\s*</li>)', text, flags=re.S)
    return ''.join(pair(re.match(r'(.*)', part, re.S)) if part.startswith('<li class="companion-set">')
                   else re.sub(r'<li class="bill".*?</li>', one(''), part, flags=re.S) for part in parts)


def number_of(row):
    return re.search(r'href="bills/(\w+)\.html"', row)[1]


def partners(home):
    found = {}
    for block in re.findall(r'<li class="companion-set">.*?</ul>\s*</li>', home, re.S):
        first, second = re.findall(r'<h5><a href="bills/(\w+)\.html"', block)
        found[first], found[second] = second, first
    return found


def sync_people(people, reviews):
    """Give an amended bill its own line, so a companion's line stays accurate."""
    for person in people:
        lines = []
        for line in person['lines']:
            kept = []
            for number in line['bills']:
                review = reviews.get(number)
                if review and review.text:
                    words = review.text['lines'][person['id']]
                    if words:
                        lines.append({'bills': [number], 'text': words})
                else:
                    kept.append(number)
            if kept:
                lines.append({'bills': kept, 'text': line['text']})
        person['lines'] = lines
    return people


def load(path, default):
    return json.loads(path.read_text()) if path.exists() else default
