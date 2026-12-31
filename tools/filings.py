import re
import subprocess
import time

from hearings import SITE, clean, get

FOLDER = f'{SITE}/sess127_2027-2028'
AI = re.compile(r'\bAI\b|\bA\.I\.|(?i:artificial(ly)? intelligen(ce|t)|machine learning|generative|large language model|deep ?fake|chat ?bot|synthetic media|facial recognition|automated decision|digital(ly)? (replica|altered|generated|manipulated)|autonomous vehicle|driverless|data cent(er|re))')


def plain(page):
    page = re.sub(r'<(script|style|title).*?</\1>', '', page, flags=re.S)
    return clean(re.sub(r'</?(a|span|font|b|i|u|s|strike)\b[^>]*>', '', page)).replace('\u2011', '-')


def official(number):
    try:
        return plain(get(f'{FOLDER}/bills/{number[1:]}.htm').decode('utf-8', 'replace'))
    except subprocess.CalledProcessError:
        return ''


def mentions(text):
    start = max(text.find('VERSIONS OF THIS BILL'), 0)
    return [text[max(found.start() - 90, start):found.end() + 90].strip() for found in AI.finditer(text, start)]


def listed(first):
    empty = 0
    while empty < 3:
        digits = ','.join(map(str, range(first, first + 20)))
        page = get(f'{SITE}/billsearch.php?billnumbers={digits}&session=127&summary=B').decode('utf-8', 'replace')
        found = re.findall(r'font-weight:bold;">\s*([HS])[\s*]+0*(\d+)\s+(?:\(.*?\)\s*)?([\w ]+?),', page)
        yield from ((letter + digits, kind) for letter, digits, kind in found)
        empty = 0 if found else empty + 1
        first += 20
        time.sleep(.5)


# In the first 1,000 bills of 2027–28, every untracked bill with one mention only named AI in passing.
def look(found, tracked):
    todo = list(found['waiting'])
    for letter in 'HS':
        for number, kind in listed(found['checked'][letter] + 1):
            found['checked'][number[0]] = max(found['checked'][number[0]], int(number[1:]))
            if kind in ('General Bill', 'Joint Resolution'):
                todo.append(number)
    found['waiting'] = []
    for number in todo:
        text = official(number)
        if 'enacted by the General Assembly' not in text:
            found['waiting'].append(number)
        elif count := len(mentions(text)):
            name = re.search(r'Summary: (.*?) HISTORY OF', text)
            found['new' if count > 1 else 'maybe'][number] = name[1] if name else 'No short title yet'
        time.sleep(.5)
    for group in ('new', 'maybe'):
        found[group] = {number: name for number, name in found[group].items() if number not in tracked}
    return found
