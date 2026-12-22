# SPDX-License-Identifier: MIT
"""Build offline KiCad indexes and optional full STEP data."""
import hashlib
import json
import re
import subprocess
import sys
import tarfile
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'tools' / 'catalog'
DEBIAN = 'https://deb.debian.org/debian/pool/main/k/'
ESP = 'https://github.com/espressif/qemu/releases/download/esp-develop-9.0.0-20240606/'
SOURCES = {
    'qemu-xtensa.tar.xz': (ESP + 'qemu-xtensa-softmmu-esp_develop_9.0.0_20240606-x86_64-w64-mingw32.tar.xz',
                           '281659f7a1d49761ac6f54d0aeb14366cb93c002f21948b847a0e15c0b8f5425'),
    'qemu-riscv32.tar.xz': (ESP + 'qemu-riscv32-softmmu-esp_develop_9.0.0_20240606-x86_64-w64-mingw32.tar.xz',
                            'f49bb5c8f4d6e2cfbf7eeec21eb8ef190a57307778705bc689536ac13bde511c'),
    'symbols.deb': (DEBIAN + 'kicad-symbols/kicad-symbols_10.0.8-1_all.deb',
                    '17f76917a8c0ecaca5f6ebe0e55cf478a7f633502b93bb3afd1efde4d46ecdac'),
    'footprints.deb': (DEBIAN + 'kicad-footprints/kicad-footprints_10.0.8-1_all.deb',
                       '7f7fed979758524c4b0f0ef8d04a02f53b0a12ca1841d6e68ac94ade3672c7a3'),
    'packages.deb': (DEBIAN + 'kicad-packages3d/kicad-packages3d_10.0.8-1_all.deb',
                     'c447ae3c4aeb270ce95d68bb86c4a7e305adb1e2369204c95c0a385f3e98a0bb'),
    'occt.tgz': ('https://registry.npmjs.org/occt-import-js/-/occt-import-js-0.0.23.tgz',
                 'eaab9ca7bf02799360d8fc70468dc8bf78eb2073c3fafb1ff982006e558fc1f3'),
}


def fetch(folder, name):
    url, expected = SOURCES[name]
    path = folder / name
    if not path.exists():
        subprocess.run(['curl.exe', '-fSL', '--proto', '=https', '--proto-redir', '=https',
                        '--retry', '2', '-o', path, url], check=True)
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    if h.hexdigest() != expected:
        raise ValueError('SHA256 mismatch for ' + name)
    return path


def members(path, suffix):
    with path.open('rb') as f:
        if f.read(8) != b'!<arch>\n':
            raise ValueError('Unexpected package')
        while header := f.read(60):
            size = int(header[48:58])
            if header.startswith(b'data.tar.xz'):
                break
            f.seek(size + size % 2, 1)
        with tarfile.open(fileobj=f, mode='r|xz', bufsize=32768) as archive:
            for m in archive:
                if not m.isfile():
                    continue
                if m.name.endswith('/copyright'):
                    (DEST / (path.stem + '-copyright.txt')).write_bytes(archive.extractfile(m).read())
                if m.name.lower().endswith(suffix):
                    yield Path(m.name), archive.extractfile(m).read()


def symbols(raw):
    # The pinned KiCad release uses one tab per level. Do not collect sub-symbol names.
    records = {}
    for block in raw.decode('utf8').split('\n\t(symbol "')[1:]:
        name = block.split('"', 1)[0]
        parent = re.search(r'\(extends "([^"]+)"', block)
        fp = re.search(r'\(property "Footprint" "([^"]*)"', block)
        pins = {}
        for pin in block.split('\n\t\t\t(pin ')[1:]:
            pin = pin.split('\n\t\t\t)', 1)[0]
            number = re.search(r'\(number "([^"]+)"', pin)
            label = re.search(r'\(name "([^"]*)"', pin)
            if number and label:
                for pad in number[1].strip('[]').split(','):
                    pins[pad.strip()] = label[1].replace('~{', '/').replace('}', '')
        records[name] = (parent[1] if parent else '', fp[1] if fp else '', pins)
    for name, (parent, fp, pins) in records.items():
        seen = {name}
        while parent in records and parent not in seen:
            seen.add(parent)
            parent, base_fp, base_pins = records[parent]
            fp = fp or base_fp
            pins = base_pins | pins
        if pins:
            yield name, fp, pins


