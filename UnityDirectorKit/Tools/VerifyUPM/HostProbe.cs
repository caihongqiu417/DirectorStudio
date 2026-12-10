using System;
using System.Collections;
using System.IO;
using CinematicDirector;
using UnityEngine;
using UnityEngine.SceneManagement;

public sealed class HostProbe : MonoBehaviour
{
    public const int OriginalMask=(1<<30)|5;
    [Serializable] class Trial
    {
        public string scene,graphics,contactMesh,contactStatus,sourceActor,partner;
        public int initialCameras,actorCount,initialMask,activeMask,restoredMask;
        public float gapMeters;
        public bool hostPropSurvived,isolatedPhysics,stageUnloaded;
    }

    IEnumerator Start()
    {
        string output=Environment.GetEnvironmentVariable("DIRECTOR_UPM_TRIAL");
        string path=Environment.GetEnvironmentVariable("DIRECTOR_UPM_PROJECT");
        var hostCamera=GameObject.Find("Existing camera")?.GetComponent<Camera>();
        var prop=GameObject.Find("Existing prop");
        var trial=new Trial {scene=prop?"existing":"empty",graphics=SystemInfo.graphicsDeviceType.ToString(),
            initialCameras=Camera.allCamerasCount,initialMask=hostCamera?hostCamera.cullingMask:0};
        DirectorWorkbench director=DirectorWorkbench.Open();
        var stage=director.ShotCamera.gameObject.scene;
        trial.isolatedPhysics=!stage.GetPhysicsScene().Equals(gameObject.scene.GetPhysicsScene());
        trial.activeMask=hostCamera?hostCamera.cullingMask:0;
        director.OpenProject(path);director.Seek(2.4f);
        yield return null;
        yield return null;
        var actors=director.Cast.Performers;
        var source=actors[0];var contact=source.Actor.contacts[0];
        bool found=director.Cast.TryContactSample(source.Id,contact.id,out var sample);
        trial.actorCount=actors.Count;trial.sourceActor=source.Id;trial.partner=contact.targetId;
        trial.contactMesh=contact.surface.meshName;trial.gapMeters=sample.gapMeters;trial.contactStatus=sample.status.ToString();
        var rt=director.ShotCamera.targetTexture;
        var previous=RenderTexture.active;RenderTexture.active=rt;
        var shot=new Texture2D(rt.width,rt.height,TextureFormat.RGB24,false);
        shot.ReadPixels(new Rect(0,0,rt.width,rt.height),0,0);shot.Apply();
        File.WriteAllBytes(Path.Combine(output,"viewport.png"),shot.EncodeToPNG());
        RenderTexture.active=previous;Destroy(shot);
        // 保存工作区中的副本，卸载排演场后宿主相机与物体仍能继续使用。
        director.SaveProject();Destroy(director.gameObject);
        for(int frame=0;frame<180 && stage.isLoaded;frame++)yield return null;
        trial.stageUnloaded=!stage.isLoaded;trial.restoredMask=hostCamera?hostCamera.cullingMask:0;
        trial.hostPropSurvived=prop && prop.GetComponent<Collider>().enabled &&
            Physics.Raycast(new Vector3(30,5,0),Vector3.down,out var hit,10) && hit.collider.gameObject==prop;
        File.WriteAllText(Path.Combine(output,"runtime.json"),JsonUtility.ToJson(trial,true));
        bool hostOK=trial.scene=="existing"?trial.initialCameras==1 && trial.initialMask==OriginalMask &&
            trial.activeMask==5 && trial.restoredMask==OriginalMask && trial.hostPropSurvived:trial.initialCameras==0;
        bool ok=trial.actorCount==2 && contact.HasSurface && found && sample.status==CastContactStatus.Reached &&
            trial.gapMeters<=CastWorkbench.ContactToleranceMeters && trial.isolatedPhysics && trial.stageUnloaded && hostOK;
        Application.Quit(ok?0:7);
    }
}
