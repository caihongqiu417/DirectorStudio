using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_ChainPanel,m_ManualChain;
    string m_ChainQuery="",m_NewChainRoot="",m_NewChainTip="",m_ChainSelection="";
    static string ChainLeaf(string path)=>string.IsNullOrEmpty(path)?"未选":path.Split('/').Last();
    void SecondaryInspector(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(27),"衣料与挂件二次运动",m_ChainPanel))m_ChainPanel=!m_ChainPanel;
        if(!m_ChainPanel)return;
        var stage=m_App.Stage;
        var active=actor.secondary;
        if(active!=null)foreach(var item in active)if(B(c.Row(25),(item.enabled?"● ":"○ ")+ChainLeaf(item.root),m_ChainSelection==item.id)){
            m_ChainSelection=item.id;m_Drafts.Clear();
        }
        var q=active?.Find(x=>x.id==m_ChainSelection);
        if(q!=null){
            Small(c,ChainLeaf(q.root)+" → "+ChainLeaf(q.tip));
            if(B(c.Row(27),q.enabled?"已启用骨链模拟":"启用骨链模拟",q.enabled))Commit("切换骨链模拟",()=>q.enabled=!q.enabled);
            string problem=stage.SecondaryIssue(actor.id,q.id);if(problem!="")Small(c,problem);
            var row=c.Row(43);Num(Part(row,0,2),"secW","影响权重 0–1",q.weight);Num(Part(row,1,2),"secF","回弹频率 Hz",q.frequency);
            row=c.Row(43);Num(Part(row,0,2),"secD","阻尼比",q.damping);Num(Part(row,1,2),"secI","惯性 0–1",q.inertia);
            Vector(c,"secWind","世界风加速度（米/秒²）",q.wind);
            Choose(c,"身体碰撞球",q.collision,new[]{"无","Head","Chest"},s=>s=="Head"?"头骨":s=="Chest"?"胸骨":"无",s=>Commit("更换骨链碰撞球",()=>q.collision=s));
            if(q.collision!="无")Num(c.Row(43),"secR","碰撞球半径（米）",q.colliderRadius);
            Apply(c,"应用二次运动参数",()=>{
                q.weight=F("secW",q.weight,0,1);q.frequency=F("secF",q.frequency,.25f,9);
                q.damping=F("secD",q.damping,.05f,2);q.inertia=F("secI",q.inertia,0,1);
                q.wind=ReadVector("secWind",q.wind);q.colliderRadius=F("secR",q.colliderRadius,0,2);
            });
            if(B(c.Row(25),"移除这条骨链"))Commit("移除二次运动",()=>{active.Remove(q);m_ChainSelection="";});
        }
        Section(c,"添加骨链");
        if(B(c.Row(26),m_ManualChain?"手选源骨骼":"按发、衣摆、饰带、尾部名称推荐",m_ManualChain)){m_ManualChain=!m_ManualChain;m_NewChainRoot="";m_ChainQuery="";}
        string[] roots=stage.SecondaryRoots(actor.id,!m_ManualChain);
        if(roots.Length==0){Small(c,m_ManualChain?"源模型没有蒙皮骨骼。":"未识别到适用的命名骨链，可切到手选。");return;}
        if(m_ManualChain){
            Small(c,"按源骨名筛选");m_ChainQuery=GUI.TextField(c.Row(26),m_ChainQuery);
            roots=roots.Where(x=>ChainLeaf(x).IndexOf(m_ChainQuery,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
            if(roots.Length==0){Small(c,"没有匹配项。");return;}
        }
        if(!roots.Contains(m_NewChainRoot))m_NewChainRoot=roots[0];
        Choose(c,"首骨（"+roots.Length+" 项）",m_NewChainRoot,roots,ChainLeaf,s=>{m_NewChainRoot=s;m_NewChainTip="";});
        string[] tips=stage.SecondaryTips(actor.id,m_NewChainRoot);
        if(tips.Length==0){Small(c,"所选骨没有蒙皮后代，换一个首骨。");return;}
        if(!tips.Contains(m_NewChainTip)){string preferred=stage.SuggestedTip(actor.id,m_NewChainRoot);m_NewChainTip=tips.Contains(preferred)?preferred:tips[0];}
        Choose(c,"末骨",m_NewChainTip,tips,ChainLeaf,s=>m_NewChainTip=s);
        if(B(c.Row(28),"添加此骨链",false,true))Commit("添加衣料或挂件骨链",()=>{
            if(actor.secondary==null)actor.secondary=new List<SecondaryChain>();
            var added=new SecondaryChain{id=DirectorProject.Id(),root=m_NewChainRoot,tip=m_NewChainTip};
            actor.secondary.Add(added);m_ChainSelection=added.id;
        });
    }
}

