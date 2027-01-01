import json
import re
from datetime import date
from pathlib import Path

import pytest

import greenville
import local
import votes
from summaries import Review, partners, sync_home, sync_page, sync_people
from update import PLAIN, Bill, plain

ROOT = Path(__file__).resolve().parent.parent
DAY = date(2027, 3, 11)
MEMBERS = [{'id': '1', 'c': 'H', 'd': 1, 'n': 'Ann B. "Annie" Test'}, {'id': '2', 'c': 'H', 'd': 2, 'n': 'Carl D. Test, Jr.'},
           {'id': '3', 'c': 'H', 'd': 3, 'n': 'JA Sample'}]
RECORD = '''                 House Roll Call Vote Number 5
                    Session: 127 (2027-2028)
                      03/11/2027 01:00 pm

              Table Amendment 2 Amendment number 2
                       RESULT: Passed
          Yeas: 2; Nays: 1; Excused Absence: 1; Abstain: 1; Not Voting: 1

H 0001      Placeholder

YEAS - 2
     Test, Ann B.                 Test, Carl D., Jr.
NAYS - 1
     Sample, JA
                    Page 1 of 1
EXCUSED ABSENCE - 1
     Former, Dee
ABSTAIN - 1
     Test, Eve
NOT VOTING - 1
     Other, F. Gale, III
'''


def test_roll_call_keeps_every_position_apart():
    found = votes.roll_call(RECORD, MEMBERS)
    assert found['motion'] == 'Table Amendment 2 Amendment number 2'
    assert found['positions'] == {'yes': ['Test, Ann B.', 'Test, Carl D., Jr.'], 'no': ['Sample, JA'], 'absent': ['Former, Dee'],
                                  'abstained': ['Test, Eve'], 'not voting': ['Other, F. Gale, III']}
    with pytest.raises(ValueError, match='counts 3'):
        votes.roll_call(RECORD.replace('YEAS - 2', 'YEAS - 3'), MEMBERS)
    with pytest.raises(ValueError, match='new vote heading'):
        votes.roll_call(RECORD.replace('ABSTAIN - 1', 'PAIRED - 1'), MEMBERS)


def test_names_only_match_the_same_person():
    assert votes.match('Test, Ann B.', MEMBERS) == '1' and votes.match('Test, Carl D., Jr.', MEMBERS) == '2'
    assert votes.match('Sample, JA', MEMBERS) == '3' and votes.match('Sample', MEMBERS) == '3'
    assert votes.match('Test', MEMBERS) is None
    assert votes.match('Test, Amy', MEMBERS) is None


@pytest.mark.parametrize('motion, action, expected', [
    ('Passage of Bill', 'Read second time', 'first'),
    ('Passage of Bill', 'Read third time and sent to Senate', 'passage'),
    ('Passage of Bill', '', 'floor'),
    ('3rd Reading', '', 'passage'),
    ('Table Amendment 2', 'Read second time', 'amendment'),
    ('Concur in Senate Amendments', '', 'agree'),
    ('to adopt the conference report', '', 'agree'),
    ('Table Motion to Recommit', '', 'procedural'),
    ('to grant free conference powers', '', 'procedural'),
    ('Override Veto', '', 'veto'),
])
def test_final_passage_is_not_confused_with_other_votes(motion, action, expected):
    assert votes.kind(motion, action) == expected


def test_history_ties_a_roll_call_to_its_action_and_finds_committee_polls():
    bill = Bill('H1', 'General Bill', [])
    link = 'Roll call <a href="/votehistory.php?KEY=9">Yeas-2 Nays-1</a>'
    journal = '(<a href="/sess127_2027-2028/sj27/20270311.htm#p8">Senate Journal-page 8</a>)'
    bill.link([(DAY, 'House', 'Read second time', ''), (DAY, 'House', 'Roll call Yeas-2 Nays-1', link),
               (DAY, 'Senate', 'Polled out of committee Judiciary', journal), (DAY, 'Senate', 'Committee report: Favorable with amendment Judiciary', '')])
    assert bill.roll_calls == {'9': 'Read second time'}
    assert bill.polls == [(DAY, 'https://www.scstatehouse.gov/sess127_2027-2028/sj27/20270311.htm')]
    assert bill.reports == [(DAY, 'Senate Judiciary')]


def test_committee_poll_reads_only_its_own_bill():
    block = 'Senator ONE from the Committee on Judiciary polled out {} favorable:\n<p>\n<b>Poll of the Judiciary Committee<br>\nPolled 2; Ayes 1; Nays 1</b>\n<b>AYES</b>\n<pre>{}</pre>\n<b>Total-</b>-1\n<b>NAYS</b>\n<pre>{}</pre>\n<b>Total--1</b>\n<p>\n'
    page = block.format('H. 1', 'Alpha', 'Beta') + block.format('H. 12', 'Gamma', 'Delta')
    assert votes.poll(page, 'H1')['positions'] == {'yes': ['Alpha'], 'no': ['Beta']}
    assert votes.poll(page, 'H12')['positions'] == {'yes': ['Gamma'], 'no': ['Delta']}
    assert votes.poll(page, 'H2') is None


