from datetime import date

import filings
import hearings
from notes import changes
from update import Bill, news

DAY = '<span style="font-weight:bold;  text-decoration:underline;">{}</span>'
ITEM = '<li style="margin:5px"><span style="font-weight:bold; ">{}</span> -- {}<br><div><a href="/agendas/127h1.pdf">Agenda Available</a></div></li>'
PAGE = (DAY.format('Monday, January 18') + '<div>No Meetings Scheduled.</div>' + DAY.format('Tuesday, January 19, 2027')
        + ITEM.format('10:00 am', 'Blatt Room 516 -- Judiciary Full Committee on <a>H.3569</a>')
        + ITEM.format('11:00 am', 'CANCELED -- Blatt Room 110 -- Judiciary Subcommittee on <a>H.3571</a>')
        + DAY.format('Wednesday, January 20, 2027') + ITEM.format('Upon adjournment of the House', 'Blatt Room 403 -- L.C.I. Full Committee'))


def test_schedule_skips_canceled_meetings():
    first, second = hearings.schedule(PAGE)
    assert (first.day, first.time, first.place) == (date(2027, 1, 19), '10:00 am', 'Blatt Room 516')
    assert (second.day, second.name) == (date(2027, 1, 20), 'L.C.I. Full Committee')


def test_bill_numbers_need_a_chamber():
    text = 'H. 3569, H.3571, S. 66, S 0110, H3688; Columbia, S.C. 29211; H27 - USC; Room 516; H27.6162'
    assert hearings.numbers(text) == {'H3569', 'H3571', 'S66', 'S110', 'H3688'}


def test_upcoming_uses_the_first_future_meeting(monkeypatch):
    monkeypatch.setattr(hearings, 'get', lambda url: PAGE.encode())
    monkeypatch.setattr(hearings, 'agenda_text', lambda url: 'H. 3688 and S. 9')
    coming = hearings.upcoming({'H3569', 'H3571', 'H3688'}, date(2027, 1, 19))
    assert set(coming) == {'H3569', 'H3688'} and coming['H3688'].day == date(2027, 1, 19)
    assert set(hearings.upcoming({'H3569', 'H3688'}, date(2027, 1, 20))) == {'H3688'}


def test_hearing_shows_until_a_bill_is_law():
    spot = hearings.Hearing(date(2027, 1, 19), 'Upon adjournment of the House', 'Blatt Room 516', 'Judiciary', 'https://x/a.pdf')
    rows = [(date(2027, 1, 12), 'House', 'Introduced and read first time'), (date(2027, 1, 12), 'House', 'Referred to Committee on Judiciary')]
    step = Bill('H1', 'General Bill', rows).next_step(date(2027, 1, 13), spot)
    assert 'for Tuesday, January 19, upon adjournment of the House, in Blatt Room 516.' in step and 'Hearings are posted' not in step
    assert 'agenda' not in Bill('H1', 'General Bill', rows + [(date(2027, 1, 14), '', 'Signed By Governor')]).next_step(date(2027, 1, 15), spot)


def test_ai_wording():
    for text in ('uses AI to', 'ARTIFICIAL INTELLIGENCE', 'deepfakes', 'a data center', 'chatbots'):
        assert filings.mentions(text), text
    for text in ('aid', 'an algorithm', 'license plate readers', 'said', 'generating plant', 'S.C. Code'):
        assert not filings.mentions(text), text


def test_new_bills_wait_for_their_text(monkeypatch):
    texts = {'H3801': 'Summary: Robots HISTORY OF enacted by the General Assembly artificial intelligence chatbot', 'H3802': 'enacted by the General Assembly: roads, trade, AI', 'H3804': 'enacted by the General Assembly roads', 'H3803': ''}
    monkeypatch.setattr(filings, 'listed', lambda first: [(n, 'General Bill') for n in texts if int(n[1:]) >= first > 3000])
    monkeypatch.setattr(filings, 'official', texts.get)
    monkeypatch.setattr(filings.time, 'sleep', lambda _: None)
    found = filings.look({'checked': {'H': 3800, 'S': 1}, 'waiting': [], 'new': {}, 'maybe': {}}, set())
    assert found == {'checked': {'H': 3804, 'S': 1}, 'waiting': ['H3803'], 'new': {'H3801': 'Robots'}, 'maybe': {'H3802': 'No short title yet'}}
    assert filings.look(found, {'H3801'})['new'] == {}


def test_changes_ignore_renumbering_but_keep_amounts():
    old = 'enacted by X: Section 1-1-10. A company must tell users. The fine is $500 a day.'
    assert changes(old, old.replace('1-1-10', '2-2-20')) == []
    assert changes(old, old.replace('$500', '$900')) == ['- Removed: The fine is $500 a day.', '- Added: The fine is $900 a day.']


def test_front_page_lists_hearings_and_new_bills():
    bill = Bill('H1', 'General Bill', [(date(2026, 12, 10), 'House', 'Prefiled')])
    spot = hearings.Hearing(date(2027, 1, 19), '10:00 am', 'Blatt Room 516', 'Judiciary <Full>', None)
    text = news({'H1': bill}, {'H1': 'One'}, date(2027, 1, 13), {'H1': spot}, {'H9': 'Two & more'})
    assert 'Hearing</strong><time datetime="2027-01-19">January 19' in text and 'Judiciary &lt;Full&gt;, 10:00 am' in text and '<b>H.9</b> Two &amp; more' in text


def test_upcoming_skips_a_clock_time_that_has_passed(monkeypatch):
    from datetime import datetime
    monkeypatch.setattr(hearings, 'get', lambda url: PAGE.encode())
    monkeypatch.setattr(hearings, 'agenda_text', lambda url: 'H. 3688')
    assert not hearings.upcoming({'H3569', 'H3688'}, date(2027, 1, 19), datetime(2027, 1, 19, 10, 1)).get('H3569')
    assert hearings.upcoming({'H3688'}, date(2027, 1, 19), datetime(2027, 1, 19, 10, 1))['H3688'].day == date(2027, 1, 20)
