using UnityEngine;
public sealed partial class DirectorWorkbench
{
    bool m_ShowPortrait;
    void PortraitInspector(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(26),"特写材质",m_ShowPortrait))m_ShowPortrait=!m_ShowPortrait;
        if(!m_ShowPortrait)return;
        var s=actor.portrait??new ActorPortraitSettings();
        if(B(c.Row(26),"眼表反光与虹膜深度",s.eyeSurface))Commit("切换眼部光学层",()=>{s.eyeSurface=!s.eyeSurface;actor.portrait=s;});
        var r=c.Row(44);Num(Part(r,0,2),"irisDepth","虹膜深度 mm",s.irisDepthMm);
        Num(Part(r,1,2),"eyeRough","眼表粗糙度",s.corneaRoughness);
        Num(c.Row(44),"skinDetail","皮肤微法线强度 0–2",s.skinRelief);
        Apply(c,"应用演员特写材质",()=>{s.irisDepthMm=F("irisDepth",s.irisDepthMm,0,2.5f);s.corneaRoughness=F("eyeRough",s.corneaRoughness,.06f,.5f);
            s.skinRelief=F("skinDetail",s.skinRelief,0,2);actor.portrait=s;});
    }
}

