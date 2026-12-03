using UnityEngine;

public sealed partial class DirectorApp
{
    public PropFinishes PropMaterials(string id)
    {
        var tr=scenery.PropTransform(id);
        if(tr==null)return null;
        var finishes=tr.GetComponent<PropFinishes>();
        return finishes!=null?finishes:tr.gameObject.AddComponent<PropFinishes>();
    }
    void EvaluateFinishes(DirectorProject doc)
    {
        foreach(var prop in doc.props)
        {
            var root=scenery.PropTransform(prop.id);if(root==null)continue;
            var finishes=root.GetComponent<PropFinishes>();
            if(prop.finishes!=null && prop.finishes.Count>0 && finishes==null)finishes=root.gameObject.AddComponent<PropFinishes>();
            if(finishes!=null)finishes.Apply(prop.finishes);
        }
    }
}

public sealed partial class DirectorWorkbench
{
    string m_SurfaceSlot="",m_SurfaceProp="";
    void GLBMaterials(DirectorDeskColumn c,StageProp prop)
    {
        if(!PropGlb.IsReference(prop.asset))return;
        var instance=m_App.PropMaterials(prop.id);if(instance==null)return;
        Section(c,"模型材质");
        if(m_SurfaceProp!=prop.id){m_SurfaceProp=prop.id;m_SurfaceSlot="";}
        foreach(var slot in instance.Slots)if(B(c.Row(25),slot.name,m_SurfaceSlot==slot.name)){m_SurfaceSlot=slot.name;m_Drafts.Clear();}
        Material source=null;
        foreach(var item in instance.Slots)if(item.name==m_SurfaceSlot){source=item;break;}
        if(source==null)return;
        var current=prop.finishes?.Find(v=>v.slot==m_SurfaceSlot);
        var col=current==null?source.GetColor("_Color"):current.tint;
        float rough=current==null?source.GetFloat("_Roughness"):current.roughness;
        float metal=current==null?source.GetFloat("_Metal"):current.metallic;
        var row=c.Row(45);Int(Part(row,0,3),"matR","红",Mathf.RoundToInt(col.r*255));
        Int(Part(row,1,3),"matG","绿",Mathf.RoundToInt(col.g*255));Int(Part(row,2,3),"matB","蓝",Mathf.RoundToInt(col.b*255));
        row=c.Row(45);Num(Part(row,0,2),"matRough","粗糙度 0–1",rough);Num(Part(row,1,2),"matMetal","金属度 0–1",metal);
        Apply(c,"应用到这个道具",()=>{
            var next=current??new PropFinish{slot=m_SurfaceSlot};
            next.tint=new Color(I("matR",Mathf.RoundToInt(col.r*255),0,255)/255f,I("matG",Mathf.RoundToInt(col.g*255),0,255)/255f,I("matB",Mathf.RoundToInt(col.b*255),0,255)/255f,col.a);
            next.roughness=F("matRough",rough,0,1);next.metallic=F("matMetal",metal,0,1);
            if(current==null){if(prop.finishes==null)prop.finishes=new System.Collections.Generic.List<PropFinish>();prop.finishes.Add(next);}
        });
        if(source.HasProperty("_AnisoStrength")){
            bool overridden=current!=null && current.fiberOverride;
            float strength=overridden?current.fiberStrength:source.GetFloat("_AnisoStrength");
            float degrees=overridden?current.fiberDegrees:source.GetFloat("_AnisoRotation")*Mathf.Rad2Deg;
            row=c.Row(45);Num(Part(row,0,2),"propFiber","各向异性 0–1",strength);Num(Part(row,1,2),"propAxis","切线方向 °",degrees);
            Apply(c,"应用方向高光",()=>{
                var next=current??new PropFinish{slot=m_SurfaceSlot,tint=col,roughness=rough,metallic=metal};
                next.fiberOverride=true;next.fiberStrength=F("propFiber",strength,0,1);next.fiberDegrees=F("propAxis",degrees,-360,360);
                if(current==null){if(prop.finishes==null)prop.finishes=new System.Collections.Generic.List<PropFinish>();prop.finishes.Add(next);}
            });
            if(overridden && B(c.Row(25),"恢复素材高光"))Commit("恢复高光",()=>current.fiberOverride=false);
        }
        if(current!=null)
        {
            if(B(c.Row(27),current.keepPattern?"沿用原金属粗糙纹理":"统一金属与粗糙度",current.keepPattern))
                Commit("切换表面分布",()=>current.keepPattern=!current.keepPattern);
            if(B(c.Row(25),"恢复原材质"))Commit("恢复原始模型材质",()=>prop.finishes.Remove(current));
        }
    }
}