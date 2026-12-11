using System.Collections.Generic;
using UnityEngine;

/* 中央视口中的作者变换工具。拖动从当前作品帧的采样开始，放开时提交一次修改。 */
public sealed partial class DirectorWorkbench
{
    enum TransformTool { Move, Rotate, Scale }
    TransformTool transformTool;
    int dragAxis=-1, gizmoControl, gizmoFrame;
    bool gizmoChanged;
    Vector2 gizmoDown, gizmoTangent;
    float gizmoUnits;
    Vector3 gizmoStart, gizmoAngles, gizmoScale;
    CastActor gizmoActor;
    StageProp gizmoProp;
    MoveKey actorTransformKey;
    PropTransformKey propTransformKey;
    static readonly Vector3[] transformAxes={Vector3.right, Vector3.up, Vector3.forward};
    static readonly string[] transformAxisNames={"X","Y","Z"};
    static readonly Color[] transformColors={new Color(.98f,.31f,.25f),new Color(.38f,.91f,.42f),new Color(.31f,.67f,1)};

    Vector2 GizmoScreen(Vector3 point)
    {
        var p=Cam.WorldToViewportPoint(point);
        return new Vector2(p.x*m_Film.width,(1-p.y)*m_Film.height);
    }

    Vector3 ToolAxis(int index,Vector3 rotation)
    {
        if(transformTool==TransformTool.Scale)return Quaternion.Euler(rotation)*transformAxes[index];
        // Unity 按 Z、X、Y 顺序应用欧拉角。只改一条曲线时，圆环须画在对应旋转轴上。
        if(transformTool==TransformTool.Rotate && index!=1)
            return Quaternion.Euler(index==2?rotation.x:0,rotation.y,0)*transformAxes[index];
        return transformAxes[index];
    }

    void TransformToolbar(bool actor)
    {
        const float width=67;
        for(int i=0;i<(actor?2:3);i++){
            string label=i==0?"移动 W":i==1?"旋转 E":"缩放 R";
            if(B(new Rect(6+i*(width+3),6,width,25),label,(int)transformTool==i))transformTool=(TransformTool)i;
        }
        var e=Event.current;
        if(e.type!=EventType.KeyDown || e.control || e.alt || e.command || !string.IsNullOrEmpty(GUI.GetNameOfFocusedControl()))return;
        if(e.keyCode==KeyCode.W)transformTool=TransformTool.Move;
        else if(e.keyCode==KeyCode.E)transformTool=TransformTool.Rotate;
        else if(e.keyCode==KeyCode.R && !actor)transformTool=TransformTool.Scale;
        else return;
        e.Use();
    }

    void ViewportTransform()
    {
        gizmoControl=GUIUtility.GetControlID(81406,FocusType.Passive);
        if(!GUI.enabled || Cam==null || m_Place!=Place.None || m_App.Playing || m_App.Tracing || m_CameraButton>=0)return;
        bool actor=m_View==View.Cast && Actor!=null;
        if(!actor && (m_View!=View.Prop || Prop==null))return;
        if(actor && transformTool==TransformTool.Scale)transformTool=TransformTool.Move;

        // 在实际拍摄画幅内裁切工具，窗口布局和最终渲染均不包含手柄。
        GUI.BeginGroup(m_Film);
        try{
            if(dragAxis>=0){UpdateGizmoDrag();if(dragAxis<0)return;}
            else TransformToolbar(actor);

            Vector3 position,rotation=Vector3.zero,size=Vector3.one,pivot;
            if(actor){
                StagePlayback.Route(Actor,Frame,out position,out float yaw);rotation.y=yaw;
                if(!m_App.Stage.GetActorBounds(Actor.id,out var bounds))return;
                pivot=bounds.center;
            }else{
                if(m_App.Stage.HandoffControls(Prop.id) || PropWear.At(Prop,Frame)!=null || PropPhysics.TryPose(Prop,Frame,out _)){
                    Text(new Rect(6,34,m_Film.width-12,24),"此帧由交接、穿戴或物理控制位置",m_Skin.Detail);return;
                }
                PropAnimation.SampleEuler(Prop,Frame,out position,out rotation,out size);
                pivot=position;StageTerrainGrid.Ground(P.StageAt(Frame),Prop.terrainFollow,ref pivot);
            }
            var depth=Cam.WorldToViewportPoint(pivot).z;
            if(depth<=Cam.nearClipPlane)return;
            float perPixel=Vector3.Distance(Cam.ViewportToWorldPoint(new Vector3(0,0,depth)),
                Cam.ViewportToWorldPoint(new Vector3(0,1,depth)))/m_Film.height;
            var e=Event.current;Vector2 mouse=e.mousePosition,center=GizmoScreen(pivot);
            int nearest=-1;float best=9,unit=0;Vector2 tangent=Vector2.zero;
            void Hit(Vector2 a,Vector2 b,int axis,float deltaPerPixel)
            {
                var d=b-a;float len=d.magnitude;if(len<.01f)return;
                var t=d/len;float along=Mathf.Clamp(Vector2.Dot(mouse-a,t),0,len);
                float distance=Vector2.Distance(mouse,a+t*along);
                if(distance<best){nearest=axis;best=distance;tangent=t;unit=deltaPerPixel;}
            }
            for(int i=0;i<3;i++){
                if(actor && transformTool==TransformTool.Rotate && i!=1)continue;
                var axis=ToolAxis(i,rotation);
                var color=dragAxis==i?DirectorWorkbenchSkin.Gold:transformColors[i];
                if(transformTool==TransformTool.Rotate){
                    const int segments=48;
                    var u=Vector3.Cross(axis,Mathf.Abs(axis.y)<.8f?Vector3.up:Vector3.forward).normalized;
                    var v=Vector3.Cross(axis,u);float radius=perPixel*(50+3*i);
                    Vector2 prev=GizmoScreen(pivot+u*radius);
                    for(int j=1;j<=segments;j++){
                        float angle=j*(Mathf.PI*2/segments);
                        var next=GizmoScreen(pivot+radius*(Mathf.Cos(angle)*u+Mathf.Sin(angle)*v));
                        Segment(prev,next,2,color);
                        float len=Vector2.Distance(prev,next);
                        if(len>1)Hit(prev,next,i,(360f/segments)/len);
                        prev=next;
                    }
                }else{
                    var end=GizmoScreen(pivot+axis*perPixel*65);
                    var d=end-center;float len=d.magnitude;
                    // 正对镜头的一根轴缩成一个色块；单独点住中心，向上拖动即沿轴正向移动。
                    float axisUnits=65*perPixel/Mathf.Max(len,1);
                    if(len<12){end=center;Hit(center+Vector2.down*3,center+Vector2.up*3,i,perPixel);}
                    else{
                        var dir=d/len;
                        Segment(center,end,2,color);Hit(center+dir*8,end,i,axisUnits);
                        if(transformTool==TransformTool.Move){
                            var cross=new Vector2(-dir.y,dir.x)*3.5f;
                            Segment(end,end-dir*8+cross,2,color);Segment(end,end-dir*8-cross,2,color);
                        }
                    }
                    if(transformTool==TransformTool.Scale || len<12)Fill(new Rect(end.x-4,end.y-4,8,8),color);
                    Text(new Rect(end.x+5,end.y-16,21,20),transformAxisNames[i],m_Skin.Detail);
                }
            }
            if(dragAxis<0 && e.type==EventType.MouseDown && e.button==0 && nearest>=0 &&
                GUIUtility.hotControl==0 &&
                new Rect(0,0,m_Film.width,m_Film.height).Contains(mouse)){
                dragAxis=nearest;gizmoDown=mouse;gizmoTangent=tangent;gizmoUnits=unit;
                gizmoActor=actor?Actor:null;gizmoProp=actor?null:Prop;gizmoFrame=Frame;
                gizmoStart=position;gizmoAngles=rotation;gizmoScale=size;
                GUIUtility.hotControl=gizmoControl;e.Use();
            }
        }finally{GUI.EndGroup();}
    }

