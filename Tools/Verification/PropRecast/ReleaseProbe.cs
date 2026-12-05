using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed class ReleaseProbe : MonoBehaviour
{
    [Serializable] class Row
    {
        public string mode;public int frame;
        public Vector3 palm,wrist,elbow,shoulder,prop;
        public Quaternion wristRotation,elbowRotation,propRotation;
    }
    [Serializable] class Report {public List<Row> rows=new List<Row>();}
    [Serializable] class BodyRow {public int frame;public string mode;public float forwardDegrees;}
    [Serializable] class BodyReport {public List<BodyRow> rows=new List<BodyRow>();}

    IEnumerator Start()
    {
        yield return null;
        string packageDir=Environment.GetEnvironmentVariable("PROP_RECAST_PACKS");
        if(!string.IsNullOrEmpty(packageDir)){
            var client=GetComponent<DirectorApp>();
            foreach(string name in new[]{"罗盘","青釉杯"}){
                try{
                    string source=Path.Combine(packageDir,name+"·双人交接.directorpack");
                    string local=ProjectPackage.Unpack(source,Environment.GetEnvironmentVariable("PROP_RECAST_TEST_DOCS"),
                                                       System.Threading.CancellationToken.None);
                    var bundled=ProjectPackage.OpenLocal(local);
                    if(bundled.actors.Count!=2)throw new IOException("演员不齐");
                    client.OpenPath(local);
                    if(client.ProjectPath!=local || client.Project.handoffs.Count!=1)throw new IOException(client.Status);
                    var cue=client.Project.handoffs[0];client.Seek(cue.frame);
                    if(!client.Stage.TryGetContact(cue.id,out var state)||state.owner!=cue.receiver)throw new IOException("作品包打开后持有人错误");
                    Debug.Log("RECAST_PACK_OPEN "+name+" "+cue.frame+" "+state.owner);
                }catch(Exception error){Debug.LogException(error);Application.Quit(1);yield break;}
            }
            Application.Quit(0);yield break;
        }
        try{
            var app=GetComponent<DirectorApp>();
            var doc=app.Project;var original=doc.handoffs[0];
            string torsoPath=Environment.GetEnvironmentVariable("PROP_GIVER_CHECK");
            if(!string.IsNullOrEmpty(torsoPath)){
                var giver=doc.actors.Find(a=>a.id==original.giver);
                var shot=new BodyReport();
                var axis=Quaternion.Euler(0,giver.yaw,0)*Vector3.forward;
                foreach(string mode in new[]{"原交接","原动作","片库站姿"}){
                    if(mode=="原动作")doc.handoffs.Clear();
                    if(mode=="片库站姿")giver.actions.Clear();
                    app.Stage.Prepare(doc);
                    var g=app.Stage.PoseRigForActor(giver.id);
                    foreach(int f in new[]{0,16,24,31,40,44,48,51}){
                        app.Seek(f);
                        var torso=g.Bone("Head").position-g.Bone("Pelvis").position;
                        shot.rows.Add(new BodyRow{mode=mode,frame=f,
                            forwardDegrees=Mathf.Atan2(Vector3.Dot(torso,axis),torso.y)*Mathf.Rad2Deg});
                    }
                }
                File.WriteAllText(torsoPath,JsonUtility.ToJson(shot,true));
                Application.Quit(0);yield break;
            }
            var rig=app.Stage.PoseRigForActor(original.receiver);
            var arm=rig.arms[original.receiverHand];
            var hand=arm.hand;var lower=arm.elbow;var upper=arm.shoulder;
            var report=new Report();
            bool candidate=Environment.GetEnvironmentVariable("PROP_RELEASE_CANDIDATE")=="1";
            var modes=candidate?new[]{"候选交接"}:new[]{"演员原表演","原交接","延长收手"};
            foreach(string mode in modes){
                doc.handoffs.Clear();
                if(mode!="演员原表演")doc.handoffs.Add(original);
                original.release=mode=="延长收手"?28:16;
                app.Stage.Prepare(doc);
                var prop=GetComponent<SetDesigner>().PropTransform(original.prop);
                for(int f=22;f<doc.duration;f++){
                    app.Seek(f);
                    app.Stage.TryGetHandPoint(original.receiver,original.receiverHand,out var palm);
                    report.rows.Add(new Row{mode=mode,frame=f,palm=palm,wrist=hand.position,elbow=lower.position,shoulder=upper.position,
                        prop=prop.position,wristRotation=hand.rotation,elbowRotation=lower.rotation,propRotation=prop.rotation});
                }
            }
            File.WriteAllText(Environment.GetEnvironmentVariable("PROP_RELEASE_DATA"),JsonUtility.ToJson(report));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
