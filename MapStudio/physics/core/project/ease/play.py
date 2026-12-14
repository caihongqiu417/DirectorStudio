"""Load approved native and linked packages with the same isolated, instrumented Player."""
import os,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'bundle'))
import player

def main():
    project=player.HOME
    player.AREA=project/'ease'
    fixtures=player.local(player.AREA,sys.argv[1])
    series='retreat' if sys.argv[2].startswith('world-') else 'anglecapture'
    ref=player.local(project/series,sys.argv[2])
    approved=player.read(fixtures/'report.json')
    checks=player.read(ref/'verified.json')
    assert len(approved)==len(checks)
    for entry in checks:
        k=entry['label']
        match,=[r for r in approved if r['i']==k]
        assert match['copy']==entry['copy']==player.sha(ref/(k+'.directorpack'))
        assert match['states']==entry['states']==player.sha(ref/(k+'.states.json'))
        assert match['linked']==player.sha(fixtures/(k+'.directorpack'))
    # Accept the earlier linked clips too. Never take new approvals from a package at open time.
    approved+=player.read(project/'bundle/sample-OZt5dh/report.json')
    if series=='retreat':approved+=player.read(player.AREA/'prepare-uysVqV/report.json')
    for key in ['TEMP','TMP','MAP_DIST','DOTNET_CLI_HOME']:
        os.environ[key]=str(player.AREA)
    engine=player.local(player.AREA,sys.argv[3]) if len(sys.argv)>3 else player.build(
        player.local(player.COMBINED,'private-wapinqvd'),approved,capture=True,guarded=True)
    assert player.read(engine/'adapter.json')['world']
    assert player.read(engine/'adapter.json')['guard']
    out=player.run(engine,fixtures,ref)
    assert (out/'player.log').read_text('utf8').count('WORLD_REVERSE_OK ')==len(checks)

if __name__=='__main__':main()
