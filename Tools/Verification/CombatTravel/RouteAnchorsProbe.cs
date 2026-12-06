using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class RouteAnchorsProbe : MonoBehaviour
{
    [Serializable] class Audit {public string status;public int[] authored,filled;public float outsideMM,heightMM,yawDegrees;public bool originalKeys,manualEdit,undo,redo;}
    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var result=new Audit();
            var folder=Environment.GetEnvironmentVariable("HIP_TRACE");
            app.OpenPath(Path.Combine(folder,"input","tail.director"));
            var cue=app.Project.combatCues.Single();var actor=app.Project.actors.Find(a=>a.id==cue.attacker);
            app.Edit("设置导演路点",()=>{
                actor.path.Add(new MoveKey{frame=20,position=actor.position+new Vector3(.13f,.05f,-.04f),yaw=108});
                actor.path.Add(new MoveKey{frame=47,position=actor.position+new Vector3(.45f,.24f,-.2f),yaw=145});
            });
            var before=JsonUtility.ToJson(app.Project);
            var original=actor.path.Select(k=>JsonUtility.ToJson(k)).ToArray();
            result.authored=actor.path.Select(k=>k.frame).ToArray();
            var pos=new Vector3[app.Project.duration];var yaw=new float[pos.Length];
            for(int f=0;f<pos.Length;f++)StagePlayback.Route(actor,f,out pos[f],out yaw[f]);
            app.FillCombatMotionRoute(cue);result.status=app.Status;
            result.filled=actor.path.Except(actor.path.Where(k=>result.authored.Contains(k.frame))).Select(k=>k.frame).ToArray();
            result.originalKeys=original.All(s=>actor.path.Any(k=>JsonUtility.ToJson(k)==s));
            for(int f=0;f<pos.Length;f++){
                StagePlayback.Route(actor,f,out var moved,out var heading);
                result.heightMM=Mathf.Max(result.heightMM,1000*Mathf.Abs(pos[f].y-moved.y));
                result.yawDegrees=Mathf.Max(result.yawDegrees,Mathf.Abs(Mathf.DeltaAngle(heading,yaw[f])));
                if(f<cue.start || f>=cue.recover)result.outsideMM=Mathf.Max(result.outsideMM,1000*Vector3.Distance(pos[f],moved));
            }
            var filled=JsonUtility.ToJson(app.Project);app.Undo();result.undo=JsonUtility.ToJson(app.Project)==before;
            app.Redo();result.redo=JsonUtility.ToJson(app.Project)==filled;
            cue=app.Project.combatCues.Single();actor=app.Project.actors.Find(a=>a.id==cue.attacker);
            var key=actor.path.Find(k=>k.frame==15);app.Edit("导演拖走位点",()=>key.position+=new Vector3(.07f,0,-.09f));
            string dragged=JsonUtility.ToJson(app.Project);app.FillCombatMotionRoute(cue);
            result.manualEdit=JsonUtility.ToJson(app.Project)==dragged;
            File.WriteAllText(Path.Combine(folder,"手排路点复核.json"),JsonUtility.ToJson(result,true));
            if(!result.undo||!result.redo||!result.manualEdit||!result.originalKeys||result.filled.Length==0||
               result.heightMM>.01f||result.yawDegrees>.001f||result.outsideMM>.01f)throw new Exception("hand-authored route changed");
            Application.Quit();
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
