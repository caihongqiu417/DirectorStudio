"""Lossless storage for large private captures. Only remove scratch streams after verified round-trip."""
from probe import *
from compression import zstd
def packed(file):return file.with_name(file.name+'.zst')
def open_stream(file):
    return file.open('rb') if file.exists() else zstd.open(packed(file),'rb')
def compact(out,only=None):
    assert out.name.startswith('mesh-') and out.resolve().parent==AREA
    job=read(out/'run.json')
    assert job['kind']=='mesh' and job['nullGfx']
    for k,meta in job['sources'].items():
        if only is not None and k!=only:continue
        assert k.isdigit() and digest(out/(k+'.directorpack'))==meta['copy']
        for suffix in ['.sweep.json','.bin']:
            file=out/(k+suffix)
            dst=packed(file)
            if dst.exists() and not file.exists():continue
            assert file.resolve().parent==out and not file.is_symlink()
            checksum=digest(file)
            if suffix=='.bin':assert checksum==meta['vertices']
            with file.open('rb') as src,zstd.open(dst,'xb',level=7) as archive:
                shutil.copyfileobj(src,archive,length=1024*1024)
            with zstd.open(dst,'rb') as stream:
                if hashlib.file_digest(stream,'sha256').hexdigest()!=checksum:raise ValueError('Archive validation failed')
            recovered=dst.with_suffix('.proof.json')
            write(recovered,dict(original=checksum,zstd=digest(dst),bytes=file.stat().st_size))
            # Both formats store exactly the same bytes, including every frame header.
            if digest(file)!=checksum:raise ValueError('Changed scratch stream')
            file.unlink()
            print(dst,dst.stat().st_size,flush=True)
if __name__=='__main__':compact(local(sys.argv[1]))
