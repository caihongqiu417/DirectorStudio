using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal List<Texture2D> PhotographAngles(FilmShot source,CameraKey sample,Vector3[] positions)
    {
        var trial=source==null?new FilmShot{id=DirectorProject.Id(),start=Frame}:JsonUtility.FromJson<FilmShot>(JsonUtility.ToJson(source));
        var key=trial.keys.Find(k=>k.frame==Frame);
        if(key==null){key=JsonUtility.FromJson<CameraKey>(JsonUtility.ToJson(sample));key.frame=Frame;trial.keys.Add(key);}
        var preview=Project.PreviewWithCamera(source,trial);
        // 每个候选都走同帧的摄影机、对视、景深与画风流程。原作品只在导演采用后写入。
        return CaptureMonitors(positions.Length,384,320,i=>{key.position=positions[i];EvaluateScene(preview,Frame);});
    }
}

public sealed partial class DirectorWorkbench
{
    List<Texture2D> angleImages;
    Vector3[] anglePositions;
    int angleStep=15;
    static readonly string[] angleNames={"原机位","绕到左侧","绕到右侧","升高机位","降低机位"};
    void ClearAngles()
    {
        if(angleImages!=null)foreach(var img in angleImages)if(img)Destroy(img);
        angleImages=null;
    }
    void OpenAngles()
    {
        if(m_App.Tracing||m_App.Exporting){Remember("请先完成当前校样或导出。");return;}
        SnapshotCamera();
        var offset=m_Eye-m_StartAim;
        if(offset.sqrMagnitude<.0001f){Remember("请先让摄影机与瞄准点拉开距离。");return;}
        var horizontal=Vector3.ProjectOnPlane(offset,Vector3.up);
        if(horizontal.sqrMagnitude<.0001f)horizontal=-Vector3.Cross(m_ViewRight,Vector3.up);
        horizontal.Normalize();
        float elevation=Mathf.Asin(Mathf.Clamp(offset.normalized.y,-1,1))*Mathf.Rad2Deg;
        Vector3 Elevate(float delta){
            float rad=Mathf.Clamp(elevation+delta,-86f,86f)*Mathf.Deg2Rad;
            return m_StartAim+offset.magnitude*(Mathf.Cos(rad)*horizontal+Mathf.Sin(rad)*Vector3.up);
        }
        anglePositions=new[]{m_Eye,m_StartAim+Quaternion.AngleAxis(angleStep,Vector3.up)*offset,
            m_StartAim+Quaternion.AngleAxis(-angleStep,Vector3.up)*offset,Elevate(angleStep*.5f),Elevate(-angleStep*.5f)};
        try{
            var next=m_App.PhotographAngles(m_CameraShot,m_SampledCamera,anglePositions);
            ClearAngles();angleImages=next;m_Modal=Modal.Angles;
        }catch(Exception ex){ClearAngles();m_Modal=Modal.None;Remember(ex.Message);}
    }
    void AngleDialog()
    {
        float width=Mathf.Min(928,m_Width-44),cw=(width-48)/3;
        float h=Mathf.Min((m_Height-188)*.5f,cw*.62f);
        var r=new Rect((m_Width-width)/2,(m_Height-150-2*h)/2,width,150+2*h);
        Surface(r);Text(new Rect(r.x+15,r.y+8,width-235,30),"实拍比选机位 · 第 "+Frame+" 帧",m_Skin.Heading);
        if(B(new Rect(r.xMax-80,r.y+8,64,28),"取消")){ClearAngles();m_Modal=Modal.None;return;}
        Text(new Rect(r.x+15,r.y+43,width-260,26),"观察头顶、背景轮廓与目光方向。点击一张写入当前机位。",m_Skin.Detail);
        for(int i=0;i<3;i++){
            int step=i==0?7:i==1?15:30;
            if(B(new Rect(r.xMax-222+70*i,r.y+43,64,25),step+"°",angleStep==step)&&angleStep!=step){angleStep=step;OpenAngles();return;}
        }
        for(int i=0;i<angleImages.Count;i++){
            var box=new Rect(r.x+16+i%3*(cw+8),r.y+77+i/3*(h+34),cw,h);
            Fill(box,Color.black);GUI.DrawTexture(box,angleImages[i],ScaleMode.ScaleToFit);
            string label=i==0?angleNames[i]:angleNames[i]+" "+(i<3?angleStep.ToString():(angleStep*.5f).ToString("0.#"))+"°";
            if(GUI.Button(box,GUIContent.none,GUIStyle.none)||B(new Rect(box.x,box.yMax,box.width,26),label)){
                if(i!=0){
                    int chosen=i;
                    Commit("采用"+label,()=>{EditViewKey().position=anglePositions[chosen];});
                    m_LeftTab="分镜";m_View=View.Shot;
                }
                ClearAngles();m_Modal=Modal.None;return;
            }
        }
    }
}
