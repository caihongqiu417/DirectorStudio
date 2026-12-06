using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Vector2 ResponsePreparation(DirectorProject project,CastActor actor,CombatCue cue,int frame)
    {
        var view=actors[actor.id];
        SampleBody(project,actor,view,frame);
        var hand=view.poseRig.Bone(cue.guardJoint);
        var before=hand.position;
        float coverage=view.GuardArmCoverage(actor,frame,Left(cue.guardJoint));
        ApplyCombatPose(project,actor,view,frame,false);
        return new Vector2(coverage,1000*Vector3.Distance(before,hand.position));
    }
}
public sealed class ResponseMaskProbe:MonoBehaviour
{
    IEnumerator Start(){
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();string folder=Environment.GetEnvironmentVariable("RESPONSE_MASK");
            app.OpenPath(Path.Combine(folder,"无事件.director"));var doc=app.Project;
            var cue=JsonUtility.FromJson<CombatCue>(File.ReadAllText(Path.Combine(folder,"cue.json")));
            var actor=doc.actors.Find(a=>a.id==cue.defender);doc.combatCues.Add(cue);
            var rows=new List<string>();
            void Read(string label,int f,float expected){
                var v=app.Stage.ResponsePreparation(doc,actor,cue,f);
                rows.Add(label+"\t"+f+"\t"+v.x+"\t"+v.y);
                if(Mathf.Abs(v.x-expected)>.0005f || expected==1 && v.y>.1f || expected==0 && f>=7 && v.y<5)
                    throw new Exception(label+" "+v);
            }
            var prep=actor.actions[0];actor.actions.Clear();
            Read("缺少身体轨的程序抬手",8,0);
            var key=new ActorPoseKey{start=3,fadeIn=0,hold=20,fadeOut=0};
            var bend=new JointOffset{joint="LeftForearm",degrees=new Vector3(0,0,25),delayFrames=5};
            key.joints.Add(bend);actor.poses.Add(key);
            Read("前臂尚未到达",7,0);Read("独立前臂关键帧",8,1);
            bend.joint="RightForearm";Read("对侧前臂",8,0);
            actor.poses.Clear();actor.actions.Add(prep);
            prep.region=ActionRegion.Legs;Read("两腿遮罩",8,0);
            prep.region=ActionRegion.RightArm;Read("对侧动作层",8,0);
            prep.region=ActionRegion.LeftArm;Read("同侧动作层",8,1);
            prep.layerWeight=.5f;Read("半幅前臂",8,.5f);
            cue.reactionClip="";prep.layerWeight=1;
            Read("未选接招素材的同侧动作",8,1);
            prep.region=ActionRegion.RightArm;Read("未选接招素材的对侧动作",8,0);
            prep.region=ActionRegion.Legs;Read("未选接招素材的腿动作",8,0);
            actor.actions.Clear();bend.joint="LeftForearm";actor.poses.Add(key);
            Read("未选接招素材的显式前臂姿势",8,1);
            doc.combatCues.Clear();actor.poses.Clear();actor.actions.Add(prep);
            prep.region=ActionRegion.FullBody;prep.layerWeight=1;prep.sourceYawDegrees=0;
            actor.path.Add(new MoveKey{frame=23,position=actor.position+new Vector3(.21f,.04f,.08f),yaw=292});
            string saved=JsonUtility.ToJson(actor);string actorId=actor.id;
            app.Seek(12);var facing=app.Stage.PoseRigForActor(actorId).Bone("Pelvis").rotation;
            app.AlignMotionHeading(actor,prep);app.Seek(12);float yaw=prep.sourceYawDegrees;
            float turned=Quaternion.Angle(facing,app.Stage.PoseRigForActor(actorId).Bone("Pelvis").rotation);
            var after=JsonUtility.FromJson<CastActor>(JsonUtility.ToJson(actor));after.actions[0].sourceYawDegrees=0;
            if(JsonUtility.ToJson(after)!=saved || Mathf.Abs(yaw+100.5858f)>.01f || turned<60)throw new Exception("只对齐源朝向失败 "+yaw+" "+turned);
            app.Undo();if(JsonUtility.ToJson(app.Project.actors.Find(a=>a.id==actorId))!=saved)throw new Exception("撤销失败");
            app.Redo();var aligned=app.Project.actors.Find(a=>a.id==actorId);
            if(Mathf.Abs(aligned.actions[0].sourceYawDegrees-yaw)>.001f)throw new Exception("重做失败");
            string testPath=Path.Combine(folder,"只对齐动作朝向.director");app.SavePath(testPath);app.OpenPath(testPath);
            var restored=app.Project.actors.Find(a=>a.id==actorId);
            if(JsonUtility.ToJson(restored)!=JsonUtility.ToJson(aligned))throw new Exception("保存重开后动作或走位变化");
            rows.Add("调整已有摄制朝向(度)\t"+yaw+"\t画面骨盆朝向改变(度)\t"+turned+"\t导演路点数\t"+restored.path.Count);
            File.WriteAllLines(Path.Combine(folder,"遮罩.tsv"),rows);
            Application.Quit();
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
