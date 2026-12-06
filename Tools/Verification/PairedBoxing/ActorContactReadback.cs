using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 仅在私有测量 Player 收到输出目录时执行。普通工作台的作者操作和保存由窗口测试完成。
public sealed class ActorContactReadback : MonoBehaviour
{
    [Serializable] sealed class Frame
    {
        public Vector3[] position;
        public Quaternion[] rotation;
        public string outcome;
        public int impact, effects;
        public bool resolved;
    }

    [Serializable] sealed class Take
    {
        public string[] joints={"Pelvis","Chest","Head","LeftHand","RightHand","LeftFoot","RightFoot"};
        public int fps;
        public List<Frame> frames=new List<Frame>();
    }

    IEnumerator Start()
    {
        string output=Environment.GetEnvironmentVariable("DIRECTOR_QA_ACTOR_CONTACT");
        if(string.IsNullOrEmpty(output))yield break;
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            var doc=app.Project;
            var snapshot=new Take{fps=doc.fps};
            int count=doc.actors.Count*snapshot.joints.Length;
            for(int f=0;f<doc.duration;f++){
                app.Seek(f);
                var sample=new Frame{position=new Vector3[count],rotation=new Quaternion[count],impact=-1};
                int index=0;
                foreach(var actor in doc.actors)foreach(string joint in snapshot.joints){
                    if(!app.Stage.TryGetPoseJoint(actor.id,joint,out sample.position[index],out sample.rotation[index]))
                        throw new InvalidDataException(actor.name+" 缺少 "+joint);
                    index++;
                }
                if(doc.combatCues.Count>0 && app.Stage.TryGetCombat(doc.combatCues[0].id,out var hit)){
                    sample.outcome=hit.kind;sample.impact=hit.impact;sample.resolved=hit.resolved;
                    var effects=app.GetComponentInChildren<CombatEffects>();
                    if(effects!=null)sample.effects=effects.Count;
                }
                snapshot.frames.Add(sample);
            }
            File.WriteAllText(output,JsonUtility.ToJson(snapshot));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(2);}
    }
}
