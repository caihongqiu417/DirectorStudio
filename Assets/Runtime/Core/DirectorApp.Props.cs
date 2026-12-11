using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    /// <summary>将当前求值的变换写为独立关键帧，不覆盖道具的初始变换。</summary>
    internal void WritePropKey(StageProp prop, int frame)
    {
        if (!Project.props.Contains(prop) || frame < 0 || frame >= Project.duration ||
            prop.motion?.Exists(key => key.frame == frame) == true)
        {
            return;
        }

        PropAnimation.SampleEuler(prop, frame, out var position, out var rotation, out var scale);
        Edit("记录道具变换", () =>
        {
            if (prop.motion == null) prop.motion = new System.Collections.Generic.List<PropTransformKey>();
            prop.motion.Add(new PropTransformKey
            {
                frame = frame,
                position = position,
                rotation = rotation,
                scale = scale
            });
            prop.motion.Sort((left, right) => left.frame.CompareTo(right.frame));
        });
    }

    internal void PlaceHandoff(StageProp prop, CastActor giver, CastActor receiver)
    {
        if (!Project.props.Contains(prop) || !Project.actors.Contains(giver) ||
            !Project.actors.Contains(receiver) || giver == receiver || Exporting)
        {
            return;
        }

        Run(() =>
        {
            var cue = MakeHandoff(prop, giver.id, receiver.id, Frame);
            if ((long)cue.frame + cue.release >= 86400)
            {
                throw new InvalidOperationException("道具交接超出作品帧范围。");
            }

            SaveHandoff(cue);
            Seek(cue.frame);
        });
    }

    public void PickProp(Action<StageProp> inserted)
    {
        ChooseModel("导入道具模型", result=>inserted(ImportPropGlb(result.glbPath, result.sourceName)));
    }

    internal StageProp ImportPropGlb(string file,string sourceName)
    {
        string asset=PropGlb.Import(file);
        var prop=new StageProp{id=DirectorProject.Id(),asset=asset,name=Path.GetFileNameWithoutExtension(sourceName)};
        Edit("导入道具模型",()=>Project.props.Add(prop));
        return prop;
    }

    public void ReplacePropModel(StageProp prop)
    {
        if(prop==null)return;
        string id=prop.id;
        ChooseModel("更换道具模型",result=>{
            if(!Project.props.Exists(p=>p.id==id)){Status="原道具已移除";return;}
            ReplacePropAsset(id,PropGlb.Import(result.glbPath));
        });
    }

    // 片场里选的模型和文件导入走同一项撤销。表演、手工接点和材质覆盖都属于原道具实例。
    public void ReplacePropAsset(string propId,string asset)
    {
        var prop=Project.props.Find(p=>p.id==propId);
        if(prop==null){Status="原道具已移除";return;}
        if(prop.asset!=asset)Edit("已更换「"+prop.name+"」的模型",()=>prop.asset=asset);
    }

    // 点选命中的坐标和外法线均在道具局部空间；有名字的握面同时供其他同名引用使用。
    public void SetHandoffGripSurface(string handoffId,bool giver,Vector3 localPoint,Vector3 localNormal)
    {
        var cue=Project.handoffs?.Find(q=>q.id==handoffId);
        if(cue==null)return;
        var prop=Project.props.Find(p=>p.id==cue.prop);
        if(prop==null)return;
        string socket=giver?cue.giverPalmSocket:cue.receiverPalmSocket;
        Edit(giver?"已校准给方握面":"已校准收方握面",()=>{
            if(!string.IsNullOrEmpty(socket)){
                if(!PropSockets.Find(prop,socket,out var point))point=new PropSocket(socket,socket,localPoint,localNormal);
                point.position=localPoint;point.forward=localNormal;PropSockets.Set(prop,point);
            }else if(giver){
                cue.gripLocal=localPoint;cue.giverGripNormal=localNormal;
            }else{
                cue.receiverGripLocal=localPoint;cue.receiverGripNormal=localNormal;
            }
            if(!giver)cue.separateGrips=true;
        });
    }

    public bool PropBounds(string id,out Bounds bounds)
    {
        var root=scenery.PropTransform(id);bounds=default;
        if(root==null)return false;
        bool found=false;
        foreach(var renderer in root.GetComponentsInChildren<Renderer>())
        {
            if(!renderer.enabled)continue;
            if(found)bounds.Encapsulate(renderer.bounds);else{bounds=renderer.bounds;found=true;}
        }
        return found;
    }
}
