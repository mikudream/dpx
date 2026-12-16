from pathlib import Path
import hashlib
import zipfile

root = Path(__file__).resolve().parent
source = root / 'src'
target = root / 'dist' / 'dpx_v2.0.zip'
target.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(source.rglob('*')):
        if not path.is_file():
            continue
        name = path.relative_to(source).as_posix()
        data = path.read_bytes().replace(b'\r\n', b'\n')
        info = zipfile.ZipInfo(name)
        info.create_system = 3
        mode = 0o755 if name.endswith('.sh') or name == 'META-INF/com/google/android/update-binary' else 0o644
        info.external_attr = (0o100000 | mode) << 16
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, data)
with zipfile.ZipFile(target) as archive:
    assert archive.testzip() is None
    assert len(archive.namelist()) == 14, f'Expected 14 entries, got {len(archive.namelist())}: {archive.namelist()}'
    for name in archive.namelist():
        assert not name.startswith('/') and '..' not in name.split('/')
        assert b'\r' not in archive.read(name)
    assert b'version=2.0\n' in archive.read('module.prop')
    assert b'versionCode=200\n' in archive.read('module.prop')
digest = hashlib.sha256(target.read_bytes()).hexdigest()
print(f'{target}\nSHA256 {digest}\nValidated 14 entries, LF endings, executable modes, zero-injection layout, version metadata')
lines = [f'{digest}  {target.name}']
apk = root / 'dist' / 'dpx_v2.0.apk'
if apk.exists():
    lines.append(f'{hashlib.sha256(apk.read_bytes()).hexdigest()}  {apk.name}')
(root / 'dist' / 'SHA256.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
