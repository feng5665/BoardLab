# SPDX-License-Identifier: MIT
"""Check a known file set. Build two allowlisted archives without publishing."""
import re
import sys
import subprocess
import zipfile
from pathlib import Path
from build import ROOT, verify, digest

COMMON = set("""
LICENSE README.md README.en.md CONTRIBUTING.md CHANGELOG.md licenses/GPL-2.0-only.txt
assets/boardlab.svg assets/workspace.png assets/meter.png SECURITY.md THIRD_PARTY_NOTICES.md
arm.mjs audio.mjs board.mjs firmware.mjs gerber.mjs images.mjs server.mjs zip.mjs picker.ps1
catalog.mjs esp.mjs install-catalog.cmd install-esp.cmd scripts/catalog.py
native/core.c native/unicorn.def native/runtime/boardlab.h native/runtime/flash.ld native/runtime/startup.c
scripts/build.py scripts/vendor.json install-arm.cmd install-compilers.cmd start.cmd
licenses/NAudio.txt licenses/avr8js.txt licenses/fflate.txt licenses/three.txt
""".split())
COMMON.update('ui/' + f for f in """
app.mjs arm-panel.mjs arm.css avr.mjs BufferGeometryUtils.js chips.mjs debug.css debug.mjs devices.mjs
catalog.mjs catalog.css
engine.mjs external.mjs finish.mjs GLTFLoader.js index.html instruments.mjs library.mjs links.mjs
logo.svg main.css mcu.mjs modules.mjs parts.mjs RoundedBoxGeometry.js scene.mjs sound.mjs
studio.css three.core.min.js three.module.min.js
""".split())
SOURCE = COMMON | set("""
.github/workflows/ci.yml .gitattributes .gitignore
.github/ISSUE_TEMPLATE/bug.md .github/ISSUE_TEMPLATE/feature.md .github/PULL_REQUEST_TEMPLATE.md
Launcher.cs BoardAudio.cs build.cmd scripts/release.py tests/core.test.mjs tests/toolchains.test.mjs
""".split())
RUNTIME = COMMON | set("BoardLab.exe BoardAudio.exe node.exe NAudio.dll licenses/node.txt".split())
SCREENSHOTS = {
    "assets/meter.png": "b7e1cd1aefbbc29b4ca715ea832d77888b515c7ecef8a410e694f24098b93ba6",
    "assets/workspace.png": "fe0ccfd6f268bec81633fa215b7a08796d6460686fb53d2c623853aaf34c1063"
}
RULES = [
    rb'(?i)(?:[a-z]:[\\/]+(?:users|documents and settings|projects|desktop|codex)[\\/]|/h[o]me/[^/ ]+/)',
    rb'(?i)(?:gh[pousr]_[A-Za-z0-9]{28,}|github_pat_\w{30,}|AKIA[A-Z0-9]{16}|sk-[\w-]{24,})',
    rb'(?i)(?:\b[\w.+-]{1,64}@[\w.-]{1,96}\.[a-z]{2,15}\b|(?<!\d)1[3-9]\d{9}(?!\d))',
    rb'-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----',
    rb'(?i)(?:password|api[_-]?key|authorization)\s*[:=]\s*["\x27][a-z0-9_./+=-]{10,}',
    rb'(?i)\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b',
    rb'"(?:DOCHEAD|PAD_NET|LAYER_PHYS)"\s*[,}]\s*"id"\s*:',
]


def check():
    verify()
    for name in sorted(SOURCE):
        path = Path(name)
        if path.is_symlink() or not path.resolve().is_relative_to(ROOT):
            raise ValueError('Invalid path')
        data = path.read_bytes()
        if name in SCREENSHOTS:
            if digest(path) != SCREENSHOTS[name]:
                raise ValueError('Review screenshot and metadata: ' + name)
            continue
        data.decode('utf8')
        for i, rule in enumerate(RULES):
            if re.search(rule, data):
                raise ValueError(f'Sensitive pattern {i} in {name}')
    if (ROOT / '.git').exists():
        tracked = set(subprocess.check_output(['git', 'ls-files'], text=True).splitlines())
        if tracked != SOURCE:
            raise ValueError('Index differs from reviewed manifest')
    print(f'Checked {len(SOURCE)} source files')


def package():
    check()
    expected = {
        "node.exe": "9a4eb5f1c29c6a2e93852ead46b999e284a6a5ca8bab4d4e241d587d025a52de",
        "NAudio.dll": "bc4bacc3b8b28d898f1671b79f216cca439f95eb60cd32d3e3ecafbecac42780",
        "licenses/node.txt": "d9c4eeda951d6d08f4aa1316b61aafcf67e6da5f79b18f8edeb56fa6abdc038c"
    }
    for name, sha in expected.items():
        if digest(Path(name)) != sha:
            raise ValueError('Unexpected third-party binary or license')
    for name in ('BoardLab.exe','BoardAudio.exe'):
        data = Path(name).read_bytes()
        if not data.startswith(b'MZ') or b'RSDS' in data:
            raise ValueError('Expected release PE without debug paths')
        if any(re.search(pattern, data.replace(b'\x00',b'')) for pattern in RULES[:4]):
            raise ValueError('Review local binary strings before distribution')
    folder = ROOT / 'dist'
    folder.mkdir(exist_ok=True)
    lines = []
    for variant, files in [('Source', SOURCE), ('Windows-x64', RUNTIME)]:
        target = folder / f'BoardLab-3.1.1-{variant}.zip'
        with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as z:
            for name in sorted(files):
                info = zipfile.ZipInfo('BoardLab/' + name, (2020, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, Path(name).read_bytes())
        with zipfile.ZipFile(target) as z:
            if z.testzip() or sorted(z.namelist()) != sorted('BoardLab/' + n for n in files):
                raise ValueError('Unexpected ZIP content')
            for name in files:
                if z.read('BoardLab/' + name) != Path(name).read_bytes():
                    raise ValueError('Content mismatch')
        lines.append(digest(target) + '  ' + target.name)
    (folder / 'SHA256SUMS.txt').write_bytes(('\n'.join(lines) + '\n').encode())


if __name__ == '__main__':
    if '--package' in sys.argv:
        package()
    else:
        check()
