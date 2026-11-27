from pathlib import Path
import hashlib
import json

source = Path('D:/tlw-v3')
destination = Path('D:/tlw-240fps-20261128')
roots = ['src', 'public', 'specs', 'tools']
manifest = hashlib.sha256()
count = total = 0
bad = []
for root in roots:
    for path in sorted((source / root).rglob('*')):
        if not path.is_file():
            continue
        relative = path.relative_to(source)
        copied = destination / relative
        original_hash = hashlib.sha256(path.read_bytes()).hexdigest()
        copied_hash = hashlib.sha256(copied.read_bytes()).hexdigest() if copied.exists() else None
        count += 1
        total += path.stat().st_size
        manifest.update((relative.as_posix() + original_hash).encode())
        if original_hash != copied_hash:
            bad.append(relative.as_posix())
result = dict(source=str(source), destination=str(destination), roots=roots, files=count, bytes=total, mismatches=bad, sourceManifestSha256=manifest.hexdigest())
(destination / 'loop/optimization-20261128/copy-verification.json').write_text(json.dumps(result, indent=2))
print(json.dumps(result))
assert not bad
