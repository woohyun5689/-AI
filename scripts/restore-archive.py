"""Verify and restore CodeCheck split tar archive without overwriting existing data."""
import argparse, hashlib, json, shutil, tarfile, tempfile
from pathlib import Path, PurePosixPath

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets', type=Path, required=True)
    parser.add_argument('--destination', type=Path, required=True)
    args = parser.parse_args()
    manifest = json.loads((args.assets / 'archive-manifest.json').read_text(encoding='utf-8-sig'))
    destination = args.destination.resolve()
    if destination.exists() and any(destination.iterdir()):
        raise SystemExit('Destination must be empty to preserve existing files.')
    parts = manifest['parts']
    if not parts:
        raise SystemExit('No archive parts in manifest.')
    # Temporary concatenation requires free disk space equal to the archive size.
    with tempfile.TemporaryFile(dir=args.assets) as combined:
        for item in parts:
            name = item['name']
            if Path(name).name != name:
                raise SystemExit('Invalid archive part name.')
            source = args.assets / name
            digest = hashlib.sha256()
            size = 0
            with source.open('rb') as stream:
                for chunk in iter(lambda: stream.read(8 * 1024 * 1024), b''):
                    digest.update(chunk)
                    size += len(chunk)
                    combined.write(chunk)
            if size != item['bytes'] or digest.hexdigest() != item['sha256']:
                raise SystemExit('Archive hash mismatch: ' + name)
            print('Verified', name, flush=True)
        combined.seek(0)
        destination.mkdir(parents=True, exist_ok=True)
        with tarfile.open(fileobj=combined, mode='r|') as archive:
            for member in archive:
                relative = PurePosixPath(member.name)
                if relative.is_absolute() or '..' in relative.parts or '\\' in member.name or ':' in member.name:
                    raise SystemExit('Unsafe archive path.')
                target = destination.joinpath(*relative.parts).resolve()
                if not target.is_relative_to(destination):
                    raise SystemExit('Archive path escaped destination.')
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                elif member.isfile():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as source, target.open('xb') as output:
                        shutil.copyfileobj(source, output)
                else:
                    raise SystemExit('Links and special files are not supported.')
        print('Restored to', destination)

if __name__ == '__main__':
    main()
