using UnityEngine;

/* 用同一套摄影棚布光拍摄不同尺寸的物件。球灯张角随尺寸保持，灯强随距离平方调整。 */
internal static class PropStudioLights
{
    internal static void RestorePreviewScale(DirectorProject project)
    {
        // 旧工程的三盏自动灯已保存了相同的灯距标尺，普通手动灯沿用原有强度。
        foreach(var lamp in project.lamps){
            if(lamp.previewPowerScale>0||lamp.range<=0||string.IsNullOrEmpty(lamp.id))continue;
            int at=lamp.id.IndexOf("/studio/",System.StringComparison.Ordinal);
            if(at<=0||!project.props.Exists(p=>p.id==lamp.id.Substring(0,at)))continue;
            float size=lamp.range/8;
            lamp.previewPowerScale=1/(size*size);
        }
    }

    public static void Place(DirectorProject project,StageProp subject,Bounds bounds,Vector3 forward)
    {
        Vector3 flat=Vector3.ProjectOnPlane(forward,Vector3.up);
        if(flat.sqrMagnitude<.0001f)flat=Vector3.forward;
        flat.Normalize();
        Vector3 right=Vector3.Cross(Vector3.up,flat);
        float size=Mathf.Max(.001f,bounds.size.x,bounds.size.y,bounds.size.z);
        PlaceLamp("key","主光",new Vector3(-1.0f,.98f,-1.0f),new Color(1,.86f,.72f),2.3f,.43f);
        PlaceLamp("fill","补光",new Vector3(.96f,.39f,-.82f),new Color(.73f,.85f,1),.72f,.61f);
        PlaceLamp("rim","轮廓光",new Vector3(.65f,.85f,.70f),new Color(.84f,.91f,1),1.8f,.20f);

        void PlaceLamp(string role,string title,Vector3 offset,Color color,float power,float radius)
        {
            string id=subject.id+"/studio/"+role;
            var lamp=project.lamps.Find(l=>l.id==id);
            if(lamp==null){lamp=new StudioLamp{id=id,name=subject.name+" · "+title};project.lamps.Add(lamp);}
            lamp.position=bounds.center+size*(right*offset.x+Vector3.up*offset.y+flat*offset.z);
            lamp.intensity=power*size*size;
            lamp.previewPowerScale=1/(size*size);
            lamp.radius=radius*size;
            lamp.range=size*8;
            lamp.color=color;lamp.enabled=true;
        }
    }
}
