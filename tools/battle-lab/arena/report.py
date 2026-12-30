"""Condense fully replayed benchmarks, excluding all raw teams and private logs."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def checksum(path):
    return sha256(path.read_bytes()).hexdigest()


def device(root):
    timing = read(root / "timing.json")
    assert timing["romSha256"] == checksum(root / "ai-test.gba")
    records = timing.pop("records")
    assert len(records) == timing["count"]
    assert len(records) == sum(item["n"] for item in timing["summary"].values())
    cases = read(root / "cases.json")
    assert [{k: v for k, v in row.items() if k != "ms"} for row in records] == cases
    objects = [root / (f + ".arm.o") for f in ("ai_team", "ai_damage", "battle_ai")]
    lines = subprocess.check_output(["size", *objects], text=True).splitlines()[1:]
    arm = {p.name: dict(zip(("text", "data", "bss"), map(int, row.split()[:3])))
           for p, row in zip(objects, lines)}
    assert len(arm) == 3
    return {"wasmBytes": (root / "agent.wasm").stat().st_size,
            "armObjects": arm, "emulator": timing}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--validation", type=Path, default=Path("build/battle-ai/validation"))
    args = parser.parse_args()
    root = Path("build/battle-ai")
    runs = {}
    shared = None
    for name in ("remix-basic", "remix-hard", "library-hard", "remix-power"):
        folder = args.validation / name
        audit = read(folder / "audit.json")
        manifest = audit["manifest"]
        assert audit["reportSha256"] == checksum(folder / "report.json")
        assert manifest["replay"] and manifest["wasm"] == checksum(root / "agent.wasm")
        assert audit["reverseOrderVerified"] == audit["summary"]["games"]
        for fmt, digest in audit["replayHashes"].items():
            assert checksum(folder / (fmt + ".json.gz")) == digest
        for file, digest in manifest["sha256"].items():
            assert checksum(Path(__file__).parent / file) == digest, file
        sources = {k: manifest.pop(k) for k in ("reference", "node", "wasm", "sha256")}
        if shared is None:
            shared = sources
        assert shared == sources
        manifest.pop("selected")
        audit["byFormat"] = {
            fmt: {k: stats[k] for k in ("compositions", "games", "wins", "losses", "draws",
                                        "truncated", "completedScore", "completeBlockScoreCI95")}
            for fmt, stats in audit["byFormat"].items()
        }
        runs[name] = audit
    assert shared
    output = {
        "scope": "Authored and recombined legal builds. Synthetic opponents only. No human rating or guarantee.",
        "sources": shared, **device(root), "benchmarks": runs,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(output, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    print("Wrote", args.out)


if __name__ == "__main__":
    main()
