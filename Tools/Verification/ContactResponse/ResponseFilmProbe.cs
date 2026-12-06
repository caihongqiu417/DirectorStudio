using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D ResponseWideFrame()=>CaptureMonitors(1,640,360,_=>{})[0];
}
public sealed class ResponseFilmProbe:MonoBehaviour
{
    IEnumerator Start(){
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            var inputs=Environment.GetEnvironmentVariable("RESPONSE_INPUTS");
            var folder=Environment.GetEnvironmentVariable("RESPONSE_OUTPUT");
            foreach(string cast in new[]{"Einar","Sintel"}){
                app.OpenPath(Path.Combine(inputs,"after-"+cast,"接触后受力.director"));
                var doc=app.Project;var cue=doc.combatCues.Single();var partner=doc.actors.Find(a=>a.id==cue.defender);
                app.Edit("排练全身机位",()=>{
                    var lens=doc.shots[0].keys[0];
                    lens.position=new Vector3(3.6f,1.48f,5.2f);lens.aim=new Vector3(0,.96f,.60f);
                    lens.focal=32;lens.aperture=8;lens.focus=5.4f;cue.strength=1;
                });
                foreach(string placement in new[]{"near","miss"}){
                    if(placement=="miss")app.Edit("搭档错开",()=>{
                        partner.position+=2*Vector3.forward;foreach(var k in partner.path)k.position+=2*Vector3.forward;
                    });
                    string prefix=cast+"-"+placement;
                    for(int f=0;f<doc.duration;f++){
                        app.Seek(f);
                        if(f==cue.impact){
                            app.Stage.TryGetCombat(cue.id,out var s);File.AppendAllText(Path.Combine(folder,"片场.tsv"),prefix+"\t"+s.kind+"\t"+s.impact+"\n");
                        }
                        var image=app.ResponseWideFrame();File.WriteAllBytes(Path.Combine(folder,prefix+"-"+f.ToString("000")+".png"),image.EncodeToPNG());DestroyImmediate(image);
                    }
                }
            }
            Application.Quit();
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
