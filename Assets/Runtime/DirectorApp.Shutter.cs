using UnityEngine;

public sealed partial class DirectorApp
{
    struct ShutterCamera
    {
        public Vector3 position,forward,right,up;
        public Vector4 lens;
        public static ShutterCamera Read(Camera cam,float aspect)
        {
            var tr=cam.transform;
            float x=cam.usePhysicalProperties?Mathf.Min(cam.sensorSize.x,cam.sensorSize.y*aspect)/(2f*Mathf.Max(1,cam.focalLength)):
                Mathf.Tan(cam.fieldOfView*Mathf.Deg2Rad*.5f)*aspect;
            return new ShutterCamera{position=tr.position,forward=tr.forward,right=tr.right,up=tr.up,
                lens=new Vector4(x,x/aspect,cam.focusDistance,cam.focalLength*.001f/(2f*Mathf.Max(.7f,cam.aperture)))};
        }
    }

    void BindShutter(DirectorProject doc,int frame,Camera cam)
    {
        float aspect=(float)pathAccum.width/pathAccum.height;
        var start=ShutterCamera.Read(cam,aspect);var end=start;
        float fraction=Mathf.Clamp(doc.shutterAngle,0,360)/360f;
        if(frame+1>=doc.duration || doc.ShotAt(frame)!=doc.ShotAt(frame+1) || doc.StageAt(frame)!=doc.StageAt(frame+1))fraction=0;
        float seaPhase=WeatherPerformance.SeaPhase(doc,frame);
        pathScene.SampleEndPose(fraction,()=>{
            EvaluateScene(doc,frame+1);
            end=ShutterCamera.Read(cam,aspect);
        },()=>EvaluateScene(doc,frame));
        tracer.SetVector("_SeaWindCurve",WeatherPerformance.SeaShutterWind(doc,frame,fraction));
        tracer.SetVector("_SeaExposure",new Vector4(seaPhase,fraction/Mathf.Max(1,doc.fps),0,0));
        tracer.SetVector("_Origin",start.position);tracer.SetVector("_Forward",start.forward);
        tracer.SetVector("_Right",start.right);tracer.SetVector("_Up",start.up);tracer.SetVector("_Lens",start.lens);
        tracer.SetVector("_OriginEnd",Vector3.Lerp(start.position,end.position,fraction));
        tracer.SetVector("_ForwardEnd",Vector3.Lerp(start.forward,end.forward,fraction));
        tracer.SetVector("_RightEnd",Vector3.Lerp(start.right,end.right,fraction));
        tracer.SetVector("_UpEnd",Vector3.Lerp(start.up,end.up,fraction));
        tracer.SetVector("_LensEnd",Vector4.Lerp(start.lens,end.lens,fraction));
    }
}
