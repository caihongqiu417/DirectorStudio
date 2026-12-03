using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;

/* 将 CC0 演员和可重建的原创头像登记为运行时资源。重复构建沿用同名资产和 GUID。 */
public static class PrepareActors
{
    const string Cast="Assets/Resources/Cast";
    static readonly string[] Names={"Idle","Walking_A","Walking_B","Walking_C","Walking_Backwards",
        "Running_A","Running_B","Running_Strafe_Left","Running_Strafe_Right","Interact","PickUp",
        "Use_Item","Cheer","Sit_Chair_Down","Sit_Chair_Idle","Sit_Chair_StandUp",
        "Sit_Floor_Down","Sit_Floor_Idle","Sit_Floor_StandUp","Lie_Down","Lie_Idle","Lie_StandUp",
        "Jump_Start","Jump_Full_Short","Jump_Full_Long","Jump_Land"};
    public static void Run()
    {
        var knight=Prepare("Knight");
        Prepare("Mage");
        var puppet=LoadOrCreate<CastActorAsset>(Cast+"/Puppet.asset");
        puppet.actorKey="Puppet";puppet.model=knight.model;puppet.palette=knight.palette;
        puppet.clips=knight.clips;puppet.upperBody=knight.upperBody;puppet.puppetFace=true;
        var head=AssetDatabase.LoadAssetAtPath<Mesh>(Cast+"/PuppetHead.asset");
        if(head==null){head=BuildHead();AssetDatabase.CreateAsset(head,Cast+"/PuppetHead.asset");}
        puppet.faceMesh=head;
        var tint=new[]{"E5A878","452C30","F9E5CF","35292D","963F4A","E2AF62"};
        puppet.faceMaterials=new Material[tint.Length];
        puppet.locomotion=knight.locomotion;
        for(int i=0;i<tint.Length;i++){
            ColorUtility.TryParseHtmlString("#"+tint[i],out var color);
            puppet.faceMaterials[i]=ColorMaterial(Cast+"/PuppetColor"+i+".mat",color,null);
        }
        EditorUtility.SetDirty(puppet);AssetDatabase.SaveAssets();
        foreach(string name in new[]{"Sakurada","Shino","HarborPilot","HarborScholar"})
            if(AssetDatabase.LoadAssetAtPath<GameObject>(Cast+"/"+name+"/"+name+".fbx")!=null) PrepareFilmActor(name);
        AssetDatabase.SaveAssets();
        Debug.Log("CAST_READY Knight="+knight.clips.Length+" Puppet=4 blend shapes; Mage registered.");
    }
    static T LoadOrCreate<T>(string path) where T:ScriptableObject
    {
        var asset=AssetDatabase.LoadAssetAtPath<T>(path);
        if(asset==null){asset=ScriptableObject.CreateInstance<T>();AssetDatabase.CreateAsset(asset,path);}
        return asset;
    }
    static CastActorAsset Prepare(string name)
    {
        string dir=Cast+"/"+name, path=dir+"/"+name+".fbx";
        var importer=(ModelImporter)AssetImporter.GetAtPath(path);
        if(importer==null)throw new InvalidOperationException("演员源文件缺失 "+path);
        if(importer.animationType!=ModelImporterAnimationType.Generic || !importer.importAnimation || !importer.isReadable){
            importer.animationType=ModelImporterAnimationType.Generic;importer.importAnimation=true;importer.isReadable=true;importer.SaveAndReimport();
        }
        var model=AssetDatabase.LoadAssetAtPath<GameObject>(path);
        var clips=AssetDatabase.LoadAllAssetsAtPath(path).OfType<AnimationClip>().ToArray();
        var entry=LoadOrCreate<CastActorAsset>(dir+"/"+name+".asset");entry.actorKey=name;entry.model=model;
        entry.clips=Names.Select(n=>clips.FirstOrDefault(c=>c.name==n)).Where(c=>c!=null).ToArray();
        if(entry.FindClip("Idle")==null)throw new InvalidOperationException("找不到 "+name+" 的待机动作");
        var palette=AssetDatabase.LoadAssetAtPath<Texture2D>(dir+"/"+name.ToLowerInvariant()+"_texture.png");
        if(palette==null)throw new InvalidOperationException("找不到 "+name+" 的色板贴图");
        entry.palette=ColorMaterial(dir+"/Palette.mat",Color.white,palette);
        var mask=AssetDatabase.LoadAssetAtPath<AvatarMask>(dir+"/UpperBody.mask");
        if(mask==null){
            mask=new AvatarMask();mask.AddTransformPath(model.transform,true);
            for(int i=0;i<mask.transformCount;i++){
                string[] parts=mask.GetTransformPath(i).Split('/');
                mask.SetTransformActive(i,Array.Exists(parts,p=>p.Equals("spine",StringComparison.OrdinalIgnoreCase)));
            }
            for(int i=0;i<(int)AvatarMaskBodyPart.LastBodyPart;i++)
                mask.SetHumanoidBodyPartActive((AvatarMaskBodyPart)i,i==(int)AvatarMaskBodyPart.Body ||
                    i==(int)AvatarMaskBodyPart.Head || i==(int)AvatarMaskBodyPart.LeftArm || i==(int)AvatarMaskBodyPart.RightArm);
            AssetDatabase.CreateAsset(mask,dir+"/UpperBody.mask");
        }
        entry.upperBody=mask;BakeLocomotion.Sample(entry);EditorUtility.SetDirty(entry);return entry;
    }
    static Material ColorMaterial(string path,Color tint,Texture2D texture)
    {
        var shader=AssetDatabase.LoadAssetAtPath<Shader>(Cast+"/CastSurface.shader");
        var mat=AssetDatabase.LoadAssetAtPath<Material>(path);
        if(mat==null){mat=new Material(shader);AssetDatabase.CreateAsset(mat,path);}
        mat.shader=shader;mat.color=tint;mat.mainTexture=texture;EditorUtility.SetDirty(mat);return mat;
    }
    [Serializable] class SurfaceList { public FilmSurface[] materials; public string head,leftEye,rightEye; }
    [Serializable] class FilmSurface {
        public string name,texture,normal,alpha;
        public bool doubleSided;
        public float cutoff,metallic,roughness,normalStrength;
        public float[] color;
    }
    public static void PrepareFilmActor(string name)
    {
        string dir=Cast+"/"+name,path=dir+"/"+name+".fbx";
        var surfaces=JsonUtility.FromJson<SurfaceList>(AssetDatabase.LoadAssetAtPath<TextAsset>(dir+"/surfaces.json").text);
        var importer=(ModelImporter)AssetImporter.GetAtPath(path);
        importer.animationType=ModelImporterAnimationType.Generic;
        importer.importAnimation=true;importer.importBlendShapes=true;importer.isReadable=true;
        // FBX 的面部姿势有顶点位移。Unity 按拆开的 UV 岛重算法线会在额头和眼睑形成暗三角。
        if(name=="HarborPilot" || name=="HarborScholar")importer.importBlendShapeNormals=ModelImporterNormals.None;
        importer.materialImportMode=ModelImporterMaterialImportMode.ImportStandard;
        importer.materialLocation=ModelImporterMaterialLocation.InPrefab;
        var sourceTake=importer.defaultClipAnimations;
        if(sourceTake.Length==0)throw new InvalidOperationException("没有表演源时间段 "+name);
        string[] clips={"Idle","Walking_A","Running_A","Interact","Cheer"};
        int[] start={0,49,74,95,144},end={48,73,94,143,192};
        if((name=="HarborPilot" || name=="HarborScholar") && sourceTake[0].lastFrame>=264){
            clips=clips.Concat(new[]{"Walking_TurnLeft","Walking_TurnRight","Walking_Stop"}).ToArray();
            start=start.Concat(new[]{193,218,243}).ToArray();end=end.Concat(new[]{217,242,265}).ToArray();
        }
        var cuts=new ModelImporterClipAnimation[clips.Length];
        for(int i=0;i<cuts.Length;i++)cuts[i]=new ModelImporterClipAnimation{name=clips[i],takeName=sourceTake[0].takeName,
            firstFrame=start[i],lastFrame=end[i],loopTime=i<3 || i==5 || i==6};
        importer.clipAnimations=cuts;
        var surfaceShader=AssetDatabase.LoadAssetAtPath<Shader>(Cast+"/FilmCharacter.shader");
        foreach(var s in surfaces.materials)
        {
            string materialPath=dir+"/"+s.name+".mat";
            var mat=AssetDatabase.LoadAssetAtPath<Material>(materialPath);
            bool harbor=name=="HarborPilot" || name=="HarborScholar";
            int role=!harbor?0:s.name.EndsWith("_Skin")?1:s.name.EndsWith("_Iris")?2:s.name.EndsWith("_TiedHair")||s.name.EndsWith("_Brows")?3:0;
            var shader=role==2?AssetDatabase.LoadAssetAtPath<Shader>(Cast+"/FilmEye.shader"):surfaceShader;
            if(mat==null){mat=new Material(shader);AssetDatabase.CreateAsset(mat,materialPath);}
            mat.name=s.name;mat.shader=shader;mat.SetFloat("_SurfaceRole",role);
            mat.mainTexture=AssetDatabase.LoadAssetAtPath<Texture2D>(dir+"/"+s.texture);
            mat.color=new Color(s.color[0],s.color[1],s.color[2],s.color[3]);
            if(!string.IsNullOrEmpty(s.normal)){
                string normalPath=dir+"/"+s.normal;
                var normal=(TextureImporter)AssetImporter.GetAtPath(normalPath);
                if(normal.textureType!=TextureImporterType.NormalMap){normal.textureType=TextureImporterType.NormalMap;normal.SaveAndReimport();}
                mat.SetTexture("_BumpMap",AssetDatabase.LoadAssetAtPath<Texture2D>(normalPath));mat.SetFloat("_BumpScale",s.normalStrength);
            }
            mat.SetFloat("_Cutoff",s.alpha=="OPAQUE"?0:s.alpha=="MASK"?Mathf.Clamp(s.cutoff,.05f,.95f):.08f);
            mat.SetFloat("_Cull",s.doubleSided?0:2);mat.doubleSidedGI=s.doubleSided;
            if(mat.HasProperty("_Metallic"))mat.SetFloat("_Metallic",s.metallic);mat.SetFloat("_Glossiness",1-s.roughness);
            EditorUtility.SetDirty(mat);
            importer.AddRemap(new AssetImporter.SourceAssetIdentifier(typeof(Material),s.name),mat);
        }
        importer.SaveAndReimport();
        var entry=LoadOrCreate<CastActorAsset>(dir+"/"+name+".asset");
        entry.actorKey=name;entry.model=AssetDatabase.LoadAssetAtPath<GameObject>(path);entry.palette=null;
        entry.eyeLookProfile=AssetDatabase.LoadAssetAtPath<TextAsset>(dir+"/EyeLook.json");
        entry.headBone=surfaces.head;entry.leftEyeBone=surfaces.leftEye;entry.rightEyeBone=surfaces.rightEye;
        entry.facialSuffixes=new[]{"Fcl_MTH_Joy","Fcl_BRW_Surprised","Fcl_EYE_Close","Fcl_MTH_A"};
        var bones=entry.model.GetComponentsInChildren<Transform>(true);
        var head=bones.FirstOrDefault(t=>t.name==entry.headBone);
        var eye=bones.FirstOrDefault(t=>t.name==entry.leftEyeBone);
        if(head!=null && eye!=null)entry.modelYaw=(eye.position-head.position).z<0?180:0;
        var animations=AssetDatabase.LoadAllAssetsAtPath(path).OfType<AnimationClip>();
        entry.clips=clips.Select(n=>animations.FirstOrDefault(c=>c.name==n)).Where(c=>c!=null).ToArray();
        var mask=AssetDatabase.LoadAssetAtPath<AvatarMask>(dir+"/UpperBody.mask");
        if(mask==null){
            mask=new AvatarMask();mask.AddTransformPath(entry.model.transform,true);
            for(int i=0;i<mask.transformCount;i++){
                string pathToBone=mask.GetTransformPath(i);
                mask.SetTransformActive(i,pathToBone.Contains("_Spine") || Array.Exists(pathToBone.Split('/'), p=>p=="spine03"));
            }
            AssetDatabase.CreateAsset(mask,dir+"/UpperBody.mask");
        }
        entry.upperBody=mask;BakeLocomotion.Sample(entry);EditorUtility.SetDirty(entry);AssetDatabase.SaveAssets();
        Debug.Log("FILM_ACTOR "+name+" clips="+entry.clips.Length+" physical materials="+surfaces.materials.Length+
            " visible renderers="+entry.model.GetComponentsInChildren<Renderer>(true).Length+" model yaw="+entry.modelYaw);
    }
    static Mesh BuildHead()
    {
        // 真实网格四个 BlendShape。部件共用头骨，眼睑、眉、嘴的位移分别写入网格形态键。
        var vertices=new List<Vector3>();
        var normals=new List<Vector3>();
        var groups=new List<int>[6];for(int i=0;i<groups.Length;i++)groups[i]=new List<int>();
        var morph=new List<Vector3>[4];for(int i=0;i<4;i++)morph[i]=new List<Vector3>();
        void Oval(Vector3 center,Vector3 radius,int material,string feature="")
        {
            int start=vertices.Count;const int rings=9,slices=16;
            for(int y=0;y<=rings;y++)for(int x=0;x<=slices;x++){
                float a=(float)y/rings*Mathf.PI-Mathf.PI/2,b=(float)x/slices*2*Mathf.PI;
                var n=new Vector3(Mathf.Cos(a)*Mathf.Cos(b),Mathf.Sin(a),Mathf.Cos(a)*Mathf.Sin(b));
                vertices.Add(center+Vector3.Scale(radius,n));
                normals.Add(new Vector3(n.x/radius.x,n.y/radius.y,n.z/radius.z).normalized);
                for(int k=0;k<4;k++)morph[k].Add(Vector3.zero);
                int v=vertices.Count-1;
                if(feature=="eye")morph[2][v]=new Vector3(0,-.92f*n.y*radius.y,0);
                if(feature=="brow")morph[1][v]=new Vector3(0,.075f+.025f*n.x*Mathf.Sign(center.x),0);
                if(feature=="mouth"){
                    morph[0][v]=new Vector3(n.x*.042f,.045f*n.x*n.x,0);
                    morph[3][v]=new Vector3(n.x*.012f,-.035f+n.y*.043f,0);
                }
            }
            for(int y=0;y<rings;y++)for(int x=0;x<slices;x++){
                int p=start+y*(slices+1)+x,q=p+slices+1;
                groups[material].AddRange(new[]{p,q,p+1,p+1,q,q+1});
            }
        }
        Oval(new Vector3(0,.46f,0),new Vector3(.382f,.44f,.323f),0);
        Oval(new Vector3(0,.74f,-.028f),new Vector3(.391f,.197f,.313f),1);
        Oval(new Vector3(-.18f,.79f,.11f),new Vector3(.18f,.135f,.16f),5);
        foreach(float s in new[]{-1f,1f}){
            Oval(new Vector3(s*.368f,.44f,.005f),new Vector3(.070f,.092f,.065f),0);
            Oval(new Vector3(s*.141f,.48f,.298f),new Vector3(.080f,.057f,.030f),2,"eye");
            Oval(new Vector3(s*.142f,.48f,.326f),new Vector3(.036f,.045f,.014f),3,"eye");
            Oval(new Vector3(s*.141f,.572f,.292f),new Vector3(.089f,.017f,.023f),1,"brow");
        }
        Oval(new Vector3(0,.391f,.325f),new Vector3(.047f,.059f,.048f),0);
        Oval(new Vector3(0,.294f,.300f),new Vector3(.087f,.015f,.026f),4,"mouth");
        var mesh=new Mesh{name="Puppet | original expression head"};mesh.SetVertices(vertices);mesh.SetNormals(normals);
        mesh.subMeshCount=groups.Length;for(int i=0;i<groups.Length;i++)mesh.SetTriangles(groups[i],i);
        var zero=new Vector3[vertices.Count];var channels=new[]{"smile","brow","blink","mouth"};
        for(int i=0;i<4;i++)mesh.AddBlendShapeFrame(channels[i],100,morph[i].ToArray(),zero,zero);
        mesh.RecalculateBounds();return mesh;
    }
}
