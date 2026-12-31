import re
from datetime import date
from pathlib import Path
from xml.etree import ElementTree as ET

from hearings import Hearing
from publication import ATOM, calendar_file, feeds, parse_chairs, participation
from update import Bill, home_row, news, write_generated

DAY = date(2027, 3, 15)
ROOT = Path(__file__).resolve().parent.parent


def hearing(time):
    return Hearing(date(2027, 3, 17), time, 'Blatt Room 512', 'Judiciary', 'https://example.org/agenda.pdf')


def test_chair_uses_official_name_and_phone_or_falls_back():
    cells = ['<a HREF="#jud">Judiciary</a>', '<a HREF="/member.php">Chair &amp; Co</a>', '(803) 555-0123', '512']
    page = ''.join(f'<div style="float:left; padding: 0;">{cell}</div>' for cell in cells)
    chairs = {'H': parse_chairs(page, 'H')}
    assert chairs['H']['judiciary'][:3] == ('Chair & Co', '(803) 555-0123', '512')
    bill = Bill('H1', 'General Bill', [(DAY, 'House', 'Referred to Committee on Judiciary')])
    assert 'tel:+18035550123' in participation(bill, hearing('Noon'), chairs)
    assert 'Chair &amp; Co' in participation(bill, None, chairs)
    assert 'committee?chamber=H' in participation(bill, None, {})
    assert 'tel:' not in participation(bill, None, {})
    bill.read(DAY, 'House', 'Read third time and sent to Senate')
    assert '../affects.html' in participation(bill, None, chairs)
    bill.read(DAY, '', 'Signed By Governor')
    assert participation(bill, None, chairs) == ''


def test_calendar_uses_local_clock_time_and_relative_time_is_all_day(tmp_path):
    timed = calendar_file('H1', hearing('10:30 a.m.'), DAY)
    relative = calendar_file('H2', hearing('1.5 hours after adjournment of the House'), DAY)
    assert b'DTSTART;TZID=America/New_York:20270317T103000\r\n' in timed
    assert b'BEGIN:VTIMEZONE' in timed
    assert b'DTSTART;VALUE=DATE:20270317\r\nDTEND;VALUE=DATE:20270318' in relative
    assert b'1.5 hours after adjournment of the House' in relative
    write_generated(tmp_path, '.ics', {'H1': timed, 'H2': relative})
    write_generated(tmp_path, '.ics', {'H2': relative})
    assert sorted(path.name for path in tmp_path.iterdir()) == ['H2.ics']


def test_feed_entry_ids_are_stable_across_runs_and_feeds():
    bills = {'H1': Bill('H1', 'General Bill', [(DAY, 'House', 'Committee report: Favorable Judiciary')])}
    names = {'H1': 'A bill'}
    spots = {'H1': hearing('10 am')}
    notices = {'H1': {'updated': str(DAY)}}
    found = {'H2': {'day': str(DAY), 'title': 'New & unreviewed'}}
    topics = {'topic-1': ('Topic', ['H1'])}
    first = feeds(bills, names, topics, spots, found, notices, str(DAY))
    second = feeds(bills, names, topics, spots, found, notices, '2027-03-19')
    assert first == second
    ns = {'a': ATOM}

    def ids(key):
        root = ET.fromstring(first[key])
        assert root.findtext('a:updated', namespaces=ns) == f'{DAY}T00:00:00Z'
        return {node.text for node in root.findall('a:entry/a:id', ns)}

    assert len(ids('all')) == 3
    assert ids('topic-1') == ids('H1')
    assert ids('H1') | ids('H2') == ids('all')


def test_companion_source_preserves_both_rows_and_marks_amendment():
    text = (ROOT / 'index.html').read_text()
    for first, second in [('H3625', 'S199'), ('H3571', 'S203')]:
        pair = next(match for match in re.findall(r'<li class="companion-set">.*?</ul>', text, re.S)
                    if f'bills/{first}.html' in match)
        assert f'bills/{second}.html' in pair
        first_row = re.search(r'<li class="bill".*?</li>', pair, re.S)[0]
        assert 'data-amended="true"' not in first_row
        status = Bill(first, 'General Bill', [(DAY, 'House', 'Committee Amendment Adopted')])
        assert 'data-amended="true"' in home_row(first_row, status)
        assert 'data-status="House amended it"' in home_row(first_row, status)


def test_week_prioritizes_hearings_and_caps_preview():
    bills = {'H1': Bill('H1', 'General Bill', [(DAY, 'House', 'Committee report: Favorable Judiciary')])}
    text = news(bills, {'H1': 'A bill'}, DAY, {'H1': hearing('10 am')}, {'H2': 'Second', 'H3': 'Third'})
    front, rest = text.split('<details')
    assert front.count('<li>') == 3
    assert front.index('Hearing') < front.index('approved it') < front.index('New AI bill')
    assert 'See all' in rest and 'Third' in rest
