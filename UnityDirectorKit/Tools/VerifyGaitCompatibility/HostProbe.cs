using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using CinematicDirector;
using UnityEngine;

public sealed class HostProbe : MonoBehaviour
{
    public const int OriginalMask=5;
    Mesh baked;
    readonly List<Vector3> vertices=new List<Vector3>();
    readonly string[] works={"MeasuredWalk","TideCoast","TwoRigContact"};
    readonly int[] last={138,312,72};
    readonly int[] stride={1,4,2};
    StreamWriter csv;
    StreamWriter cameras;
    void Write(string work, bool reverse,int frame,CastPerformer actor,string anchor,Vector3 p)
    {
        csv.WriteLine(string.Format(CultureInfo.InvariantCulture,"{0},{1},{2},{3},{4},{5:R},{6:R},{7:R}",work,reverse?"back":"forward",frame,actor.Id,anchor,p.x,p.y,p.z));
    }
    IEnumerator Start()
    {
        baked=new Mesh();
        var director=DirectorWorkbench.Open();
        string output=Environment.GetEnvironmentVariable("DIRECTOR_UPM_TRIAL");
        csv=new StreamWriter(Path.Combine(output,"samples.csv"));
        csv.WriteLine("work,pass,frame,actor,point,x,y,z");
        cameras=new StreamWriter(Path.Combine(output,"cameras.csv"));
        cameras.WriteLine("work,pass,frame,x,y,z,upX,upY,upZ,forwardX,forwardY,forwardZ,verticalFov");
        for(int w=0;w<works.Length;w++)
        {
            string work=works[w];director.OpenProject(Path.Combine(output,"works",work+".director.json"));
            for(int pass=0;pass<2;pass++)for(int step=0;step<=last[w];step+=stride[w])
            {
                int frame=pass==0?step:last[w]-step;director.Seek(frame/24f);
                yield return new WaitForEndOfFrame();
                var camera=director.ShotCamera;
                var p=camera.transform.position;var up=camera.transform.up;var facing=camera.transform.forward;
                cameras.WriteLine(string.Format(CultureInfo.InvariantCulture,
                    "{0},{1},{2},{3:R},{4:R},{5:R},{6:R},{7:R},{8:R},{9:R},{10:R},{11:R},{12:R}",
                    work,pass==0?"forward":"back",frame,p.x,p.y,p.z,up.x,up.y,up.z,facing.x,facing.y,facing.z,camera.fieldOfView));
                foreach(var actor in director.Cast.Performers)
                {
                    Write(work,pass==1,frame,actor,"root",actor.Root.position);
                    Write(work,pass==1,frame,actor,"facing",actor.Root.forward);
                    foreach(var b in new[]{HumanBodyBones.LeftFoot,HumanBodyBones.RightFoot,HumanBodyBones.Hips})
                        if(actor.TryBone(b,out var bone))Write(work,pass==1,frame,actor,b.ToString(),bone.position);
                    foreach(var skin in actor.Root.GetComponentsInChildren<SkinnedMeshRenderer>())
                    {
                        if(!skin.enabled || !skin.sharedMesh)continue;
                        skin.BakeMesh(baked,true);baked.GetVertices(vertices);var world=skin.transform.localToWorldMatrix;
                        string part=skin.name+"_"+skin.sharedMesh.name;
                        if(vertices.Count==0)continue;
                        // Eight stable vertices measure the final skinned pose; min-y also observes both boots and clothing.
                        var low=world.MultiplyPoint3x4(vertices[0]);
                        for(int i=0;i<vertices.Count;i++){var v=world.MultiplyPoint3x4(vertices[i]);if(v.y<low.y)low=v;}
                        Write(work,pass==1,frame,actor,part+"_lowest",low);
                        for(int i=0;i<8;i++){int v=i*(vertices.Count-1)/7;Write(work,pass==1,frame,actor,part+"_v"+v,world.MultiplyPoint3x4(vertices[v]));}
                    }
                }
            }
            csv.Flush();cameras.Flush();
        }
        csv.Dispose();cameras.Dispose();Destroy(baked);File.WriteAllText(Path.Combine(output,"complete.txt"),Application.unityVersion+" "+SystemInfo.graphicsDeviceType);Application.Quit(0);
    }
}
