using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

internal static class ProjectFiles
{
    internal static string Documents => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "导演片场");
    internal static string Draft => Path.Combine(Application.persistentDataPath, "恢复", "当前草稿.director");
    internal static string MediaCache => Path.Combine(Application.persistentDataPath, "音频");

    internal static string ImportWav(string source)
    {
        DirectorAudio.ReadFile(source);
        using (var stream = File.OpenRead(source))
        using (var algorithm = SHA256.Create())
        {
            string hash = BitConverter.ToString(algorithm.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
            Directory.CreateDirectory(MediaCache);
            string name = hash + ".wav";
            string dest = Path.Combine(MediaCache, name);
            if (!File.Exists(dest)) File.Copy(source, dest);
            return "Media/" + name;
        }
    }

    internal static string ResolveMedia(string uri, string projectFile)
    {
        if (string.IsNullOrEmpty(uri)) return null;
        string name = Path.GetFileName(uri);
        if (uri != "Media/" + name || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            throw new InvalidDataException("音频引用应为工程内 Media 目录的文件。");
        if (!string.IsNullOrEmpty(projectFile))
        {
            string next = Path.Combine(Path.GetDirectoryName(projectFile), "Media", name);
            if (File.Exists(next)) return next;
        }
        string cached = Path.Combine(MediaCache, name);
        if (File.Exists(cached)) return cached;
        throw new FileNotFoundException("缺少音频。请将原工程的 Media 文件夹一起复制。", uri);
    }

    internal static void Save(DirectorProject project, string dest, string previous)
    {
        string folder = Path.GetDirectoryName(Path.GetFullPath(dest));
        Directory.CreateDirectory(folder);
        foreach (var cue in project.dialogue)
        {
            if (string.IsNullOrEmpty(cue.audio)) continue;
            string file = ResolveMedia(cue.audio, previous);
            string media = Path.Combine(folder, "Media", Path.GetFileName(file));
            Directory.CreateDirectory(Path.GetDirectoryName(media));
            if (!File.Exists(media)) File.Copy(file, media);
        }
        LookReferences.CopyForProject(project,dest,previous);
        BoardMedia.Copy(project,dest,previous);
        PropGlb.CopyForProject(project,dest,previous);
        MotionBvhMedia.Save(project,dest,previous);
        FaceCaptureMedia.Save(project,dest,previous);
        EnvironmentMedia.Save(project,dest);
        string temp = dest + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllText(temp, JsonUtility.ToJson(project, true), new UTF8Encoding(false));
        try
        {
            if (File.Exists(dest)) File.Replace(temp, dest, null);
            else File.Move(temp, dest);
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    internal static DirectorProject Read(string path)
    {
        var doc = JsonUtility.FromJson<DirectorProject>(File.ReadAllText(path, Encoding.UTF8));
        if (doc == null || doc.version != 1 || doc.duration < 1 || doc.fps < 1 || doc.fps > 120 ||
            doc.stage == null || doc.shots == null || doc.actors == null || doc.props == null || doc.dialogue == null)
            throw new InvalidDataException("此文件缺少工程字段，或使用了不支持的版本。");
        if(doc.canvasWidth<=0 || doc.canvasHeight<=0){doc.canvasWidth=1280;doc.canvasHeight=720;}
        if(doc.textureDetail<=0)doc.textureDetail=1024;
        if(doc.pictureSamples<1)doc.pictureSamples=64;
        if(doc.movieSamples<1)doc.movieSamples=64;
        if(doc.rayBounces<1)doc.rayBounces=5;
        if(doc.canvasWidth>8192 || doc.canvasHeight>8192)throw new InvalidDataException("单边画幅超过 8192 像素。");
        if(doc.lamps==null)doc.lamps=new System.Collections.Generic.List<StudioLamp>();
        PropStudioLights.RestorePreviewScale(doc);
        if(doc.look==null)doc.look=new FilmLook();
        if(doc.stageCues==null)doc.stageCues=new System.Collections.Generic.List<StageCue>();
        foreach (var actor in doc.actors)
            if (actor == null || actor.actions == null || actor.path == null || actor.face == null)
                throw new InvalidDataException("演员轨道不完整。");
        foreach (var shot in doc.shots)
            if (shot == null || shot.keys == null) throw new InvalidDataException("镜头轨道不完整。");
        foreach(var shot in doc.shots)
        {
            if(shot.overrideLook && shot.look==null || shot.overrideSceneLook && shot.sceneLook==null)
                throw new InvalidDataException("镜头所指定的画风数据缺失。");
        }
        foreach (var cue in doc.dialogue){
            if (!string.IsNullOrEmpty(cue.audio)) ResolveMedia(cue.audio, path);
            DialogueLips.Validate(cue.lips);
        }
        LookReferences.CheckCubes(doc,path);
        EnvironmentMedia.Reopen(doc,path);
        PropGlb.CacheProject(doc,path);
        MotionBvhMedia.Reopen(doc,path);
        FaceCaptureMedia.Reopen(doc,path);
        BoardMedia.Reopen(doc,path);
        FilmCastPreset.BindTemplate(doc);
        return doc;
    }
}