def test_every_move_has_a_plain_sentence():
    source = (ROOT / 'tools/update.py').read_text()
    assert len(PLAIN) >= 20
    assert plain('passed the House', '') == 'House passed it'
    assert plain('went back to House Judiciary', '') == 'House sent it back to Judiciary'
    assert plain('was set aside by the Senate', 'Tabled') == 'Senate tabled it'
    for quoted in re.findall(r"return f?'(\w[^']*)'", source[source.index('def read('):source.index('def link(')]):
        plain(re.sub(r'\{OTHER\[chamber\]\}|\{chamber\}', 'House', quoted).replace('{committee}', 'House Judiciary').replace('{found[2].strip()}', 'Judiciary'), 'Tabled')


def amended(number='H3571'):
    return Bill(number, 'General Bill', [(DAY, 'House', 'Referred to Committee on Judiciary'), (DAY, 'House', 'Committee Amendment Adopted')])


def words(people, number):
    lines = {person['id']: 'New line.' for person in people for line in person['lines'] if number in line['bills']}
    return {'what': 'New first sentence. More.', 'preview': 'New preview.', 'short': 'New short.', 'miss': ['New note.'], 'lines': lines}


def test_an_amendment_is_flagged_until_its_exact_version_is_reviewed():
    people = json.loads((ROOT / 'data/people.json').read_text())
    entry = {'amendments': [{'date': '2027-03-11', 'version': '20270311', 'changes': ['Changed.']}], 'text': words(people, 'H3571')}
    state = lambda entry, versions: Review('H3571', amended(), entry, versions, people).state
    assert state({}, ['20261210', '20270311']) == 'pending'
    assert state(entry, ['20261210', '20270311']) == 'reviewed'
    assert state(entry, ['20261210']) == 'pending'
    assert state(entry, ['20261210', '20270311', '20270318']) == 'pending'
    assert state({**entry, 'text': {**entry['text'], 'lines': {}}}, ['20270311']) == 'pending'
    assert 'We haven’t reviewed what changed yet' in Review('H3571', amended(), {}, ['20270311'], people).note()


def test_reviewed_wording_reaches_every_page_and_leaves_the_companion_alone():
    people = json.loads((ROOT / 'data/people.json').read_text())
    home = (ROOT / 'index.html').read_text()
    pages = {path.stem: path.read_text() for path in (ROOT / 'bills').glob('*.html')}
    entry = {'amendments': [{'date': '2027-03-11', 'version': '20270311', 'changes': ['Changed.']}], 'text': words(people, 'H3571')}
    reviews = {number: Review(number, amended(number) if number == 'H3571' else Bill(number, 'General Bill', []),
                              entry if number == 'H3571' else {}, ['20270311'] if number == 'H3571' else [], people) for number in pages}
    assert partners(home)['S203'] == 'H3571'
    page = sync_page(pages['H3571'], reviews['H3571'])
    assert page.count('New first sentence.') == 3 and 'data-read="2027-03-11"' in page and 'prever/3571_20270311.htm' in page
    other = sync_page(pages['S203'], reviews['S203'], reviews['H3571'])
    assert 'the two no longer match' in other and 'New first sentence' not in other
    first = sync_home(home, reviews, pages)
    rows = {re.search(r'bills/(\w+)\.html', row)[1]: row for row in re.findall(r'<li class="bill".*?</li>', first, re.S)}
    assert 'New preview.' in rows['H3571'] and 'new first sentence. more. new note.' in rows['H3571']
    assert 'New preview.' not in rows['S203'] and 'data-review="reviewed"' not in rows['S203']
    pages['H3571'] = page
    assert sync_home(first, reviews, pages) == first
    changed = sync_people(json.loads(json.dumps(people)), reviews)
    lines = [line for person in changed for line in person['lines']]
    assert not any(line['bills'] == ['H3571', 'S203'] for line in lines)
    assert sum(line['bills'] == ['H3571'] for line in lines) == sum(line['bills'] == ['S203'] for line in lines) == 3
    assert sync_people(json.loads(json.dumps(changed)), reviews) == changed


def test_each_bill_has_coverage_and_at_most_two_exemptions():
    entries = json.loads((ROOT / 'tools/reviews.json').read_text())
    assert set(entries) == {path.stem for path in (ROOT / 'bills').glob('*.html')}
    assert all(entry['covers'] and len(entry['exempt']) <= 2 for entry in entries.values())


