using System;
using System.Collections;
using System.IO;
using UnityEngine;

// 通过片场的「打包可编辑作品」保存试镜。重新打开需能找回每位演员的骨架。
public sealed class ScreenTestPackage : MonoBehaviour
{
    IEnumerator Start()
    {
        yield return null;
        var app=GetComponent<DirectorApp>();
        string file=Environment.GetEnvironmentVariable("DIRECTOR_AUDITION_PACKAGE");
        string source=Environment.GetEnvironmentVariable("DIRECTOR_AUDITION_SOURCE");
        if(!string.Equals(source,app.ProjectPath,StringComparison.OrdinalIgnoreCase)){
            Debug.LogError("试镜工程没有打开。"+app.Status);Application.Quit(2);yield break;
        }
        app.SavePackagePath(file);
        while(app.Packaging)yield return null;
        if(!File.Exists(file)){Debug.LogError(app.Status);Application.Quit(3);yield break;}
        string local=ProjectPackage.Unpack(file,Application.temporaryCachePath,default);
        try{
            var roundTrip=ProjectPackage.OpenLocal(local);
            if(roundTrip.actors.Count!=app.Project.actors.Count || roundTrip.shots.Count!=app.Project.shots.Count)
                throw new InvalidDataException("重开的试镜缺少演员或摄影机。");
            foreach(var actor in roundTrip.actors)
                if(ImportedCastGlb.Has(actor.asset) && !File.Exists(Path.Combine(Path.GetDirectoryName(local),"Models",PropGlb.Name(actor.asset))))
                    throw new InvalidDataException("试镜包缺少 "+actor.name+" 的模型。");
            Debug.Log("SCREEN_TEST_PACKAGE_OK "+file);Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(4);}
        finally{ProjectPackage.RemoveOwned(Path.GetDirectoryName(local));}
    }
}
