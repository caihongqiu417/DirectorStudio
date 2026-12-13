from search import local,folder,doc,load,sample,write,sha,sys,subprocess

def check(stage,private):
    out=folder('reopen')
    jobs={}
    for package in sorted(stage.glob('[0-9].directorpack')):
        document=doc(package)
        cue,=document['handoffs']
        assert sha(package)==load(package.with_suffix('.plan.json'))['copy']
        request=dict(actor=cue['receiver'],side=cue['receiverHand'],ticks=list(range(document['duration'])),tag='after')
        jobs['early'+package.stem]=(package,[request])
    assert jobs
    sample(out,private,jobs)
    for name,(package,_) in jobs.items():
        contents=subprocess.check_output(['dotnet',private/'Linear.dll',out/(name+'.bin'),str(doc(package)['duration'])],cwd=out)
        with (out/(name+'.jsonl')).open('xb') as stream:stream.write(contents)
        import json
        print(name,[(line['tick'],len(line['rows'])) for line in map(json.loads,contents.splitlines()) if line['rows']])
    write(out/'source.json',dict(candidate=stage.name))

if __name__=='__main__':check(local(sys.argv[1]),local(sys.argv[2]))