ITEM = {'id': 'a', 'ask': 'the pause', 'place': 'county', 'topic': 'Data centers', 'core': 'core', 'stage': 'Approved', 'track': ['First vote', 'Approved'], 'at': 1, 'by': 'Councilor One Member',
        'committee': 'County Council', 'title': 'Pause & review', 'preview': 'Two.', 'short': 'Three.', 'what': 'Four.', 'miss': ['Five.'], 'next': 'Six.',
        'votes': [{'day': '2027-01-05', 'kind': 'council', 'label': 'County Council', 'headline': 'Approved', 'tally': '1–1', 'url': 'https://x/m', 'yes': ['county-1'], 'no': ['old']}],
        'history': [['2027-01-05', 'Approved, 1–1', 'Seven.', [['Minutes', 'https://x/m']]]], 'links': [['Agenda', 'https://x/a']], 'related': []}
COUNCIL = [{'c': 'county', 'd': 1, 'n': 'One Member', 'id': 'county-1'}, {'c': 'county', 'd': 2, 'n': 'Two Member', 'id': 'county-2'}]


def local_record(**changes):
    return {'items': [{**ITEM, **changes}], 'former': {'old': 'Old Member'}, 'dismissed': {'https://x/c': 'Passing mention'}, 'new': [], 'seen': {}, 'meetings': []}


def test_local_items_need_a_known_place_topic_and_matching_vote():
    greenville.check(local_record())
    for changes in ({'topic': 'Roads'}, {'place': 'town'}, {'stage': 'Rumor'}, {'links': []}, {'related': ['b']}, {'ask': ''}, {'votes': [{**ITEM['votes'][0], 'tally': '2–0'}]}):
        with pytest.raises(ValueError):
            greenville.check(local_record(**changes))


def test_local_pages_link_members_and_escape_text():
    record = local_record()
    made = greenville.vote_record(record, COUNCIL)
    page = greenville.item_page(record['items'][0], record, made, date(2027, 1, 6))
    assert '<a href="../county-council.html?m=county-1">One Member</a>' in page and 'Old Member</p>' in page
    assert 'Pause &amp; review' in page and 'Pause & review' not in page
    row = greenville.row({**record['items'][0], 'votes': [{**ITEM['votes'][0], 'yes': ['county-1', 'county-2']}]}, COUNCIL, record['former'])
    assert 'data-members="county-1"' in row and 'href="local/a.html"' in row
    assert '<strong>1</strong> approved' in greenville.progress(record)


def test_each_place_gets_only_its_own_items():
    record = {**local_record(), 'meetings': [{'place': 'city'}], 'new': [{'place': 'county'}], 'county_gap': 2027}
    record['items'].append({**ITEM, 'id': 'b', 'place': 'city'})
    county, city = greenville.only(record, 'county'), greenville.only(record, 'city')
    assert [item['id'] for item in county['items']] == ['a'] and [item['id'] for item in city['items']] == ['b']
    assert (len(county['meetings']), len(county['new']), county['county_gap']) == (0, 1, 2027)
    assert (len(city['meetings']), len(city['new']), city['county_gap']) == (1, 0, None)


def test_a_passed_date_is_shown():
    record = local_record(next='The final vote is scheduled for January 11, 2027.')
    made = greenville.vote_record(record, COUNCIL)
    page = lambda day: greenville.item_page(record['items'][0], record, made, day)
    assert 'That date has passed' not in page(date(2027, 1, 11)) and 'That date has passed' in page(date(2027, 1, 12))
    assert greenville.overdue({'next': 'On October 6, Long said 30 days.'}, date(2027, 1, 12)) is None


def test_published_greenville_pages_match_their_records():
    record = json.loads((ROOT / 'tools/local.json').read_text())
    greenville.check(record)
    ids = {item['id'] for item in record['items']}
    assert ids == {path.stem for path in (ROOT / 'local').glob('*.html')}
    assert all((ROOT / f'assets/share/{key}.png').exists() for key in ids)
    people = json.loads((ROOT / 'data/greenville-people.json').read_text())
    assert {bill for person in people for line in person['lines'] for bill in line['bills']} <= ids
    members = json.loads((ROOT / 'data/greenville.json').read_text())['members']
    assert all(member.get('photo') is False or (ROOT / f'assets/members/{member["id"]}.jpg').exists() for member in members)
    districts = {(member['c'], member['d']) for member in members}
    assert all(('city', district) in districts for _, district in json.loads((ROOT / 'data/city-places.json').read_text()))
    homes = {place: (ROOT / f'{place}.html').read_text() for place in greenville.COUNCILS}
    assert all((f'href="local/{item["id"]}.html"' in home) == (item['place'] == place) for place, home in homes.items() for item in record['items'])
    for _, county, city in json.loads((ROOT / 'data/greenville-places.json').read_text()):
        assert ('county', county) in districts and (city is None or ('city', city) in districts)


