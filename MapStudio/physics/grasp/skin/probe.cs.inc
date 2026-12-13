// Compiled into the archived PartnerHandsProbe class in the isolated copy.
    static void WriteOptional(BinaryWriter file,Transform joint)
    {
        if (joint) WriteJoint(file,joint);
        else for(int k=0;k<7;k++) file.Write(float.NaN);
    }
    static void Repose(DirectorApp app,string id,string side,BinaryReader edits)
    {
        Vector3 p=new Vector3(-edits.ReadSingle(),edits.ReadSingle(),edits.ReadSingle());
        Quaternion q=new Quaternion(edits.ReadSingle(),-edits.ReadSingle(),-edits.ReadSingle(),edits.ReadSingle());
        var swivel=-edits.ReadSingle();
        if(float.IsNaN(p.x)) return;
        var arm=app.Stage.PoseRigForActor(id).arms[side];
        TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,p,
            app.Stage.LimbHint(id,side,false),1,swivel,true);
        arm.hand.rotation=q;
    }
    static void Record(DirectorApp app,int index,string path,string job)
    {
        var actors=app.Project.actors;
        var sides=new[]{"Right","Left"};
        if(job=="source"){
            app.Project.handoffs.Clear();
            app.Stage.Prepare(app.Project);
        }
        int count=app.Project.duration;
        app.Seek(0);
        var surfaces=actors.SelectMany(actor=>sides.Select(side=>HandMesh(app,actor.id,side,false))).ToArray();
        var landmarks=actors.SelectMany(actor=>sides.Select(side=>{
            var rig=app.Stage.PoseRigForActor(actor.id);
            var roles=app.Stage.GripQaRoles(actor.id,side);
            var middle=roles.FirstOrDefault(kv=>kv.Value==7).Key;
            return new[]{rig.Bone(side+"UpperArm"),rig.Bone(side+"Forearm"),rig.Bone(side+"Hand"),middle,
                         rig.Bone("Pelvis"),rig.Bone("Chest"),rig.Bone(side+"Foot"),rig.Bone(side+"Shoulder")};
        })).ToArray();
        var targets=Path.Combine(path,index+"-targets.bin");
        using(var edits=File.Exists(targets)?new BinaryReader(File.OpenRead(targets)):null)
        using(var joints=new BinaryWriter(File.Create(Path.Combine(path,index+"-joints.bin"))))
        using(var file=new BinaryWriter(File.Create(Path.Combine(path,index+"-mesh.bin")))){
            foreach(var hand in surfaces) Topology(file,hand);
            file.Write(count);
            for(int i=0;i<count;i++){
                int t=job=="reverse"?count-1-i:i;
                app.Seek(t);
                if(edits!=null){
                    edits.BaseStream.Position=t*surfaces.Length*8*sizeof(float);
                    foreach(var actor in actors) foreach(var side in sides) Repose(app,actor.id,side,edits);
                }
                foreach(var hand in landmarks) foreach(var joint in hand) WriteOptional(joints,joint);
                foreach(var hand in surfaces) WritePose(file,hand);
            }
        }
        foreach(var patch in surfaces.SelectMany(h=>h)) Destroy(patch.baked);
    }
    IEnumerator Start()
    {
        yield return null;
        try {
            var folder=Environment.GetEnvironmentVariable("SKIN_LOCATION");
            var output=Environment.GetEnvironmentVariable("SKIN_OUT");
            var job=Environment.GetEnvironmentVariable("SKIN_JOB");
            var app=GetComponent<DirectorApp>();
            int index=0;
            foreach(var name in File.ReadAllLines(Path.Combine(folder,"names.txt"))){
                string file=Path.Combine(folder,name+".director");
                app.OpenPath(file);
                if(app.ProjectPath!=file || app.Project.handoffs.Count!=1) throw new Exception(app.Status);
                Record(app,index,output,job);
                Debug.Log("BODY_SAMPLE "+index+" "+app.Project.duration);
                index++;
            }
            File.WriteAllText(Path.Combine(output,"complete.txt"),"OK");
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
