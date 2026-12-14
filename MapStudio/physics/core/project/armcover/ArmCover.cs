// Append inside the private compilation unit after HistoryProbe. Uses its
// System, System.IO, System.Collections.Generic and UnityEngine imports.
public sealed partial class ReadbackProbe {
    ArmWindow OpenArmCover(string file,string[] actors,int first=19,int last=31){
        return new ArmWindow(this,file,actors,first,last);
    }
    sealed class ArmWindow : IDisposable {
        const float margin=.03f;
        readonly BinaryWriter output;
        readonly List<Surface> skins=new List<Surface>();
        readonly Transform[] wrists,elbows;
        int next;
        readonly int last;
        sealed class FaceSet {
            public string name;
            public int[] ix;
            public byte[] kind;
            public readonly List<int> keep=new List<int>();
        }
        // 0 remaining body, 1/2 forearms, 3/4 upper arms, 5/6 hands
        // already captured separately. The hand test matches RelaxProbe.Parts.
        sealed class Surface {
            public int actor;
            public SkinnedMeshRenderer skin;
            public Mesh baked=new Mesh();
            public readonly List<FaceSet> parts=new List<FaceSet>();
            public Vector3[] world;
            public int[] local;
            public readonly List<int> used=new List<int>();
            public Surface(int who,SkinnedMeshRenderer s,Transform[] hand,Transform[] elbow,Transform[] upper){
                actor=who;skin=s;
                var m=s.sharedMesh;var bones=s.bones;var weights=m.boneWeights;
                local=new int[m.vertexCount];
                var region=new int[bones.Length];
                for(int i=0;i<bones.Length;i++)if(bones[i])for(int j=0;j<2;j++){
                    int k=who*2+j;
                    int g=bones[i].IsChildOf(hand[k])?5:bones[i].IsChildOf(elbow[k])?1:
                        bones[i].IsChildOf(upper[k])?3:0;
                    if(g>0){region[i]=g+j;break;}
                }
                var v=new float[m.vertexCount,7];
                void Add(int i,int b,float w){if(w>0)v[i,region[b]]+=w;}
                for(int i=0;i<weights.Length;i++){
                    var w=weights[i];
                    Add(i,w.boneIndex0,w.weight0);Add(i,w.boneIndex1,w.weight1);
                    Add(i,w.boneIndex2,w.weight2);Add(i,w.boneIndex3,w.weight3);
                }
                var mats=s.sharedMaterials;
                for(int sub=0;sub<m.subMeshCount;sub++){
                    int[] ix=m.GetTriangles(sub);
                    var set=new FaceSet{name=sub<mats.Length&&mats[sub]?mats[sub].name:"",ix=ix,kind=new byte[ix.Length/3]};
                    for(int f=0;f<set.kind.Length;f++){
                        int a=ix[3*f],b=ix[3*f+1],c=ix[3*f+2];
                        float Sum(int k)=>v[a,k]+v[b,k]+v[c,k];
                        float best=Sum(0);
                        int tag=0;
                        for(int j=0;j<2;j++){
                            if(v[a,j+5]>=.5f&&v[b,j+5]>=.5f&&v[c,j+5]>=.5f){tag=j+5;break;}
                            float lower=Sum(j+1)+Sum(j+5);
                            if(lower>best){tag=j+1;best=lower;}
                            float higher=Sum(j+3);
                            if(higher>best){tag=j+3;best=higher;}
                        }
                        set.kind[f]=(byte)tag;
                    }
                    parts.Add(set);
                }
            }
            public void Bake(Bounds[] area,bool[] valid){
                if(!skin.enabled||!skin.gameObject.activeInHierarchy)throw new InvalidDataException("Renderer changed");
                skin.BakeMesh(baked,false);world=baked.vertices;
                if(world.Length!=local.Length)throw new InvalidDataException("Topology changed");
                var tr=skin.localToWorldMatrix;
                for(int i=0;i<world.Length;i++){world[i]=tr.MultiplyPoint3x4(world[i]);local[i]=-1;}
                used.Clear();
                foreach(var p in parts)for(int i=0;i<p.kind.Length;i++){
                    int tag=p.kind[i];
                    if(tag!=1&&tag!=2)continue;
                    int k=2*actor+tag-1;
                    for(int j=0;j<3;j++){
                        var point=world[p.ix[3*i+j]];
                        if(!valid[k]){area[k]=new Bounds(point,Vector3.zero);valid[k]=true;}
                        else area[k].Encapsulate(point);
                    }
                }
            }
            public void Select(Bounds[] area,bool[] valid,int[] count,List<Vector3>[] marks){
                foreach(var p in parts){
                    p.keep.Clear();
                    for(int i=0;i<p.kind.Length;i++){
                        int tag=p.kind[i],u=3*i;
                        if(tag>=5){
                            int k=actor*2+tag-5;
                            if(count[k]++%512==0)marks[k].Add(world[p.ix[u]]);
                            continue;
                        }
                        if(tag!=1&&tag!=2){
                            var box=new Bounds(world[p.ix[u]],Vector3.zero);
                            box.Encapsulate(world[p.ix[u+1]]);box.Encapsulate(world[p.ix[u+2]]);
                            bool inside=false;
                            for(int k=0;k<area.Length;k++)if(valid[k]&&area[k].Intersects(box)){inside=true;break;}
                            if(!inside)continue;
                        }
                        p.keep.Add(i);
                        for(int j=0;j<3;j++){
                            int id=p.ix[u+j];
                            if(local[id]<0){local[id]=used.Count;used.Add(id);}
                        }
                    }
                }
            }
        }
        public ArmWindow(ReadbackProbe probe,string file,string[] names,int first,int end){
            if(names.Length!=2||first<0||end<first)throw new InvalidDataException("Arm range");
            next=first;last=end;
            wrists=new Transform[4];elbows=new Transform[4];var upper=new Transform[4];
            int skipped=0;
            for(int n=0;n<2;n++){
                var rig=probe.app.Stage.PoseRigForActor(names[n]);
                for(int j=0;j<2;j++){
                    var arm=rig.arms[j==0?"Right":"Left"];
                    int k=2*n+j;
                    wrists[k]=arm.hand;elbows[k]=arm.elbow;upper[k]=arm.shoulder;
                }
                foreach(var s in probe.app.Stage.ReadbackActor(names[n]).GetComponentsInChildren<SkinnedMeshRenderer>()){
                    if(!s.enabled||!s.sharedMesh||!s.sharedMesh.isReadable){skipped++;continue;}
                    skins.Add(new Surface(n,s,wrists,elbows,upper));
                }
            }
            output=new BinaryWriter(new System.IO.Compression.GZipStream(
                File.Open(file+".arms.gz",FileMode.CreateNew),System.IO.Compression.CompressionLevel.Fastest));
            output.Write(0x41524d31);output.Write(first);output.Write(end);output.Write(margin);
            output.Write(names[0]);output.Write(names[1]);output.Write(skipped);output.Write(skins.Count);
            foreach(var s in skins){
                output.Write(s.actor);output.Write(s.skin.name);output.Write(s.skin.sharedMesh.name);
                output.Write(s.parts.Count);
                foreach(var p in s.parts){output.Write(p.name);output.Write(p.kind.Length);}
            }
        }
        void Point(Vector3 p){output.Write(p.x);output.Write(p.y);output.Write(p.z);}
        void Joint(Transform t){
            Point(t.position);var q=t.rotation;output.Write(q.x);output.Write(q.y);output.Write(q.z);output.Write(q.w);
        }
        public void Capture(int tick,string hash){
            if(tick!=next++||tick>last)throw new InvalidDataException("Arm sample order");
            output.Write(tick);output.Write(hash??"");
            var area=new Bounds[4];var valid=new bool[4];var count=new int[4];
            var marks=new List<Vector3>[4];
            foreach(var s in skins)s.Bake(area,valid);
            for(int i=0;i<4;i++){marks[i]=new List<Vector3>();area[i].Expand(2*margin);}
            foreach(var s in skins)s.Select(area,valid,count,marks);
            for(int i=0;i<4;i++){
                Joint(wrists[i]);Joint(elbows[i]);output.Write(count[i]);
                foreach(var point in marks[i])Point(point);
            }
            foreach(var s in skins){
                output.Write(s.used.Count);
                foreach(int v in s.used){output.Write(v);Point(s.world[v]);}
                foreach(var p in s.parts){
                    output.Write(p.keep.Count);
                    foreach(int f in p.keep){
                        output.Write(f);output.Write(p.kind[f]);
                        for(int j=0;j<3;j++)output.Write(s.local[p.ix[f*3+j]]);
                    }
                }
            }
        }
        public void Dispose(){
            output.Dispose();
            foreach(var s in skins)UnityEngine.Object.Destroy(s.baked);
        }
    }
}
