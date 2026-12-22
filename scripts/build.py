# SPDX-License-Identifier: MIT
"""Windows x64 bootstrap. Fetch only pinned public archives, never user data."""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache'
os.chdir(ROOT)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch(name, url, sha):
    CACHE.mkdir(exist_ok=True)
    path = CACHE / name
    if not path.exists() or digest(path) != sha:
        subprocess.run(['curl.exe', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                        '--retry', '2', '-o', str(path), url], check=True)
    if digest(path) != sha:
        raise ValueError('SHA256 mismatch for ' + name)
    return zipfile.ZipFile(path)


def verify():
    for name, sha in json.loads(Path('scripts/vendor.json').read_text()).items():
        if digest(Path(name)) != sha:
            raise ValueError('Vendor checksum mismatch for ' + name)


def desktop():
    with fetch('node.zip', 'https://nodejs.org/dist/v24.18.0/node-v24.18.0-win-x64.zip',
               '0ae68406b42d7725661da979b1403ec9926da205c6770827f33aac9d8f26e821') as z:
        for src, dest in [('node.exe', 'node.exe'), ('LICENSE', 'licenses/node.txt')]:
            data = z.read('node-v24.18.0-win-x64/' + src)
            # Windows locks node.exe while the desktop server is running.
            if not Path(dest).is_file() or Path(dest).read_bytes() != data:
                Path(dest).write_bytes(data)
    with fetch('naudio.zip', 'https://api.nuget.org/v3-flatcontainer/naudio/1.10.0/naudio.1.10.0.nupkg',
               'e4a80eed41dad794695f9c114432de4667d20bdfa80825aa94d159708cf29217') as z:
        Path('NAudio.dll').write_bytes(z.read('lib/net35/NAudio.dll'))
    compiler = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    flags = [compiler, '/nologo', '/platform:x64', '/codepage:65001', '/optimize+', '/debug-']
    subprocess.run(flags + ['/target:winexe', '/out:BoardLab.exe', '/win32icon:assets/BoardLab.ico',
                            '/reference:System.Windows.Forms.dll', 'Launcher.cs'], check=True)
    subprocess.run(flags + ['/target:exe', '/out:BoardAudio.exe', '/reference:System.Web.Extensions.dll',
                            '/reference:NAudio.dll', 'BoardAudio.cs'], check=True)
    subprocess.run([ROOT / 'node.exe', '--test', 'tests/core.test.mjs'], check=True)


def arm():
    with fetch('unicorn.whl', 'https://files.pythonhosted.org/packages/70/3d/de7be9bd1addabe6d8a1369381f8a080400c349850e978689c5e18287957/unicorn-2.1.4-cp37-abi3-win_amd64.whl',
               'd7107500c64ce5c168fbff6bef9485b5db1350050036f4cea568650cf8bdbdf5') as z:
        for name in z.namelist():
            if name.startswith('unicorn/include/') and name.endswith('.h'):
                z.extract(name, CACHE)
        Path('native/unicorn.dll').write_bytes(z.read('unicorn/lib/unicorn.dll'))
    with fetch('zig.whl', 'https://files.pythonhosted.org/packages/e0/0c/66f4710aedf5544e15779ff9c6e770322986e15daf9299b1a4df0be19e09/ziglang-0.13.0-py3-none-win_amd64.whl',
               'b64b2aa936ebbfeecfbb2611df331a5474edebe1246b98c2f56d6ae4d58b71fc') as z:
        z.extractall(CACHE)
    zig = CACHE / 'ziglang/zig.exe'
    subprocess.run([zig, 'dlltool', '-m', 'i386:x86-64', '-d', 'native/unicorn.def',
                    '-l', '.cache/uc.lib'], check=True)
    subprocess.run([zig, 'cc', '-O2', '-s', '-g0', '-I.cache/unicorn/include', 'native/core.c',
                    '.cache/uc.lib', '-o', 'native/BoardCPU.exe'], check=True)


def toolchains():
    with fetch('avr.zip', 'https://downloads.arduino.cc/tools/avr-gcc-7.3.0-atmel3.6.1-arduino7-i686-w64-mingw32.zip',
               'a54f64755fff4cb792a1495e5defdd789902a2a3503982e81b898299cf39800e') as z:
        z.extractall('tools')
    with fetch('arm.zip', 'https://developer.arm.com/-/media/Files/downloads/gnu/13.3.rel1/binrel/arm-gnu-toolchain-13.3.rel1-mingw-w64-i686-arm-none-eabi.zip',
               'e46fda043c0ce83582bc8db4b3ef85f77f4beb7333344c2f4193c17e1167a095') as z:
        for member in z.infolist():
            if '/' not in member.filename or member.is_dir():
                continue
            member.filename = member.filename.split('/', 1)[1]
            z.extract(member, 'tools/arm')


if __name__ == '__main__':
    verify()
    {'desktop': desktop, 'arm': arm, 'toolchains': toolchains,
     'verify': lambda: print('Dependency hashes verified')}[sys.argv[1]]()
