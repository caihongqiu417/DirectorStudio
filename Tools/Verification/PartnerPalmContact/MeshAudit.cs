using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
public sealed partial class StagePlayback {
    public void AuditPalm(string id,int frame,StreamWriter output){
        var model=actors[id];var grip=model.grips["Right"];
        grip.AuditSkins(id,frame,output);
    }
}
internal sealed partial class ActorHandGrip {
    internal void AuditSkins(string actor,int frame,StreamWriter output){
        PartnerBounds();
        var importedFaces=new HashSet<(Vector3,Vector3,Vector3)>();
        for(int i=0;i<contactIndices.Length;i+=3)importedFaces.Add((partnerVertices[contactIndices[i]].pos,
            partnerVertices[contactIndices[i+1]].pos,partnerVertices[contactIndices[i+2]].pos));
        var marked=new HashSet<Transform>{wrist};
        foreach(var finger in fingers)if(finger!=null)foreach(var joint in finger.joints)marked.Add(joint);
        foreach(var skin in skins){
            var m=skin.sharedMesh;if(!skin.enabled||m==null||!m.isReadable)continue;
            var bones=skin.bones;var bind=m.bindposes;var vertices=m.vertices;var weights=m.boneWeights;
            if(weights.Length!=vertices.Length||Array.IndexOf(bones,wrist)<0)continue;
            var baked=new Mesh();skin.BakeMesh(baked,false);var actual=baked.vertices;
            var mat=new Matrix4x4[bones.Length];for(int i=0;i<mat.Length;i++)if(bones[i]!=null)mat[i]=bones[i].localToWorldMatrix*bind[i];

            var audited=new bool[weights.Length];
            for(int i=0;i<audited.Length;i++){
                var w=weights[i];float hand=0;
                void Add(int k,float s){if(s>0&&marked.Contains(bones[k]))hand+=s;}
                Add(w.boneIndex0,w.weight0);Add(w.boneIndex1,w.weight1);Add(w.boneIndex2,w.weight2);Add(w.boneIndex3,w.weight3);
                audited[i]=hand>=.5f;
            }
            var materials=skin.sharedMaterials;var world=skin.localToWorldMatrix;
            for(int sub=0;sub<m.subMeshCount;sub++){
                var faces=m.GetTriangles(sub);int overlap=0,excluded=0;float max=0;double sum=0;int n=0;float weightError=0;
                for(int f=0;f<faces.Length;f+=3){
                    int a=faces[f],b=faces[f+1],c=faces[f+2];
                    if(!audited[a]||!audited[b]||!audited[c])continue;
                    if(importedFaces.Contains((vertices[a],vertices[b],vertices[c])))overlap++;else excluded++;
                    for(int j=0;j<3;j++){
                        int k=faces[f+j];var pos=vertices[k];var w=PalmSurface.RenderWeights(weights[k],PalmSurface.RenderInfluences(skin));
                        Vector3 v=Vector3.zero;void Add(int bone,float s){if(s>0)v+=mat[bone].MultiplyPoint3x4(pos)*s;}
                        Add(w.boneIndex0,w.weight0);Add(w.boneIndex1,w.weight1);Add(w.boneIndex2,w.weight2);Add(w.boneIndex3,w.weight3);
                        float error=Vector3.Distance(v,world.MultiplyPoint3x4(actual[k]))*1000;
                        max=Mathf.Max(max,error);sum+=error*error;n++;
                        weightError=Mathf.Max(weightError,Mathf.Abs(1-w.weight0-w.weight1-w.weight2-w.weight3));
                    }
                }
                if(n>0)output.WriteLine($"{frame}\t{actor}\t{skin.name}\t{materials[sub].name}\t{overlap}\t{excluded}\t{max:F4}\t{Math.Sqrt(sum/n):F4}\t{weightError}\t{skin.quality}/{QualitySettings.skinWeights}");
            }
            UnityEngine.Object.Destroy(baked);
        }
    }
}
public class MeshAudit:MonoBehaviour{
    IEnumerator Start(){
        yield return null;
        try{var app=GetComponent<DirectorApp>();
            using(var output=new StreamWriter(Path.ChangeExtension(Environment.GetEnvironmentVariable("DIRECTOR_PALM_SOLVE"),"tsv"))){
                foreach(int f in new[]{0,21,45,75,81}){
                    app.Seek(f);foreach(var actor in app.Project.actors)app.Stage.AuditPalm(actor.id,f,output);
                }
            }
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
