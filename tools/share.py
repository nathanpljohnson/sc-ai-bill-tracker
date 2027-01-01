import html
import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from greenville import NAMES

ROOT = Path(__file__).resolve().parent.parent
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
SITE = 'https://nathanpljohnson.github.io/sc-ai-bill-tracker'

PAGE = '''<!doctype html><meta charset="utf-8"><style>
body {{ box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between; width: 1200px; height: 630px; margin: 0; padding: 72px 76px 64px; background: #fff; color: #1d1d1f; font-family: system-ui; }}
h1 {{ margin: 0; font-size: 88px; font-weight: 600; letter-spacing: -.03em; line-height: 1.07; text-wrap: balance; }}
h1 span {{ display: block; color: {color}; }}
p {{ display: flex; justify-content: space-between; margin: 0; color: #6e6e73; font-size: 32px; }}
b {{ color: #1d1d1f; font-weight: 600; }}
</style><h1>{opening} <span>{title}</span></h1><p><b>{number}</b> {tracker}</p>'''

colors = dict(re.findall(r"^    '?([^':]+?)'?: \[(?:'[^']+'|null|services\[0\]), '(#\w+)'", (ROOT / 'site.js').read_text(), re.M))
rows = []
for heading, row in re.findall(r'<div class="companion-proposal">\s*<h4>(.*?)</h4>|(<li class="bill".*?</li>)', (ROOT / 'index.html').read_text(), re.S):
    if heading:
        shared = heading
        continue
    topic, stem, label = re.search(r'data-topic="([^"]*)".*?href="bills/(\w+)\.html">(.*?)</a>', row, re.S).groups()
    title = shared if 'version ·' in label else label.split('</span> ')[1]
    rows.append((topic, stem, f'{stem[0]}.{stem[1:]}', 'South Carolina could', title[0].lower() + title[1:] + '.', 'South Carolina AI Bill Tracker', f'bills/{stem}.html'))

LOCAL = {'city': 'The city of Greenville', 'county': 'Greenville County'}
for item in json.loads((ROOT / 'tools/local.json').read_text())['items']:
    name, title = LOCAL[item['place']], html.escape(item['title'])
    settled = item['stage'] in ('Approved', 'In use')
    rows.append((item['topic'], item['id'], item['stage'], f'{name}:' if settled else f'{name} could', title if settled else title[0].lower() + title[1:] + '.',
                 NAMES[item['place']], f'local/{item["id"]}.html'))
rows += [('Data centers', place, '', f'What is {name.removesuffix(" AI Tracker")} doing about', 'AI?', name, f'{place}.html') for place, name in NAMES.items()]
if sys.argv[1:]:
    rows = [row for row in rows if row[1] in sys.argv[1:]]


def draw(row):
    topic, stem, number, opening, title, tracker, where = row
    image = ROOT / 'assets' / 'share' / f'{stem}.png'
    with tempfile.TemporaryDirectory() as folder:
        page = Path(folder) / 'page.html'
        page.write_text(PAGE.format(color=colors[html.unescape(topic)], opening=opening, title=title, number=number, tracker=tracker))
        subprocess.run([CHROME, '--headless', '--hide-scrollbars', f'--user-data-dir={folder}/profile', '--window-size=1200,630',
                        f'--screenshot={image}', page.as_uri()], check=True, capture_output=True, timeout=60)
    path = ROOT / where
    text = re.sub(r'(<meta property="og:image" content=")[^"]*', rf'\g<1>{SITE}/assets/share/{stem}.png', path.read_text())
    path.write_text(text)


(ROOT / 'assets' / 'share').mkdir(exist_ok=True)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(draw, rows))
print(f'Drew {len(rows)} share images')