def land_pattern(text):
    # Library coordinates are Y-down. Keep all numbered lands, including split thermal pads.
    pads = []
    for block in text.split('\n\t(pad "')[1:]:
        block = block.split('\n\t)', 1)[0]
        header = re.match(r'([^"]+)" (smd|thru_hole) (\w+)', block)
        at = re.search(r'\(at ([-.0-9 ]+)\)', block)
        size = re.search(r'\(size ([-.0-9]+) ([-.0-9]+)\)', block)
        if not header or not at or not size:
            continue
        x, y, *angle = map(float, at[1].split())
        drill = re.search(r'\(drill (?:oval )?([-.0-9]+)', block)
        pads.append([header[1], x, -y, float(size[1]), float(size[2]), angle[0] if angle else 0,
                     float(drill[1]) if drill else 0, header[3] != 'circle'])
    # Use the fabrication outline, excluding courtyard keepouts around RF antennas.
    corners = []
    for line in text.split('\n\t(fp_')[1:]:
        line = line.split('\n\t)', 1)[0]
        if '(layer "F.Fab")' in line and line.startswith(('line', 'rect', 'poly', 'arc')):
            corners.extend((float(x), -float(y)) for x, y in re.findall(
                r'\((?:start|end|mid|xy) ([-.0-9]+) ([-.0-9]+)\)', line))
    return dict(pads=pads, corners=corners)


def write_index(folder, source, suffix, target):
    index = {}
    pack = folder / (target + '.pack')
    with pack.open('wb') as stream:
        def add(key, data, fp='', count=0):
            packed = zlib.compress(data, 1)
            index[key] = [stream.tell(), len(packed), fp, count]
            stream.write(packed)

        for path, data in members(fetch(folder, source), suffix):
            if target == 'symbols':
                for name, fp, pins in symbols(data):
                    add(path.stem + ':' + name, json.dumps(pins).encode(), fp, len(pins))
            elif target == 'lands':
                pattern = land_pattern(data.decode('utf8'))
                if pattern['pads']:
                    add(path.parent.stem + ':' + path.stem, json.dumps(pattern).encode(),
                        count=len(pattern['pads']))
            elif target == 'footprints':
                text = data.decode('utf8')
                models = re.findall(r'\(model "[^"]*?/([^/"]+)\.3dshapes/([^"]+)\.step"', text)
                if len(models) != 1 or text.count('\n\t(model "') != 1:
                    continue
                pads = {}
                for n, x, y in re.findall(r'\(pad "([^"]+)" [^\n]+\s+\(at ([-.\d]+) ([-.\d]+)', text):
                    pads[n] = [float(x), -float(y)] if n not in pads else None
                if re.findall(r'\(xyz ([^)]+)\)', text.split('\n\t(model "')[-1]) != ['0 0 0', '1 1 1', '0 0 0']:
                    pads = {}
                add(path.parent.stem + ':' + path.stem, json.dumps(
                    {k: v for k, v in pads.items() if v}).encode(), ':'.join(models[0]))
            else:
                add(path.parent.stem + ':' + path.stem, data)
    if len(index) < 1000:
        raise ValueError('Incomplete index: ' + target)
    meta = folder / (target + '.json')
    meta.write_text(json.dumps(index, separators=(',', ':')), encoding='utf8')
    pack.replace(DEST / pack.name)
    meta.replace(DEST / meta.name)
    print(target, len(index), flush=True)


def install(folder, full=True):
    DEST.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fetch(folder, 'occt.tgz')) as archive:
        for f in ['occt-import-js.js', 'occt-import-js.wasm', 'license.occt.txt', 'license.occt-import-js.txt']:
            (DEST / f).write_bytes(archive.extractfile('package/dist/' + f).read())
    write_index(folder, 'symbols.deb', '.kicad_sym', 'symbols')
    write_index(folder, 'footprints.deb', '.kicad_mod', 'lands')
    if full:
        write_index(folder, 'footprints.deb', '.kicad_mod', 'footprints')
        write_index(folder, 'packages.deb', '.step', 'models')


def esp(folder):
    for arch in ['xtensa', 'riscv32']:
        root = ROOT / 'tools' / 'esp' / arch
        with tarfile.open(fetch(folder, 'qemu-' + arch + '.tar.xz')) as archive:
            for entry in archive:
                name = Path(entry.name)
                if not entry.isfile() or name.is_absolute() or '..' in name.parts:
                    continue
                if (name.name == 'qemu-system-' + arch + '.exe' or
                        (name.suffix == '.bin' and name.name.startswith('esp32'))):
                    dest = root / name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(archive.extractfile(entry).read())
        subprocess.run([root / 'qemu/bin' / ('qemu-system-' + arch + '.exe'), '--version'], check=True)


if __name__ == '__main__':
    cache = ROOT / '.cache'
    cache.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=cache, prefix='catalog-') as work:
        if '--esp' in sys.argv:
            esp(Path(work))
        elif '--lands' in sys.argv:
            DEST.mkdir(parents=True, exist_ok=True)
            write_index(Path(work), 'footprints.deb', '.kicad_mod', 'lands')
        else:
            # A cancelled download must leave the bundled offline library usable.
            live = DEST
            DEST = Path(work) / 'staged'
            install(Path(work), '--lite' not in sys.argv)
            live.mkdir(parents=True, exist_ok=True)
            for entry in DEST.iterdir():
                entry.replace(live / entry.name)
