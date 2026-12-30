"""Copy pinned public data for local review only. No uploads or training."""
import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import re
import time

import requests


LOCK = Path(__file__).with_name("sources.lock.json")
BLOCK = 1024 * 1024


def assets():
    for source in json.loads(LOCK.read_bytes()):
        dataset, rev = source["dataset"], source["revision"]
        for asset in source["files"]:
            name = asset["name"]
            if name == 'README.md':
                rel = f"_sources/{dataset.split('/')[1]}.md"
            elif re.fullmatch(r'data/train-\d{5}-of-\d{5}\.parquet', name):
                rel = "_staging/" + name.split('/')[1]
            elif match := re.fullmatch(r'(gen[1-9][a-z0-9]+)\.tar\.gz', name):
                rel = f"{match[1]}/metamon/{name}"
            elif name in ('revealed_teams.tar.gz', 'replay_stats.tar.gz'):
                rel = f"_sources/metamon/{name}"
            elif match := re.fullmatch(r'logs_(gen[1-9][a-z0-9]+)\.json', name):
                rel = f"{match[1]}/vgc/{name}"
            else:
                raise ValueError(name)
            yield {**asset, "source": dataset, "license": source["license"], "path": rel,
                   "url": f"https://huggingface.co/datasets/{dataset}/resolve/{rev}/{name}"}


def verify(path, asset):
    if path.stat().st_size != asset['bytes']:
        raise ValueError(f"Unexpected size: {path}")
    sha = hashlib.sha256()
    git = hashlib.sha1(f"blob {asset['bytes']}\0".encode()) if 'git_blob' in asset else None
    with path.open('rb') as stream:
        while block := stream.read(4 * BLOCK):
            sha.update(block)
            if git:
                git.update(block)
    if (git and git.hexdigest() != asset['git_blob']) or (
            not git and sha.hexdigest() != asset['sha256']):
        raise ValueError(f"Digest mismatch: {path}")
    return sha.hexdigest()


def transfer(url, part, size):
    offset = part.stat().st_size if part.exists() else 0
    if offset >= size:
        return
    headers = {"Accept-Encoding": "identity", "User-Agent": "Omni-Local-Corpus/1.0"}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    with requests.get(url, headers=headers, timeout=(20, 90), stream=True) as response:
        if response.status_code == 206:
            if response.headers.get('Content-Range') != f'bytes {offset}-{size - 1}/{size}':
                raise ValueError("Inconsistent partial response")
        elif response.status_code == 200:
            offset = 0
        else:
            raise ValueError(f"HTTP {response.status_code}")
        if int(response.headers.get("Content-Length", size - offset)) != size - offset:
            raise ValueError("Inconsistent Content-Length")
        with part.open("ab" if offset else "wb") as output:
            for chunk in response.iter_content(BLOCK):
                if offset + len(chunk) > size:
                    raise ValueError("Excess payload")
                output.write(chunk)
                offset += len(chunk)
    if offset != size:
        raise ValueError("Short response")


def fetch(root, asset, check=False):
    dest = root / asset['path']
    if not dest.resolve().is_relative_to(root):
        raise ValueError("Invalid target")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() or check:
        return verify(dest, asset)
    part = dest.with_name(dest.name + ".part")
    for attempt in range(8):
        try:
            transfer(asset['url'], part, asset['bytes'])
            digest = verify(part, asset)
            part.replace(dest)
            return digest
        except (requests.RequestException, ValueError) as exc:
            reason = type(exc).__name__ if isinstance(exc, requests.RequestException) else str(exc)
            print("retry", asset["name"], reason, flush=True)
            if part.exists() and part.stat().st_size >= asset['bytes']:
                part.unlink()
            if attempt < 7:
                time.sleep(min(2 ** attempt, 45))
    raise RuntimeError("Unfinished download: " + asset['name'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path("pokemon_data"))
    parser.add_argument('--workers', type=int, choices=range(1, 9), default=4)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--include-unlicensed-for-inspection', action='store_true',
                        help="Include the raw log mirror, for private local inspection only")
    args = parser.parse_args()
    root = args.root.resolve()
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    plan = [a for a in assets() if a["license"] != 'unspecified' or args.include_unlicensed_for_inspection]
    print(f"{len(plan)} files / {sum(a['bytes'] for a in plan)} bytes", flush=True)
    # Start the longest archive first, let smaller archives finish in parallel.
    plan.sort(key=lambda a: (a['name'] != 'gen9ou.tar.gz', a['name'] != 'README.md',
                             'train-' not in a['name'], a['bytes']))
    errors = []
    with concurrent.futures.ThreadPoolExecutor(args.workers) as pool:
        pending = {pool.submit(fetch, root, a, args.check): a for a in plan}
        for job in concurrent.futures.as_completed(pending):
            asset = pending[job]
            try:
                asset['sha256'] = job.result()
                print("verified", asset['path'], asset['bytes'], flush=True)
            except (OSError, ValueError, RuntimeError) as exc:
                errors.append(asset['path'])
                print("failed", asset["path"], type(exc).__name__, flush=True)
    if errors:
        raise SystemExit("Unverified files: " + ", ".join(errors))
    receipt = root / '_sources' / ('receipts.json' if args.include_unlicensed_for_inspection else 'licensed.json')
    temp = receipt.with_suffix('.tmp')
    temp.write_text(json.dumps(plan, indent=2) + '\n', encoding='utf-8')
    temp.replace(receipt)


if __name__ == '__main__':
    main()
