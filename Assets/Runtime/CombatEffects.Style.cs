using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class StagePlayback
{
    // 释放带取已解算的球心历史。近战时其中也包含实际运动的腕骨，不需要再猜一条弹道。
    internal Vector3 CombatTipAt(CombatCue cue,float frame)
    {
        var path=combatPaths[cue];
        float t=Mathf.Clamp(frame-cue.launch,0,path.result.impact-cue.launch);
        int i=Mathf.FloorToInt(t),j=Math.Min(i+1,path.result.impact-cue.launch);
        return Vector3.Lerp(path.tips[i],path.tips[j],t-i);
    }
}

public sealed partial class CombatEffects
{
    readonly Vector3[] centers=new Vector3[33],widths=new Vector3[33],normals=new Vector3[33];
    readonly List<List<Vector3>> stripNormals=new List<List<Vector3>>();
    readonly List<Vector3> finalNormals=new List<Vector3>();

    internal static void SetStyle(CombatCue cue,string style)
    {
        var fx=cue.effects??(cue.effects=new CombatEffectSettings());
        fx.style=style=="storm"?"storm":style=="crescent"?"crescent":"basic";
        if(fx.style=="basic")return;
        bool storm=fx.style=="storm";
        fx.charge=true;fx.trail=true;fx.impact=true;
        fx.particles=20;
        fx.palette=storm?"9476FC":"5BCDC8";fx.span=storm?.62f:.56f;
        fx.bend=1;fx.roll=0;
        fx.chargeLead=storm?.38f:.46f;fx.trailTime=storm?.31f:.22f;
        fx.chargePeak=storm?.84f:.66f;fx.impactPeak=storm?.18f:.34f;
    }

    int Ink(string hex)
    {
        // 同帧出现的技能各有一组三阶材质。后续作品帧复用已分配的槽，改色会令路径追踪重读材质。
        int slot=paletteSlot++,baseIndex=5+slot*3;
        if(slot==paletteKeys.Count){
            paletteKeys.Add(null);
            foreach(string title in new[]{"技能暗缘","技能主色","技能亮刃"}){
                inks.Add(new Material(inks[0]){name=title});streams.Add(new List<Vector3>());sizes.Add(0);
                stripNormals.Add(new List<Vector3>());
            }
            display.sharedMaterials=inks.ToArray();
        }
        if(paletteKeys[slot]==hex)return baseIndex;
        if(!ColorUtility.TryParseHtmlString("#"+hex,out var hue))hue=new Color(.36f,.80f,.78f);
        paletteKeys[slot]=hex;inkChanged=true;
        var bright=Color.Lerp(hue,Color.white,.77f);
        // 暗缘保持有色的剪影，窄亮刃单独发光，让近白核心在灰背景与暗背景都能辨认。
        void Set(int i,Color baseColor,Color emission){
            var m=inks[baseIndex+i];m.SetColor("_Color",baseColor);m.SetColor("_Glow",emission);m.SetFloat("_Roughness",.30f);
        }
        Set(0,hue*.29f,hue*.045f);
        Set(1,hue*.80f,hue.linear*.85f);
        Set(2,bright,bright.linear*2.05f);
        return baseIndex;
    }

    // 各横截面以三点形成有厚度的带；方向来自世界空间的运动与切面，换摄影机后仍能看到侧边。
    void Band(int ink,int count,float widthFactor,float sideOffset,float lift)
    {
        var output=streams[ink];var shading=stripNormals[ink-5];
        for(int i=0;i<count;i++){
            var tangent=centers[Math.Min(count-1,i+1)]-centers[Math.Max(0,i-1)];
            normals[i]=Vector3.Cross(widths[i],tangent).normalized;
        }
        void Section(int i){
            var w=widths[i];float length=w.magnitude;
            var c=centers[i]+w*sideOffset+normals[i]*(length*lift);
            var span=w*widthFactor;
            output.Add(c-span);output.Add(c+normals[i]*Mathf.Max(.00035f,length*.24f*widthFactor));output.Add(c+span);
            var side=w.normalized;
            shading.Add((-side-normals[i]*.18f).normalized);shading.Add(normals[i]);shading.Add((side-normals[i]*.18f).normalized);
        }
        for(int i=1;i<count;i++){Section(i-1);Section(i);}
    }

