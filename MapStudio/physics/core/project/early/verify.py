"""Round-trip a non-destructive candidate through the real package reader."""
import subprocess
import sys
from experiment import ORIGINAL, HERE, EARLY, folder, load, local, run, doc

if __name__=="__main__":
    refined=local(sys.argv[1])
    engine=local(load(refined/"run.json")["engine"])
    candidate=folder("candidate")
    print(candidate,flush=True)
    subprocess.run(["node","--single-threaded",HERE/"preview.mjs",refined.name,candidate.name],
                   cwd=EARLY,check=True)
    tasks={}
    for index in range(2):
        for variant,source in (("before",ORIGINAL/f"{index}.directorpack"),
                               ("after",candidate/f"early{index}.directorpack")):
            data=doc(source)
            cue,=data["handoffs"]
            trials=[dict(tag=variant,actor=cue["giver"],side=cue["giverHand"],ticks=list(range(data["duration"])))]
            tasks[f"early{index}-{variant}"]=(source,trials)
    run(engine,"validation",tasks,True)
