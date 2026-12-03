using UnityEngine;
using System.Linq;
using System.Collections.Generic;
public sealed partial class DirectorWorkbench
{
    bool m_ShowPortrait;
    string m_SkinSlot="";
    void PortraitInspector(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(26),"特写材质",m_ShowPortrait))m_ShowPortrait=!m_ShowPortrait;
        if(!m_ShowPortrait)return;
        var s=actor.portrait??new ActorPortraitSettings();
        if(m_App.Stage.HasEyeOptics(actor.id)){
        if(B(c.Row(26),"眼表反光与虹膜深度",s.eyeSurface))Commit("切换眼部光学层",()=>{s.eyeSurface=!s.eyeSurface;actor.portrait=s;});
        var r=c.Row(44);Num(Part(r,0,2),"irisDepth","虹膜深度 mm",s.irisDepthMm);
        Num(Part(r,1,2),"eyeRough","眼表粗糙度",s.corneaRoughness);
        Num(c.Row(44),"skinDetail","皮肤微法线强度 0–2",s.skinRelief);
        Apply(c,"应用演员特写材质",()=>{s.irisDepthMm=F("irisDepth",s.irisDepthMm,0,2.5f);s.corneaRoughness=F("eyeRough",s.corneaRoughness,.06f,.5f);
            s.skinRelief=F("skinDetail",s.skinRelief,0,2);actor.portrait=s;});
        }
        Section(c,"皮肤表面间扩散 · 路径追踪");
        var slots=m_App.Stage.PortraitSlots(actor.id);
        if(slots.Length>0){
            if(!slots.Contains(m_SkinSlot))m_SkinSlot=slots[0];
            Choose(c,"原材质槽",m_SkinSlot,slots,x=>x,x=>m_SkinSlot=x);
            bool marked=s.skinSlots!=null && s.skinSlots.Contains(m_SkinSlot);
            if(B(c.Row(26),marked?"已指定为皮肤":"将此材质指定为皮肤",marked))Commit("更改皮肤材质槽",()=>{
                if(s.skinSlots==null)s.skinSlots=new List<string>();if(marked)s.skinSlots.Remove(m_SkinSlot);else s.skinSlots.Add(m_SkinSlot);
                actor.portrait=s;
            });
        }
        if(B(c.Row(26),s.skinDiffusion?"已启用直接布光扩散":"启用直接布光扩散",s.skinDiffusion))Commit("切换皮肤扩散",()=>{s.skinDiffusion=!s.skinDiffusion;actor.portrait=s;});
        if(!s.skinDiffusion)return;
        Num(c.Row(43),"sssMix","原局部漫反射的替换比例 0–1",s.diffusionWeight);
        var rgb=c.Row(43);
        Num(Part(rgb,0,3),"sssR","红 mm",s.diffusionMm.x);Num(Part(rgb,1,3),"sssG","绿 mm",s.diffusionMm.y);Num(Part(rgb,2,3),"sssB","蓝 mm",s.diffusionMm.z);
        Apply(c,"应用皮肤散射距离",()=>{s.diffusionWeight=F("sssMix",s.diffusionWeight,0,1);
            s.diffusionMm=new Vector3(F("sssR",s.diffusionMm.x,.05f,12),F("sssG",s.diffusionMm.y,.05f,12),F("sssB",s.diffusionMm.z,.05f,12));actor.portrait=s;});
    }
}