    // 同一条刀身的深色背、主色切面和偏在一侧的亮边。两端收尖，中段保留完整轮廓。
    void Blade(int ink,int count)
    {
        // 将刃宽分给三条接边的实体，不用一层发光片盖在背面。反打也能看到亮刃和主色。
        Band(ink,count,.17f,.83f,0);
        Band(ink+1,count,.725f,-.065f,0);
        Band(ink+2,count,.105f,-.895f,0);
    }
    static float Taper(float t)=>.015f+Mathf.Pow(Mathf.Max(0,Mathf.Sin(Mathf.PI*Mathf.Clamp01(t))),.68f);
    static float Envelope(float t,float peak)
    {
        return t<peak?Mathf.SmoothStep(0,1,t/peak):1-Mathf.SmoothStep(0,1,(t-peak)/(1-peak));
    }
    static void Axes(Vector3 axis,float roll,out Vector3 across,out Vector3 upright)
    {
        across=Vector3.Cross(Vector3.up,axis);
        if(across.sqrMagnitude<.0001f)across=Vector3.Cross(Vector3.forward,axis);
        across.Normalize();upright=Vector3.Cross(axis,across).normalized;
        if(roll!=0){var q=Quaternion.AngleAxis(roll,axis);across=q*across;upright=q*upright;}
    }
    void Arc(int ink,Vector3 center,Vector3 u,Vector3 v,float radius,float from,float sweep,float breadth)
    {
        const int n=21;
        for(int i=0;i<n;i++){
            float t=i/(float)(n-1);float a=from+t*sweep;
            var radial=u*Mathf.Cos(a)+v*Mathf.Sin(a);
            centers[i]=center+radius*radial;widths[i]=radial*(breadth*Taper(t));
        }
        Blade(ink,n);
    }
    void CrescentCharge(int ink,Vector3 hand,Vector3 axis,Vector3 u,Vector3 v,float span,float t,float peak)
    {
        float power=Envelope(t,peak);
        float r=span*Mathf.Lerp(.70f,.18f,Mathf.SmoothStep(0,1,t));float spin=-.75f+t*2.8f;
        var center=hand+axis*(span*.12f);
        Arc(ink,center,(u+axis*.86f).normalized,(v+axis*.24f).normalized,r,spin,3.75f,span*(.010f+.062f*power));
        Arc(ink,center-axis*span*.08f,(u-axis*.73f).normalized,(v-axis*.32f).normalized,r*.78f,spin+3.1f,1.8f,span*(.006f+.031f*power));
    }
    void Crescent(int ink,Vector3 point,Vector3 axis,Vector3 across,Vector3 up,float radius,float bank,float bend)
    {
        const int n=27;
        var longAxis=(across*(.76f+bank*.10f)+up*(.65f-bank*.12f)).normalized;
        var tilt=Vector3.Cross(axis,longAxis).normalized;
        for(int i=0;i<n;i++){
            float t=i/(float)(n-1),s=t*2-1;
            // 后弯的两个刃尖和前突的主刃。两端略不对称，使旋向能由静帧读出。
            centers[i]=point+radius*(longAxis*s*(1+.12f*s)-axis*(.10f+.53f*s*s*bend)+tilt*.09f*s*s*s);
            widths[i]=(axis+tilt*.30f).normalized*(radius*.135f*Taper(t));
        }
        Blade(ink,n);
        for(int i=0;i<13;i++){
            float t=i/12f;
            centers[i]=point+radius*(longAxis*(-.77f+t*.76f)-axis*(.48f-.14f*t+.12f*t*t)-tilt*.075f);
            widths[i]=axis*(radius*.045f*Taper(t));
        }
        Band(ink+1,13,1,0,0);
    }

