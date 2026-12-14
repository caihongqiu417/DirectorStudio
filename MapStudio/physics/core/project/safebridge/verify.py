"""Read-only verification of the compile smoke test. No assembly loading."""
from collections import Counter
from pathlib import Path
import argparse
import json
import re

from build import ADAPTER, PROJECT, digest, require


def verify(job, host):
    job, host = job.resolve(strict=True), host.resolve(strict=True)
    report = json.loads((job/'result.json').read_bytes())
    require(host.name == report['host'], 'Wrong host')
    require(report['returnCode'] == report['errors'] == 0, 'Compiler failed')
    for name, path in [('assembly', job/'Assembly-CSharp.dll'), ('response', job/'build.rsp'),
                       ('log', job/'build.log'), ('guard', job/'sources/SaveGuard.cs'),
                       ('guard', PROJECT/'saveguard/SaveGuard.cs'), ('adapter', ADAPTER),
                       ('builder', Path(__file__).with_name('build.py')),
                       ('oldResponse', host/'build.rsp'),
                       ('oldAssembly', host/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')]:
        require(digest(path) == report[name], path)
    def rows(p):
        return (p/'build.rsp').read_text('utf-8-sig').splitlines()
    original_refs = [s for s in rows(host) if s.startswith('-r:')]
    require(len(original_refs) == report['references'] and
            original_refs == [s for s in rows(job) if s.startswith('-r:')], 'Different assembly references')
    inputs = [Path(s[1:-1]) for s in rows(job) if s.startswith('"')]
    require(len(inputs) == report['sourceCount'] and
            all(p.resolve(strict=True).is_relative_to(job/'sources') for p in inputs), 'Unexpected source')
    require(not list(job.rglob('*.exe')), 'Executable copied')
    require(list(job.rglob('*.dll')) == [job/'Assembly-CSharp.dll'], 'Unexpected assembly copy')
    symbols = (job/'Assembly-CSharp.dll').read_bytes()
    for name in [b'SaveGuard', b'HasTopLevelArm', b'RequireOrdinary', b'LinkedArm', b'ApprovedArm', b'DirectorApp']:
        require(name in symbols, name)
    def warnings(directory):
        return Counter(re.findall(rb'([^\r\n]+\.cs\(\d+,\d+\)): warning (CS\d+)',
                                  (directory/'build.log').read_bytes()))
    current = warnings(job)
    require(sum(current.values()) == report['warnings'], 'Warning count')
    require(current == warnings(host), 'Changed warning locations or codes')
    print('Verified', len(inputs), 'inputs,', len(original_refs), 'references,',
          report['warnings'], 'unchanged warnings and zero errors.')


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('job', type=Path)
    cli.add_argument('host', type=Path)
    args = cli.parse_args()
    verify(args.job, args.host)
