"""Independent second preview, protecting the first, approved candidate."""
from experiment import load,write,local,folder,run,doc,sha,sys,json,hashlib,zipfile


def propose(source,windows):
    before=doc(source)
    cue,=before["handoffs"]
    ref=windows[0]["peaks"]
    def cost(candidate):
        peak=candidate["peaks"]
        return (max(0,peak["relativeDeg"]-ref["relativeDeg"])+max(0,peak["wristDeg"]-ref["wristDeg"])+
            .05*candidate["changeMm"]+.05*max(0,peak["palmMm"]-ref["palmMm"]))
    # Wider arm tests provide a comparison. The host accepts only a local wrist edit.
    candidates=[x for x in windows if not x["crossings"] and x["minGap"]>=.25 and
                x["trial"].get("key",{}).get("joints",[{}])[0].get("joint")==cue["receiverHand"]+"Hand"]
    if not candidates:raise ValueError("Keep current package")
    selection=min(candidates,key=cost)
    trial=selection["trial"]
    key=trial["key"]
    assert cue["missOnPurpose"] and trial["actor"]==cue["receiver"] and trial["side"]==cue["receiverHand"]
    assert key["start"]>cue["frame"] and key["fadeIn"]>0 and key["fadeOut"]>0
    assert key["start"]+key["fadeIn"]+key["hold"]+key["fadeOut"]<=cue["carryEnd"]
    actor=next(a for a in before["actors"] if a["id"]==trial["actor"])
    assert all(p["id"]!=key["id"] for p in actor["poses"])
    actor["poses"].append(key)
    out=folder("latecopy")
    print(out,trial["tag"],flush=True)
    with zipfile.ZipFile(source) as archive:
        files={f.filename:archive.read(f) for f in archive.infolist()}
    files.pop("package.sha256")
    files["project.director"]=json.dumps(before,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()
    files["package.sha256"]="".join(hashlib.sha256(raw).hexdigest()+"  "+path+"\n" for path,raw in files.items()).encode()
    result=out/source.name
    with zipfile.ZipFile(result,"x",compression=zipfile.ZIP_DEFLATED) as archive:
        for path,raw in files.items():archive.writestr(path,raw)
    assert before==doc(result)
    write(out/(source.stem+".plan.json"),dict(source=sha(source),copy=sha(result),
        edits=[dict(actor=actor["id"],side=trial["side"],cueId=cue["id"],key=key)]))
    return result


if __name__=="__main__":
    stage=local(sys.argv[1])
    items={}
    for input_file in sorted(stage.glob("early*.directorpack")):
        label=input_file.stem
        preview=propose(input_file,load(stage/(label+".windows.json")))
        original=doc(input_file)
        cue,=original["handoffs"]
        for tag,file in (("before",input_file),("after",preview)):
            task=dict(tag=tag,actor=cue["giver"],side=cue["giverHand"],ticks=list(range(original["duration"])))
            items[label+"-"+tag]=(file,[task])
    run(local(load(stage/"run.json")["engine"]),"latecheck",items,True)