    void Bolt(int ink,Vector3 start,Vector3 end,Vector3 side,Vector3 up,float bend,float width,float phase,bool white)
    {
        const int n=8;
        for(int i=0;i<n;i++){
            float t=i/(float)(n-1),taper=Taper(t);
            // 长短不等的折线使用固定节奏。能量沿线推进时不会因重采随机数而整条跳闪。
            float zig=i==2?1:i==3?-.72f:i==4?-.23f:i==5?.90f:i==6?-.42f:0;
            float along=i==2?.26f:i==3?.35f:i==4?.60f:i==5?.67f:t;
            centers[i]=Vector3.Lerp(start,end,along)+bend*zig*(side*.72f+up*(.77f+.20f*Mathf.Sin(phase+i)))*(i==0||i==n-1?0:1);
            widths[i]=(up+.20f*side).normalized*(width*taper*(1-.26f*t));
        }
        if(white){
            Band(ink,n,.13f,.87f,0);Band(ink+1,n,.55f,-.45f,0);Band(ink+2,n,.32f,.42f,0);
        }else Band(ink+1,n,1,0,0);
    }
    void StormCharge(int ink,Vector3 hand,Vector3 axis,Vector3 u,Vector3 v,float span,float t,float peak)
    {
        float p=Envelope(t,peak),r=span*Mathf.Lerp(.75f,.20f,t);
        var core=hand+axis*(span*.13f);
        Bolt(ink,core+r*(u-.54f*v-axis*.22f),core,u,v,r*.20f,span*(.005f+.030f*p),0,true);
        Bolt(ink,core+r*(-u*.73f-v*.36f-axis*.4f),core,v,u,r*.17f,span*(.004f+.019f*p),.7f,true);
        if(t>.28f)Bolt(ink,core+r*(v*.71f-u*.15f),core,u,-v,r*.11f,span*(.004f+.011f*p),1,false);
    }
    void StormFlight(int ink,Vector3 tail,Vector3 head,Vector3 axis,Vector3 u,Vector3 v,float span,float wave,float bend)
    {
        var distance=(head-tail).magnitude;
        if(distance<.001f)tail=head-axis*span*.12f;
        float r=span*Mathf.Lerp(.32f,1f,Mathf.Clamp01(distance/.75f));
        Bolt(ink,tail,head,u,v,r*.39f*bend,span*.085f,wave,true);
        var fork=Vector3.Lerp(tail,head,.67f);
        Bolt(ink,fork,Vector3.Lerp(tail,head,.19f)+r*(v*.57f+u*.34f),u,v,r*.23f*bend,span*.036f,wave+1.1f,true);
        Bolt(ink,Vector3.Lerp(tail,head,.36f),tail+r*(-u*.53f-v*.28f),v,u,r*.16f*bend,span*.021f,wave-.7f,false);
    }
    void StyledImpact(int ink,CombatCue cue,CombatResult hit,float age)
    {
        var fx=cue.effects;float t=age/fx.lifetime;
        float p=Envelope(t,Mathf.Clamp(fx.impactPeak,.05f,.95f));float r=fx.span*Mathf.Lerp(.13f,1,1-(1-t)*(1-t)*(1-t));
        var normal=hit.normal;Axes(normal,fx.roll,out var u,out var v);
        var center=hit.point+normal*(fx.span*.027f);
        if(fx.style=="crescent"){
            // 两股冲击朝接触面外翻。正面能辨别分开的弧，侧面也能看见厚度和离开皮肤的方向。
            var lead=center+normal*r*.21f;
            Arc(ink,lead,(u*.72f+normal).normalized,(v-normal*.24f).normalized,r,-1.48f+t*.28f,2.75f,
                fx.span*.083f*(.26f+p)*(1-t));
            Arc(ink,lead+normal*r*.20f,(-u*.82f+normal).normalized,(v+normal*.34f).normalized,r*.78f,-1.05f-t*.29f,1.92f,
                fx.span*.051f*(.24f+p)*(1-t));
        }else{
            // 有主次的五个裂口，砍去上方一段，保留受击者颈部与面部轮廓。
            for(int i=0;i<5;i++){
                float a=-.48f+i*1.28f;
                var radial=u*Mathf.Cos(a)+v*Mathf.Sin(a);
                float size=i==0?1.12f:i==1?.72f:i==2?.46f:i==3?.92f:.52f;
                var head=center+radial*(r*size)+normal*(r*(i==0?.67f:i==3?.45f:.27f));
                Bolt(ink,center+radial*(r*.14f),head,Vector3.Cross(normal,radial),normal,r*.13f,fx.span*(i==0?.073f:.041f)*(.18f+p)*(1-t),i,i!=2);
            }
        }
        uint seed=Seed(cue.id);int drops=Mathf.Clamp(fx.particles,0,96);
        for(int i=0;i<drops;i++){
            float a=Random(ref seed)*Mathf.PI*2,far=.55f+.70f*Random(ref seed);
            float life=.39f+.61f*Random(ref seed);
            var dir=(u*Mathf.Cos(a)+v*Mathf.Sin(a)+normal*(.22f+.32f*Random(ref seed))).normalized;
            if(t>=life)continue;
            var head=center+dir*r*far+Vector3.down*(t*t*.13f);
            centers[0]=head-dir*fx.span*(.055f+.075f*far)*(1-t);centers[1]=head;
            widths[0]=u*fx.radius*(1-t)*.25f;widths[1]=u*.0002f;
            Band(ink+2,2,1,0,0);
        }
        if(hit.surface=="Water"||hit.surface=="Ground"||hit.kind=="Block")Impact(cue,hit,age);
    }

