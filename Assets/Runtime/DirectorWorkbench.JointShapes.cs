using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_JointShapesOpen;
    string m_ShapeDriverId="",m_PivotFilter="";
    void JointShapeInspector(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(28),"关节驱动修形",m_JointShapesOpen))m_JointShapesOpen=!m_JointShapesOpen;
        if(!m_JointShapesOpen)return;
        var rig=m_App.Stage.JointShapes(actor.id);
        if(rig==null)return;
        var drivers=actor.shapeDrivers;
        if(drivers!=null)foreach(var driver in drivers)
            if(B(c.Row(26),(driver.enabled?"● ":"○ ")+ChainLeaf(driver.joint)+" → "+driver.shape,m_ShapeDriverId==driver.id))
            {m_ShapeDriverId=driver.id;m_Drafts.Clear();m_PivotFilter="";}
        var d=drivers?.Find(x=>x.id==m_ShapeDriverId)??drivers?.FirstOrDefault();
        if(rig.pivots.Length==0||rig.shapeNames.Length==0)
            Small(c,"需导入至少三骨相连、带作者修形的角色。");
        else if(B(c.Row(27),"＋ 添加角度驱动"))
        {
            var pivot=rig.preferredPivot;
            var item=new JointShapeDriver{id=DirectorProject.Id(),joint=pivot,parent=rig.Ends(pivot,true)[0],
                child=rig.Ends(pivot,false)[0],shape=rig.shapeNames[0]};
            Commit("添加关节修形",()=>{if(actor.shapeDrivers==null)actor.shapeDrivers=new List<JointShapeDriver>();actor.shapeDrivers.Add(item);});
            m_ShapeDriverId=item.id;m_PivotFilter="";d=item;
        }
        if(d==null)return;
        if(B(c.Row(26),d.enabled?"修形已启用":"修形已关闭",d.enabled))Commit("切换关节修形",()=>d.enabled=!d.enabled);
        if(rig.Measure(d,out var bend,out var weight))Small(c,"当前弯曲 "+bend.ToString("0.0")+"°　驱动贡献 "+weight.ToString("0%"));
        else Small(c,"请选择有效源骨和形态。重合骨点无法量角。");
        Small(c,"筛选关节名");m_PivotFilter=GUI.TextField(c.Row(25),m_PivotFilter,m_Skin.Field);
        var pivots=rig.pivots.Where(p=>ChainLeaf(p).IndexOf(m_PivotFilter,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
        Choose(c,"弯曲关节",d.joint,pivots,ChainLeaf,p=>Commit("切换弯曲关节",()=>{
            d.joint=p;d.parent=rig.Ends(p,true)[0];d.child=rig.Ends(p,false)[0];
        }));
        Choose(c,"近端骨点",d.parent,rig.Ends(d.joint,true),ChainLeaf,p=>Commit("选择近端骨点",()=>d.parent=p));
        Choose(c,"远端骨点",d.child,rig.Ends(d.joint,false),ChainLeaf,p=>Commit("选择远端骨点",()=>d.child=p));
        Choose(c,"驱动的源形态",d.shape,rig.shapeNames,v=>v,v=>Commit("选择修形网格通道",()=>d.shape=v));
        var row=c.Row(45);Num(Part(row,0,2),"shapeStart","起始角（°）",d.startAngle);Num(Part(row,1,2),"shapePeak","峰值角（°）",d.peakAngle);
        Num(c.Row(45),"shapeStrength","峰值强度（0–1）",d.strength);
        if(B(c.Row(28),"应用角度和强度"))
        {
            if(m_Invalid.Count>0){Remember("请检查数值输入。");return;}
            float start=F("shapeStart",d.startAngle,0,180),peak=F("shapePeak",d.peakAngle,0,180),strength=F("shapeStrength",d.strength,0,1);
            if(Mathf.Abs(start-peak)<.0001f){Remember("起始角与峰值角必须不同。");return;}
            Commit("修改修形驱动范围",()=>{d.startAngle=start;d.peakAngle=peak;d.strength=strength;});
        }
        Small(c,"伸直为 0°。达到峰值后保持强度。");
        if(B(c.Row(26),"删除此修形驱动"))Commit("删除修形驱动",()=>actor.shapeDrivers.Remove(d));
    }
}
