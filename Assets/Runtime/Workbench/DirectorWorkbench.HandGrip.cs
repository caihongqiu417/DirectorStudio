using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    static readonly string[] GripPresets={"Keep","Hold","Pinch"};
    static readonly string[] CurlPresets={"Keep","Hold"};
    bool showDigitSockets;
    string GripTitle(string pose)=>pose=="Hold"?"自然握持":pose=="Pinch"?"拇食指捏取":"保持原手";
    void TransferGripInspector(DirectorDeskColumn c,PropHandoff q)
    {
        if(B(c.Row(26),"道具随持有手转动",q.followHolderRotation))Commit("切换持物朝向",()=>q.followHolderRotation=!q.followHolderRotation);
        void Finger(string label,string actor,string side,string pose,System.Action<string> set){
            int count=m_App.Stage.GripFingerCount(actor,side);
            if(count==0){Small(c,label+" · 未找到可驱动的指骨");return;}
            bool tips=m_App.Stage.TryGetPinchTips(actor,side,out _,out _);
            Choose(c,label+"握型 · "+count+" 指",pose??"Keep",tips?GripPresets:CurlPresets,GripTitle,x=>Commit("修改"+label+"握型",()=>set(x)));
            if(!tips && pose=="Pinch")Small(c,"捏取需要同时识别拇指和食指。");
        }
        Finger("给方",q.giver,q.giverHand,q.giverGripPose,x=>q.giverGripPose=x);
        Finger("收方",q.receiver,q.receiverHand,q.receiverGripPose,x=>q.receiverGripPose=x);
        if((q.giverGripPose=="Hold"||q.giverGripPose=="Pinch")||(q.receiverGripPose=="Hold"||q.receiverGripPose=="Pinch")){
            var r=c.Row(44);
            Num(Part(r,0,2),"gripGiveWeight","给方握型（0–1）",q.giverGripWeight);
            Num(Part(r,1,2),"gripTakeWeight","收方握型（0–1）",q.receiverGripWeight);
        }
        if(B(c.Row(26),"指尖与道具表面接点",showDigitSockets))showDigitSockets=!showDigitSockets;
        if(showDigitSockets)DigitSockets(c,q);
    }
    void DigitSockets(DirectorDeskColumn c,PropHandoff q)
    {
        var prop=P.props.Find(v=>v.id==q.prop);if(prop==null)return;
        var points=PropSockets.For(prop).Where(v=>!v.join).ToArray();
        string[] ids=new[]{""}.Concat(points.Select(v=>v.id)).ToArray();
        string Title(string id)=>string.IsNullOrEmpty(id)?"仅用握型":points.FirstOrDefault(v=>v.id==id).label??id;
        void Slot(bool giver,int digit,string value,Action<string> set){
            string title=(giver?"给方":"收方")+(digit==0?"拇指":"食指");
            Choose(c,title,value??"",ids,Title,x=>Commit("改"+title+"表面接点",()=>set(x)));
            if(!string.IsNullOrEmpty(value)&&m_App.Stage.TryFingerContact(q.id,giver,digit,out var s)){
                if(!s.found)Small(c,s.problem);
                else if(s.weight>0)Small(c,(s.error>.003f&&s.weight>=.999f?"在当前指骨角度范围还差 ":"指尖距接点 ")+(s.error*100).ToString("0.00")+" cm");
            }
        }
        if(points.Length==0)Small(c,"在道具属性的「表面接点」中先选一个网格表面位置。");
        Choose(c,"给方掌面",q.giverPalmSocket??"",ids,id=>id==""?"沿用握点":Title(id),v=>Commit("选择给方掌面",()=>q.giverPalmSocket=v));
        Choose(c,"收方掌面",q.receiverPalmSocket??"",ids,id=>id==""?"沿用握点":Title(id),v=>Commit("选择收方掌面",()=>q.receiverPalmSocket=v));
        Slot(true,0,q.giverThumbSocket,v=>q.giverThumbSocket=v);Slot(true,1,q.giverIndexSocket,v=>q.giverIndexSocket=v);
        Slot(false,0,q.receiverThumbSocket,v=>q.receiverThumbSocket=v);Slot(false,1,q.receiverIndexSocket,v=>q.receiverIndexSocket=v);
    }
    void ReadTransferGripWeights(PropHandoff q)
    {
        q.giverGripWeight=F("gripGiveWeight",q.giverGripWeight,0,1);
        q.receiverGripWeight=F("gripTakeWeight",q.receiverGripWeight,0,1);
    }
}
