"""Match protocol events on their own lines in both Python and DuckDB/RE2."""
import re

TURN = re.compile(r'(?m)^\|turn\|[1-9][0-9]*\r?$')
RESULT = re.compile(r'(?m)^\|(?:win\|[^\r\n]+|tie\|?)\r?$')
RATED = re.compile(r'(?m)^\|rated(?:\||\r?$)')


def completed(log):
    turn = TURN.search(log)
    return bool(turn and RESULT.search(log, turn.end()))
