"""Verify a challenge build against the device tests and package only public files."""
import base64
import gzip
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import subprocess
import tarfile
from tempfile import TemporaryDirectory

from report import checksum, device, read

ROOT = Path("build/battle-ai")
SITE = ROOT / "community"
EVIDENCE = Path("research/battle-agent/2026-12-30")
PUBLIC = (".gitignore", "arena.html", "build.mjs", "collector.mjs", "contract.mjs",
          "drizzle/0000_matches.sql", "revision.json")


def verify_worker(path, build):
    page = path.read_bytes()
    payload = page.split(b'id="payload">', 1)[1].split(b"</script>", 1)[0]
    code = gzip.decompress(base64.b64decode(payload, validate=True))
    assert sha256(code).hexdigest() == build
    module = code.split(b'const wasm = Uint8Array.from(atob("', 1)[1].split(b'"', 1)[0]
    assert base64.b64decode(module, validate=True) == (ROOT / "agent.wasm").read_bytes()
    return {"bytes": len(page), "sha256": sha256(page).hexdigest()}


def verify_rosters(revision):
    formats = revision["formats"]
    pools = {r["label"].split()[0]: r["poolSize"] for r in read(ROOT / "cases.json") if r["kind"] == 3}
    assert formats.keys() == pools.keys()
    data = {}
    for name in ("rosters", "rosters-vgc", "rosters-bo3", "regression"):
        report = read(EVIDENCE / (name + ".json"))
        assert report["reference"] == revision["version"]
        assert report["wasm"] == checksum(ROOT / "agent.wasm")
        data[name] = report
    for name, script in (("rosters-bo3", "series-rosters.cjs"), ("regression", "holdout.cjs")):
        assert data[name]["source"] == checksum(Path(__file__).with_name(script))
    choices = dict(data["rosters"]["selected"])
    choices.update({f: ids for f, ids in data["rosters-vgc"]["deployed"].items() if formats[f] == 1})
    choices.update(data["rosters-bo3"]["selected"])
    totals = {"formats": len(choices), "libraryTeams": 0, "libraryBytes": 0,
              "expertTeams": 0, "expertBytes": 0}
    for fmt, ids in choices.items():
        banks = []
        for directory, key in (("rosters", "library"), ("experts", "expert")):
            path = ROOT / directory / (fmt + ".json")
            meta = read(path)
            assert meta["format"] == fmt and meta["reference"] == revision["version"]
            assert meta["sha256"] == checksum(path.with_suffix(".h"))
            assert meta["count"] == len(meta["teams"]) and meta["bytes"] == meta["count"] * 1592
            totals[key + "Teams"] += meta["count"]
            totals[key + "Bytes"] += meta["bytes"]
            banks.append(meta["teams"])
        assert pools[fmt] == len(banks[1]) == len(ids) == 3
        assert banks[1] == [banks[0][idx] for idx in ids]
    return totals


def package():
    # Never archive the project directory, .openai settings, exports or credentials.
    buf = BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for name in PUBLIC:
            path = SITE / name
            assert path.resolve() == SITE.resolve() / name and path.is_file()
            raw = path.read_bytes()
            member = tarfile.TarInfo(name)
            member.size = len(raw)
            tar.addfile(member, BytesIO(raw))
    with TemporaryDirectory(dir=ROOT) as tmp:
        with tarfile.open(fileobj=BytesIO(buf.getvalue())) as tar:
            assert tuple(tar.getnames()) == PUBLIC
            for member in tar:
                assert member.isfile()
                path = Path(tmp) / member.name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(tar.extractfile(member).read())
        subprocess.run(["node", "build.mjs"], cwd=tmp, check=True)
        entry = "dist/server/index.js"
        server = checksum(Path(tmp) / entry)
        assert server == checksum(SITE / entry)
    bundle = ROOT / "community-source.tar.gz"
    buf_out = BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buf_out, mtime=0) as gz:
        gz.write(buf.getvalue())
    bundle.write_bytes(buf_out.getvalue())
    return {"entries": list(PUBLIC), "bytes": bundle.stat().st_size,
            "sha256": checksum(bundle), "serverSha256": server}


def main():
    if not __debug__:
        raise RuntimeError("Run verification without Python optimizations")
    revision = read(SITE / "revision.json")
    formats = revision["formats"]
    corpus = read(Path("research/battle-data/2026-12-30/summary.json"))
    assert corpus["reference"] == revision["version"] and corpus["formats"].keys() <= formats.keys()
    assert set(formats.values()) == {1, 3}
    results = device(ROOT)
    assert results["emulator"]["formats"] == len(formats)
    report = {
        "scope": "Local package. The test cartridge runs the C policy, not the complete referee.",
        "reference": revision["version"], "formats": len(formats),
        "bestOfThree": sum(n == 3 for n in formats.values()), "corpusFormats": len(corpus["formats"]),
        "workerSha256": revision["build"], "wasm": checksum(ROOT / "agent.wasm"),
        "offline": verify_worker(ROOT / "challenge.html", revision["build"]),
        "community": verify_worker(SITE / "arena.html", revision["build"]),
        "rosters": verify_rosters(revision), **results, "bundle": package(),
    }
    output = ROOT / "device.json"
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("Verified", output, report["rosters"])


if __name__ == "__main__":
    main()
