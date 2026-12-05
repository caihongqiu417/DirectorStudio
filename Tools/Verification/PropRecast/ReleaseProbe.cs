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

    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            var doc=app.Project;var original=doc.handoffs[0];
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
