"""Build portable agent and headless test binaries. Run from the repo root."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import shutil
import subprocess

OUT = Path("build/battle-ai")
CORE = ["core/src/" + name + ".c" for name in ("ai_team", "ai_damage", "battle_ai")]
BYTES = "adapters/headless/byte_ops.c"
FLAGS = ["-std=c99", "-Wall", "-Wextra", "-Werror", "-pedantic", "-Icore/include"]
BARE = ["-ffreestanding", "-fno-builtin", "-fno-unwind-tables", "-fno-asynchronous-unwind-tables"]
EXPORTS = ("view bytes party_bytes pool team preview decide size pick nodes weight score index damage").split()


def run(*args):
    print(" ".join(map(str, args)), flush=True)
    subprocess.run(args, check=True)


def linker(name):
    return [name] if shutil.which(name) else [os.environ.get("ZIG", "zig"), name]


def objects(target, sources):
    flags = ["--target=wasm32", "-O3"] if target == "wasm" else [
        "--target=arm-none-eabi", "-mcpu=arm7tdmi", "-mthumb", "-Os", "-fstack-usage"]
    def compile_one(src):
        obj = OUT / (Path(src).stem + "." + target + ".o")
        run(os.environ.get("CLANG", "clang"), *flags, *FLAGS, *BARE, "-c", src, "-o", obj)
        return obj

    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(compile_one, sources))


def wasm():
    objs = objects("wasm", CORE + [BYTES, "tools/battle-lab/arena/bridge.c"])
    run(*linker("wasm-ld"), "--no-entry", "--export-memory", "--strip-all",
        *["--export=ai_" + name for name in EXPORTS], "--export=omni_ai_effectiveness",
        *objs, "-o", OUT / "agent.wasm")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--arm", action="store_true")
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True, parents=True)
    wasm()
    if args.arm:
        objs = objects("arm", CORE)
        run("size", *objs)


if __name__ == "__main__":
    main()