def test_local_refresh_finds_each_new_mention_once(monkeypatch):
    record = local_record()
    rows = [('city-1', '2027-01-04', 'City Council', 'agenda', 'https://x/b', 'an AI policy'), ('city-2', '2027-01-04', 'City Council', 'agenda', 'https://x/c', 'a data center'),
            ('county-1', '2027-01-20', 'County Council', 'agenda', 'https://x/d', 'roads')]
    monkeypatch.setattr(local, 'city_records', lambda today: rows)
    monkeypatch.setattr(local, 'county_records', lambda today: [])
    monkeypatch.setattr(local, 'city_events', lambda since, until: [])
    first = local.refresh(record, date(2027, 1, 10))
    assert [item['id'] for item in first['new']] == ['city-1']
    assert first['seen'] == {'city-1': 'read', 'city-2': 'read', 'county-1': 'open'}
    assert local.refresh(first, date(2027, 1, 10)) == first
    assert 'We haven’t reviewed it yet' in greenville.week(first, date(2027, 1, 10)) and '1 new mention' in greenville.week(first, date(2027, 1, 10))


def test_a_missing_county_folder_is_reported_after_mid_january(monkeypatch):
    record = {'items': [], 'dismissed': {}, 'new': [], 'seen': {}}
    monkeypatch.setattr(local, 'city_records', lambda today: [])
    monkeypatch.setattr(local, 'county_records', lambda today: [])
    monkeypatch.setattr(local, 'city_events', lambda since, until: [])
    monkeypatch.setattr(local, 'folders', lambda path: (found for found in ()))
    assert 'county_gap' not in local.refresh(record, date(2027, 1, 14))
    late = local.refresh(record, date(2027, 1, 15))
    assert late['county_gap'] == 2027 and '2027 agendas' in greenville.week({**late, 'meetings': []}, date(2027, 1, 15))
    monkeypatch.setattr(local, 'folders', lambda path: (found for found in ['x']))
    assert 'county_gap' not in local.refresh(late, date(2027, 1, 16))


def test_a_mislabeled_county_folder_uses_the_year_above_it(monkeypatch):
    monkeypatch.setattr(local, 'folders', lambda path: [path + r'\2026.01.05'] if path == r'\Meetings of 2027\County Council' else [])
    monkeypatch.setattr(local, 'get', lambda url: b'An AI policy')
    assert [(day, meeting) for _, day, meeting, *_ in local.county_records(date(2026, 12, 1))] == []
    assert [(day, meeting) for _, day, meeting, *_ in local.county_records(date(2026, 12, 31))] == [('2027-01-05', 'County Council')]


def test_coming_up_lists_real_meetings_and_drops_past_ones(monkeypatch):
    events = [{'id': 1, 'eventName': 'City Council Formal Meeting', 'startDateTime': '2027-01-11T17:30:00Z', 'eventLocation': {'address1': '1 Exposition Drive'}},
              {'id': 2, 'eventName': 'CANCELED - City Council Work Session', 'startDateTime': '2027-01-11T15:00:00Z', 'eventLocation': None}]
    monkeypatch.setattr(local, 'city_events', lambda since, until: events)
    agenda = '<p>Organizational Meeting January 5, 2027 6:00 p.m. Council Chambers 301 University Ridge</p>'
    rows = [('county-a', '2027-01-05', 'County Council', 'agenda', 'https://x/a', agenda), ('county-b', '2026-12-01', 'County Council', 'agenda', 'https://x/b', agenda),
            ('county-c', '2027-01-19', 'Committee of the Whole', 'agenda', 'https://x/c', 'Public Comments')]
    found = list(local.upcoming(rows, date(2026, 12, 31)))
    assert [(item['name'], item['day'], item['time']) for item in found] == [
        ('Greenville City Council Formal Meeting', '2027-01-11', '5:30 p.m.'), ('Greenville County Council', '2027-01-05', '6 p.m.'),
        ('Greenville County Committee of the Whole', '2027-01-19', '')]
    record = {'items': [], 'new': [], 'meetings': found}
    text = greenville.week(record, date(2027, 1, 6))
    assert 'January 11, 2027' in text and '5:30 p.m.' in text and 'January 5, 2027' not in text
    assert 'no public comment period' in greenville.week(record, date(2027, 1, 5))
    assert 'No council meetings are posted' in greenville.week(record, date(2027, 2, 1))
    files = greenville.calendars(record, date(2027, 1, 6))
    assert set(files) == {'greenville-2027-01-11-city-530pm', 'greenville-2027-01-19-county-day'}
    assert b'SUMMARY:Greenville City Council Formal Meeting' in files['greenville-2027-01-11-city-530pm']
