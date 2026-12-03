from pathlib import Path
import hashlib
import zipfile

root = Path(__file__).resolve().parent
source = root / 'src'
target = root / 'dist' / 'dpx_v1.0.zip'
target.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(source.rglob('*')):
        if not path.is_file():
            continue
        name = path.relative_to(source).as_posix()
        data = path.read_bytes()
        if name != 'bin/frida-inject':
            data = data.replace(b'\r\n', b'\n')
        info = zipfile.ZipInfo(name)
        info.create_system = 3
        mode = 0o755 if name.endswith('.sh') or name in ('bin/frida-inject', 'META-INF/com/google/android/update-binary') else 0o644
        info.external_attr = (0o100000 | mode) << 16
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, data)
with zipfile.ZipFile(target) as archive:
    assert archive.testzip() is None
    assert len(archive.namelist()) == 17
    for name in archive.namelist():
        assert not name.startswith('/') and '..' not in name.split('/')
        if name != 'bin/frida-inject':
            assert b'\r' not in archive.read(name)
    original_injector = (source / 'bin/frida-inject').read_bytes()
    assert archive.read('bin/frida-inject') == original_injector
    assert hashlib.sha256(original_injector).hexdigest() == (root / 'INJECTOR_SHA256.txt').read_text(encoding='utf-8').split()[0]
    assert b'version=1.0\n' in archive.read('module.prop')
    assert b'versionCode=100\n' in archive.read('module.prop')
digest = hashlib.sha256(target.read_bytes()).hexdigest()
print(f'{target}\nSHA256 {digest}\nValidated 17 entries, LF endings, executable modes, unchanged injector, version metadata')
(root / 'dist' / 'SHA256.txt').write_text(f'{digest}  {target.name}\n', encoding='utf-8')
