using System;
using System.IO;
using UnityEngine;

// Called before playback in a private test build. Files never leave this run.
public sealed partial class DirectorApp
{
    internal void CheckGuardCases(string directory) {
        string raw=JsonUtility.ToJson(Project);
        if(!raw.StartsWith("{"))throw new InvalidDataException("No project");
        string body=raw.Substring(1);
        void TryCase(string file,string prefix,bool reject) {
            string path=Path.Combine(directory,file+".director");
            if(File.Exists(path))throw new IOException("Test path exists");
            string doc="{"+prefix+","+body;
            File.WriteAllText(path,doc);
            bool refused=false;
            try{RefuseLinkedFile(path,false);}
            catch(InvalidDataException){refused=true;}
            if(refused!=reject||File.ReadAllText(path)!=doc)
                throw new InvalidDataException("Guard mismatch "+file);
            Debug.Log("GUARD_CASE "+file+" "+refused);
        }
        TryCase("text","\"notes\":\"cineArm\"",false);
        TryCase("nested","\"notes\":{\"cineArm\":true}",false);
        TryCase("escaped","\"\\u0063ineArm\":{}",true);
        TryCase("present","\"cineArm\":{}",true);
    }
}
