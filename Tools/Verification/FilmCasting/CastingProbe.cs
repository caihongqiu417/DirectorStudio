using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class CastingProbe : MonoBehaviour
{
    static void Check(bool ok,string title){if(!ok)throw new Exception(title);Debug.Log("CAST_OK "+title);}
    DirectorApp app;
    string folder;

    IEnumerator Start()
    {
        yield return null;
        app=GetComponent<DirectorApp>();folder=Environment.GetEnvironmentVariable("DIRECTOR_CAST_RESULT");
        var checks=Verify();
        while(true){
            bool more;
            try{more=checks.MoveNext();}
            catch(Exception e){Debug.LogException(e);Application.Quit(3);yield break;}
            if(!more)break;
            yield return checks.Current;
        }
        Application.Quit(0);
    }
    IEnumerator Verify()
    {
        var shelf=FilmCastPreset.Installed();
        Check(shelf.Any(s=>s.name=="Einar") && shelf.All(s=>s.name!="Rain"),"installed-shelf");
        app.OpenExample("HarborLetter");
        var film=app.Project;
        var pilot=film.actors.Single(a=>a.id=="a");var partner=film.actors.Single(a=>a.id=="b");
        Check(film.importedCast.Single().name=="Einar" && ImportedCastGlb.Has(pilot.asset),"cast-einar");
        Check(string.IsNullOrEmpty(partner.asset) && film.dialogue.Any(d=>d.actor==partner.id),"uncast-speaking-role");
        app.Seek(63);
        Check(app.Stage.TryCameraTarget(pilot.id,out var eyes),"eye-target");
        var screen=app.Stage.FilmCamera.WorldToViewportPoint(eyes);
        Check(screen.z>0 && screen.y>.45f && screen.y<.84f,"eye-framing "+screen);
        string save=Path.Combine(folder,"海港来信.director");
        app.SavePath(save);app.OpenPath(save);film=app.Project;pilot=film.actors[0];
        Check(File.Exists(save) && Directory.GetFiles(Path.Combine(folder,"Models"),"*.glb").Length==1,"self-contained-actor");
        string package=Path.Combine(folder,"海港来信.directorpack");
        app.SavePackagePath(package);
        while(app.Packaging)yield return null;
        Check(File.Exists(package),"editable-package");
        foreach(var entry in LocomotionLibrary.Installed.motions){
            ProjectMotion motion=null;app.OpenLibraryMotion(entry,m=>motion=m);
            while(app.ImportingBvh)yield return null;
            Check(motion!=null && app.Stage.CanUseBvh(pilot.id,entry.asset,out _),"motion-"+entry.locomotion);
            var cue=app.AddBvhRange(pilot.id,motion.asset,0,0,48);
            Check(cue!=null && cue.clip==entry.asset && motion.joints.Count==19 && motion.credit.Contains("CMU"),"append-"+entry.locomotion);
        }
        File.WriteAllText(Path.Combine(folder,"verified.txt"),"Windows Player: catalog, portable cast, framing and four captured performances verified.");
    }
}
