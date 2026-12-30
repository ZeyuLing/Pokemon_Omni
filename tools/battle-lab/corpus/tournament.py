"""Resolve only the public replay IDs listed in the SPL XVII ReplayInfo sheet."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import time

import requests
from protocol import completed


INDEX = Path(__file__).with_name('spl-xvii.txt')
PREFIX = "https://replay.pokemonshowdown.com/"
ID = re.compile(r'(?:smogtours-)?(gen[1-9]ou)-[0-9]+')
MAX_SIZE = 4 * 1024 * 1024
EVENTS = set(("player teamsize gametype gen tier rule rated poke clearpoke teampreview "
              "start turn upkeep switch drag replace swap move cant faint win tie "
              "showteam detailschange updatepoke").split())


def game_only(log):
    lines = []
    for line in log.splitlines():
        parts = line.split('|', 2)
        if len(parts) < 2 or parts[0]:
            continue
        event = parts[1]
        if event in EVENTS or re.fullmatch(r'-[a-z0-9]+', event):
            if event != '-message':
                lines.append(line)
    return "\n".join(lines)


def parse(key, content):
    match = ID.fullmatch(key)
    j = json.loads(content)
    if not match or j.get('id') != key or j.get('formatid') != match[1]:
        raise ValueError('Replay identity mismatch')
    if j.get('private') not in (0, '0') or j.get('password'):
        raise ValueError('Unavailable public replay')
    log = game_only(j["log"])
    if not log.startswith('|') or '|start' not in log or '|turn|' not in log:
        raise ValueError('No battle')
    return {'id': key, 'formatid': match[1], 'source': 'spl-xvii',
            'sha256': hashlib.sha256(content).hexdigest(), 'uploadtime': int(j['uploadtime']),
            'finished': completed(log), 'log': log}


def request(session, key):
    with session.get(PREFIX + key + '.json', stream=True, timeout=(10, 35)) as response:
        if response.status_code != 200:
            if response.status_code == 429:
                time.sleep(int(response.headers.get('Retry-After', '60')))
            raise ValueError("HTTP " + str(response.status_code))
        data = bytearray()
        for chunk in response.iter_content(65536):
            data.extend(chunk)
            if len(data) > MAX_SIZE:
                raise ValueError('Response too large')
        return parse(key, data)


def run(root):
    keys = INDEX.read_text(encoding='ascii').splitlines()
    if len(set(keys)) != len(keys) or not all(map(ID.fullmatch, keys)):
        raise ValueError("Unexpected ID or duplicate in official list")
    paths = {fmt: root / fmt / 'spl-xvii' / 'replays.jsonl'
             for fmt in {ID.fullmatch(k)[1] for k in keys}}
    done = set()
    for fmt, path in paths.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists():
            continue
        updated, changed = [], False
        with path.open('r', encoding='utf8') as f:
            for line in f:
                entry = json.loads(line)
                if entry['id'] in done or entry['id'] not in keys or entry['formatid'] != fmt:
                    raise ValueError("Unexpected saved entry")
                done.add(entry['id'])
                finished = completed(entry['log'])
                changed |= entry['finished'] != finished
                entry['finished'] = finished
                updated.append(entry)
        if changed:
            temp = path.with_suffix('.tmp')
            with temp.open('w', encoding='utf8') as out:
                for row in updated:
                    out.write(json.dumps(row,ensure_ascii=False,separators=(',', ':'))+'\n')
            temp.replace(path)
    with requests.Session() as session:
        session.headers["User-Agent"] = "Omni-Replay-Audit/1.0 (local SPL XVII analysis)"
        errors = {}
        for attempt in range(3):
            for key in keys:
                if key in done:
                    continue
                time.sleep(1 + attempt)
                try:
                    row = request(session, key)
                except (ValueError, KeyError, requests.RequestException) as e:
                    reason = str(e)[:55] if type(e) is ValueError else type(e).__name__
                    print('unavailable', key, reason, flush=True)
                    errors[key] = reason
                    if reason == "HTTP 403" or reason == "HTTP 429":
                        break
                    continue
                path = paths[row['formatid']]
                with path.open("a", encoding='utf8') as output:
                    output.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
                done.add(key)
                errors.pop(key, None)
                if len(done) % 20 == 0:
                    print(len(done), "public replays saved", flush=True)
            if len(done) == len(keys):
                break
    print(len(done), "of", len(keys), "public replays")
    if len(done) != len(keys):
        raise SystemExit('Unresolved public IDs: ' + json.dumps(errors))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path('pokemon_data'))
    run(parser.parse_args().root.resolve())
