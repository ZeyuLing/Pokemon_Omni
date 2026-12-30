"""Summarize revealed events without copying nicknames, chat or private choices."""
import re

SLOT = re.compile(r'p[12][abc](?=:|$)')
HEALTH = re.compile(r'(?:\d+(?:/\d+|%)?)(?: (?:brn|frz|par|psn|slp|tox|fnt))?')
NAME = re.compile(r"[\w éÉ'’.,:♀♂?!%+\-()]{1,68}")
TURN = re.compile(r'[1-9][0-9]*')
FIELDS = {'-damage', '-heal', '-sethp', '-status', '-curestatus', '-mega', '-terastallize',
          '-zpower', '-activate', '-ability', '-item', '-enditem', '-immune', '-miss', '-crit',
          '-supereffective', '-resisted', '-fail', 'cant', 'faint'}


def slot(text):
    match = SLOT.match(text)
    return match[0] if match else ''


def label(text):
    return text if NAME.fullmatch(text) else ''


def turns(log):
    """A display transcript. Public move events may be called effects, never training labels."""
    players = {}
    timeline = [[0, []]]
    events = timeline[0][1]
    outcome = None
    for line in log.split('\n'):
        if not line.startswith('|'):
            continue
        parts = line.rstrip('\r').split('|')
        event = parts[1]
        if event == 'player':
            if len(parts) >= 4 and parts[2] in ('p1', 'p2') and parts[3]:
                players[parts[2]] = parts[3]
            continue
        if event == 'turn' and len(parts) == 3 and TURN.fullmatch(parts[2]):
            events = []
            timeline.append([int(parts[2]), events])
            continue
        if len(timeline) > 1 and event == 'win' and len(parts) >= 3 and parts[2]:
            winners = [side for side, name in players.items() if name == parts[2]]
            outcome = winners[0] if len(winners) == 1 else 'end'
            break
        if len(timeline) > 1 and event == 'tie' and parts[2:] in ([], ['']):
            outcome = 'tie'
            break
        if len(parts) < 3:
            continue
        actor = slot(parts[2])
        if not actor:
            continue
        if event in ('switch', 'drag', 'replace', 'detailschange') and len(parts) >= 4:
            species = label(parts[3].split(',')[0])
            hp = parts[4] if len(parts) >= 5 and HEALTH.fullmatch(parts[4]) else ''
            events.append([actor, event, species, hp])
        elif event == 'move' and len(parts) >= 4:
            target = slot(parts[4]) if len(parts) >= 5 else ''
            events.append([actor, 'move', label(parts[3]), target])
        elif event in FIELDS:
            value = parts[3] if len(parts) >= 4 else ''
            if event in ('-damage','-heal','-sethp'):
                value = value if HEALTH.fullmatch(value) else ''
            elif event not in ('-status','-curestatus','-terastallize','-mega','-ability','-item','-enditem','cant'):
                # Additional positional fields may contain a nickname, even for a missed attack.
                value = ''
            elif value.startswith(('p1', 'p2', '[')):
                value = ''
            events.append([actor, event, label(value) if event not in ('-damage','-heal','-sethp') else value])
    if outcome is None or len(timeline) < 2:
        raise ValueError('Missing terminal event after a turn')
    return timeline, outcome
