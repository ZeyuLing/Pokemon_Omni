"""Link the measured ARM7TDMI test ROM after running samples.cjs."""
import os
from pathlib import Path
import subprocess
import sys
import struct
from build import OUT, CORE, BYTES, objects, linker, run

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from gba_header import set_header


def image(elf):
    # Use physical load addresses. A flat VMA dump includes the entire
    # address gap between internal RAM and the cartridge.
    raw = elf.read_bytes()
    assert raw[:6] == b"\x7fELF\x01\x01"
    offset = struct.unpack_from("<I", raw, 28)[0]
    stride, count = struct.unpack_from("<HH", raw, 42)
    data = bytearray()
    for i in range(count):
        typ, start, _, addr, size = struct.unpack_from("<5I", raw, offset+i*stride)
        if typ != 1 or not size:
            continue
        at = addr - 0x08000000
        assert 0 <= at < 32*1024*1024 and at+size <= 32*1024*1024
        if at+size > len(data):
            data.extend(bytes(at+size-len(data)))
        data[at:at+size] = raw[start:start+size]
    return data


def main():
    libgcc = os.getenv("ARM_LIBGCC")
    if not libgcc:
        libgcc = subprocess.check_output(["arm-none-eabi-gcc", "-mcpu=arm7tdmi", "-marm",
                                          "-print-libgcc-file-name"], text=True).strip()
    objs = objects("arm", CORE + [BYTES, "core/src/adventure.c", "core/src/adventure_ai.c",
                                  "core/src/pokedex.c", "tests/core/ai_cartridge.c"])
    for name in ("adapters/gba/start.s", "tests/core/ai_cartridge.s"):
        obj = OUT / (Path(name).stem+".start.o")
        run(os.getenv("CLANG", "clang"), "--target=arm-none-eabi", "-mcpu=arm7tdmi",
            "-c", name, "-o", obj)
        objs.append(obj)
    rom = OUT / "ai-test.gba"
    elf = OUT / "ai-test.elf"
    run(*linker("ld.lld"), "-T", "adapters/gba/rom.ld", *objs, libgcc,
        "-Map="+str(OUT / "ai-test.map"), "-o", elf)
    b = image(elf)
    assert (OUT / "cases.bin").read_bytes() in b and len(b) <= 32*1024*1024
    set_header(b, "OMNI AI TEST", "OMAI")
    rom.write_bytes(b)
    run("size", *objs[:len(CORE)])


if __name__ == "__main__":
    main()