    void UpdateGizmoDrag()
    {
        var e=Event.current;
        if(e.rawType==EventType.MouseUp){FinishGizmo();e.Use();return;}
        if(e.type!=EventType.MouseDrag)return;
        float pixels=Vector2.Dot(e.mousePosition-gizmoDown,gizmoTangent);
        if(!gizmoChanged && Mathf.Abs(pixels)<2){e.Use();return;}
        if(!gizmoChanged){
            m_App.BeginDrag("用变换手柄编辑第 "+gizmoFrame+" 帧");gizmoChanged=true;
            if(gizmoActor!=null && (gizmoFrame>0 || gizmoActor.path.Count>0)){
                var path=gizmoActor.path;
                if(path.Count==0)path.Add(new MoveKey{frame=0,position=gizmoActor.position,yaw=gizmoActor.yaw});
                actorTransformKey=path.Find(k=>k.frame==gizmoFrame);
                if(actorTransformKey==null){
                    actorTransformKey=new MoveKey{frame=gizmoFrame,position=gizmoStart,yaw=gizmoAngles.y};
                    path.Add(actorTransformKey);path.Sort((a,b)=>a.frame.CompareTo(b.frame));
                }
                m_Move=path.IndexOf(actorTransformKey);
            }
            if(gizmoProp!=null && (gizmoFrame>0 || (gizmoProp.motion?.Count??0)>0)){
                var keys=gizmoProp.motion??(gizmoProp.motion=new List<PropTransformKey>());
                propTransformKey=keys.Find(k=>k.frame==gizmoFrame);
                if(propTransformKey==null){
                    propTransformKey=new PropTransformKey{frame=gizmoFrame,position=gizmoStart,rotation=gizmoAngles,scale=gizmoScale};
                    keys.Add(propTransformKey);keys.Sort((a,b)=>a.frame.CompareTo(b.frame));
                }
            }
        }

        float delta=pixels*gizmoUnits;
        if(transformTool==TransformTool.Move){
            var position=gizmoStart+transformAxes[dragAxis]*delta;
            if(actorTransformKey!=null)actorTransformKey.position=position;
            if(gizmoActor!=null && gizmoFrame==0)gizmoActor.position=position;
            if(propTransformKey!=null)propTransformKey.position=position;
            else if(gizmoProp!=null)gizmoProp.position=position;
        }else if(transformTool==TransformTool.Rotate){
            var rotation=gizmoAngles;rotation[dragAxis]+=delta;
            if(actorTransformKey!=null)actorTransformKey.yaw=rotation.y;
            if(gizmoActor!=null && gizmoFrame==0)gizmoActor.yaw=rotation.y;
            if(propTransformKey!=null)propTransformKey.rotation=rotation;
            else if(gizmoProp!=null)gizmoProp.rotation=rotation;
        }else{
            var scale=gizmoScale;scale[dragAxis]*=Mathf.Exp(Mathf.Clamp(pixels/80f,-6,6));
            if(propTransformKey!=null)propTransformKey.scale=scale;else gizmoProp.scale=scale;
        }
        m_App.PreviewDrag();e.Use();
    }
    void FinishGizmo()
    {
        if(dragAxis<0)return;
        if(gizmoChanged){m_App.EndDrag();m_Drafts.Clear();}
        dragAxis=-1;gizmoChanged=false;actorTransformKey=null;propTransformKey=null;
        gizmoActor=null;gizmoProp=null;GUIUtility.hotControl=0;
    }
}
