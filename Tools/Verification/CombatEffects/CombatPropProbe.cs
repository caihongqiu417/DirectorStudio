using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

public sealed class CombatPropProbe : MonoBehaviour
{
    [Serializable] sealed class Row{public string test,kind,other;public int frame;public Vector3 point,normal;public float rewindMm;}
    [Serializable] sealed class Report{public List<Row> cases=new List<Row>();public float heldTravelCm;}
    DirectorApp app;DirectorProject doc;CombatCue cue;StageProp wall;string folder;
    readonly Report report=new Report();
    CombatResult At(int frame){
        app.Seek(frame);if(!app.Stage.TryGetCombat(cue.id,out var state))throw new Exception("缺少事件");return state;
    }
    CombatResult Check(string name,string kind){
        var result=At(cue.recover);At(cue.launch-1);var again=At(result.impact);
        var row=new Row{test=name,kind=result.kind,other=result.other,frame=result.impact,point=result.point,normal=result.normal,
            rewindMm=Vector3.Distance(result.point,again.point)*1000};report.cases.Add(row);
        Debug.Log("PROP_SWEEP "+name+" "+result.kind+" "+result.impact+" "+result.point+" "+result.normal);
        if(kind!=result.kind || row.rewindMm>.01f || again.kind!=kind || (kind=="Environment" && result.other!=wall.id))throw new Exception(name);
        return result;
    }
    IEnumerator Start(){
        yield return null;folder=Environment.GetEnvironmentVariable("DIRECTOR_PROP_SWEEP");if(string.IsNullOrEmpty(folder))yield break;
        try{
            app=GetComponent<DirectorApp>();doc=app.Project;cue=doc.combatCues[0];wall=doc.props[0];
            var open=Check("远离道具","Miss");
            var point=Vector3.Lerp(open.origin,open.end,.55f);var pose=Quaternion.LookRotation(open.end-open.origin);
            var middle=point-pose*Vector3.up*(1.55f*wall.scale.y);
            app.Edit("使弹道穿过窗洞",()=>{wall.position=middle;wall.rotation=pose.eulerAngles;});
            Check("非均匀缩放窗洞","Miss");
            Vector3 edge=pose*Vector3.right*(.93f*wall.scale.x);
            app.Edit("右侧实木窗柱迎向弹道",()=>wall.position=middle+edge);
            Check("实木窗柱","Environment");
            var graze=pose*Vector3.right*(.86f*wall.scale.x-cue.radius*.5f);
            app.Edit("球心留在窗洞内，球缘擦过木框",()=>wall.position=middle+graze);
            var clipped=Check("中心线穿洞但半径擦边","Environment");
            if(Vector3.Dot(clipped.normal,pose*Vector3.right)<.12f)throw new Exception("未测到窗柱内沿法线 "+clipped.normal);
            app.Edit("把整扇窗墙佩戴到移远的演员手上",()=>{wall.position=middle+edge;wall.wear.Add(new PropWear{
                id="w",actor="carrier",joint="RightHand",start=0,end=70});});
            Check("持物离开展示初始位置","Miss");

            int middleFrame=cue.launch+Mathf.RoundToInt(.55f*(cue.impact-cue.launch));
            app.Seek(middleFrame);
            if(!app.Stage.TryWearAnchor("carrier","RightHand",out var wrist))throw new Exception("缺腕骨");
            var hand=wall.wear[0];
            app.Edit("将持有人的移动木柱排在技能路径上",()=>{
                wall.position=new Vector3(8,2,7);
                hand.offset=Quaternion.Inverse(wrist.rotation)*(middle+edge-wrist.position);
                hand.rotation=(Quaternion.Inverse(wrist.rotation)*pose).eulerAngles;});
            var touch=Check("手持窗柱移入弹道","Environment");
            var scenery=GetComponent<SetDesigner>();app.Seek(cue.launch);var first=scenery.PropTransform(wall.id).position;
            app.Seek(touch.impact);var last=scenery.PropTransform(wall.id).position;
            report.heldTravelCm=Vector3.Distance(first,last)*100;if(report.heldTravelCm<2)throw new Exception("持有人未实际移动");
            app.Seek(middleFrame);
            if(!app.Stage.TryGetHandPoint("carrier","Right",out var palm))throw new Exception("缺手掌");
            var grip=Quaternion.Inverse(pose)*(palm-middle-edge);
            app.Edit("改成交接前的给出手携带",()=>{
                wall.wear.Clear();
                doc.handoffs.Add(new PropHandoff{id="pass",prop=wall.id,giver="carrier",receiver="b",giverHand="Right",
                    frame=55,carryStart=0,carryEnd=67,approach=5,release=5,followHolderRotation=false,
                    gripLocal=new Vector3(grip.x/wall.scale.x,grip.y/wall.scale.y,grip.z/wall.scale.z)});
            });
            var carrying=Check("交接前随给方主手持有","Environment");
            app.Seek(carrying.impact);
            if(!app.Stage.TryGetContact("pass",out var holder)||holder.owner!="carrier")throw new Exception("实际持有人不符");
            File.WriteAllText(Path.Combine(folder,"道具表面与持物实测.json"),JsonUtility.ToJson(report,true));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(2);}
    }
}