    void Styled(CombatCue cue,CombatResult result,StagePlayback stage,int frame,int fps)
    {
        var fx=cue.effects;
        float age=(frame-result.impact)/(float)fps;
        bool impact=fx.impact && result.resolved && result.kind!="Miss" && age>=0 && age<fx.lifetime && result.normal.sqrMagnitude>.5f;
        int first=Mathf.Max(cue.start,cue.launch-Mathf.Max(1,Mathf.RoundToInt(fx.chargeLead*fps)));
        bool charge=fx.charge && frame>=first && frame<cue.launch;
        bool flight=fx.trail && frame>=cue.launch && !result.resolved;
        if(!charge && !flight && !impact)return;

        int ink=Ink(fx.palette);var aim=result.end-result.origin;
        var axis=aim.sqrMagnitude>.0001f?aim.normalized:Vector3.forward;Axes(axis,fx.roll,out var u,out var v);
        if(charge){
            var source=result.origin;
            if(stage.TryGetPoseJoint(cue.attacker,cue.sourceJoint,out var hand,out _))source=hand;
            float t=(frame-first+1)/(float)(cue.launch-first+1);
            if(fx.style=="crescent")CrescentCharge(ink,source,axis,u,v,fx.span,t,Mathf.Clamp(fx.chargePeak,.05f,.95f));
            else StormCharge(ink,source,axis,u,v,fx.span,t,Mathf.Clamp(fx.chargePeak,.05f,.95f));
        }
        if(flight){
            var tail=stage.CombatTipAt(cue,frame-fx.trailTime*fps);var head=result.tip;
            var tangent=head-stage.CombatTipAt(cue,frame-1);
            if(tangent.sqrMagnitude>.000001f){axis=tangent.normalized;Axes(axis,fx.roll,out u,out v);}
            float t=Mathf.InverseLerp(cue.launch,cue.impact,frame);
            if(fx.style=="crescent"){
                Crescent(ink,head,axis,u,v,fx.span*(.62f+.38f*Mathf.SmoothStep(0,1,t*6)),t,fx.bend);
                const int n=12;
                for(int i=0;i<n;i++){
                    float k=i/(float)(n-1);
                    centers[i]=stage.CombatTipAt(cue,Mathf.Lerp(frame-fx.trailTime*fps,frame,k))-.12f*fx.span*axis;
                    widths[i]=(u*.67f+v*.74f)*fx.span*.054f*Taper(k);
                }
                Band(ink+1,n,1,0,0);
            }else StormFlight(ink,tail,head,axis,u,v,fx.span,t*2,fx.bend);
        }
        if(impact)StyledImpact(ink,cue,result,age);
    }
}
