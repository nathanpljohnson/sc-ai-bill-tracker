from datetime import date

import pytest

from update import STAGES, Bill, news

STEPS = [
    ('House', 'Prefiled', 0, 'The session opens January 12.'),
    ('House', 'Referred to Committee on Judiciary', 0, 'The session opens January 12. House Judiciary has to vote on it.'),
    ('House', 'Introduced and read first time', 0, 'House Judiciary has to vote on it. If it passes, the full House votes next.'),
    ('House', 'Committee report: Favorable with amendment Judiciary', 1, 'The full House has to approve it in two votes. If it passes, it goes to the Senate.'),
    ('House', 'Read second time', 1, 'It needs one more House vote. If it passes, it goes to the Senate.'),
    ('House', 'Read third time and sent to Senate', 2, 'The Senate has to assign it to a committee.'),
    ('Senate', 'Introduced and read first time', 2, 'The Senate has to assign it to a committee.'),
    ('Senate', 'Referred to Committee on Judiciary', 2, 'Senate Judiciary has to vote on it. If it passes, the full Senate votes next.'),
    ('Senate', 'Committee report: Favorable Judiciary', 2, 'The full Senate has to approve it in two votes. If it passes, both chambers will have passed it.'),
    ('Senate', 'Read third time and returned to House with amendments', 3, 'The House has to accept the Senate’s changes.'),
    ('House', 'Non-concurrence in Senate amendment', 3, 'The House and Senate have to agree on one version.'),
    ('', 'Ordered enrolled for ratification', 3, 'It has to be ratified.'),
    ('', 'Ratified R 88', 3, 'The governor can sign it'),
    ('', 'Vetoed by Governor', 3, 'It’s dead unless two-thirds'),
    ('House', 'Veto overridden Yeas-90 Nays-20', 3, 'It’s dead unless two-thirds'),
    ('Senate', 'Veto overridden Ayes-40 Nays-4', 4, 'It’s law.'),
]


def bill(*rows):
    return Bill('H1', 'General Bill', [(date(2027, 1, day), chamber, text) for day, chamber, text in rows])


@pytest.mark.parametrize('count', range(1, len(STEPS) + 1))
def test_stage_and_next_step(count):
    rows = [(1 + order, chamber, text) for order, (chamber, text, *_) in enumerate(STEPS[:count])]
    found = bill(*rows)
    _, _, stage, step = STEPS[count - 1]
    assert STAGES[found.stage] == STAGES[stage]
    assert step.split('. ')[0] in found.next_step(date(2027, 1, 5))
    assert not found.unknown


def test_going_back_to_committee_resets_the_stage():
    found = bill((12, 'House', 'Referred to Committee on Judiciary'), (13, 'House', 'Committee report: Favorable Judiciary'), (14, 'House', 'Recommitted to Committee on Ways and Means'))
    assert found.stage == 0
    assert found.moves[-1][1] == 'went back to House Ways and Means'


def test_news_shows_this_week_then_the_latest():
    bills = {'H1': bill((12, 'House', 'Referred to Committee on Judiciary'), (13, 'House', 'Committee report: Favorable Judiciary'))}
    assert '1 bill moved in the past week' in news(bills, {'H1': 'Act'}, date(2027, 1, 15))
    assert 'No bill moved in the past week. The latest:' in news(bills, {'H1': 'Act'}, date(2027, 2, 15))


def test_unfamiliar_wording_is_reported():
    assert bill((12, 'House', 'Something new')).unknown == ['Something new']
