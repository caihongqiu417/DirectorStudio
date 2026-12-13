using System;
using System.IO;
using System.Text;
using System.Threading;
using UnityEditor;
using UnityEngine;

namespace SkillStudio
{
    public static class SkillMenu
    {
        static CancellationTokenSource pending;
        [MenuItem("Tools/SkillStudio/New project")]
        public static void Create()=>Edit("{}");
        [MenuItem("Tools/SkillStudio/Edit project JSON")]
        public static void Pick()
        {
            var path=EditorUtility.OpenFilePanel("SkillStudio",Application.dataPath,"json");
            if(path.Length>0)Edit(File.ReadAllText(path));
        }
        [MenuItem("Tools/SkillStudio/Cancel session")]
        public static void Cancel()=>pending?.Cancel();
        static async void Edit(string input)
        {
            if(pending!=null){Debug.LogWarning("SkillStudio is already open.");return;}
            using(pending=new CancellationTokenSource()){
                AssemblyReloadEvents.beforeAssemblyReload+=Cancel;
                EditorApplication.quitting+=Cancel;
                try{
                    if(!int.TryParse(Environment.GetEnvironmentVariable("SKILL_PORT"),out int port))port=48937;
                    var json=await SkillWorkbench.EditAsync(input,pending.Token,port:port);
                    if(pending.IsCancellationRequested)return;
                    var path=EditorUtility.SaveFilePanel("Save confirmed SkillStudio project",
                        Application.dataPath,"skill-project","json");
                    if(path.Length==0)return;
                    File.WriteAllText(path,json,new UTF8Encoding(false));
                    AssetDatabase.Refresh();
                }catch(OperationCanceledException){Debug.Log("SkillStudio session cancelled.");}
                catch(Exception e){Debug.LogError("Start SkillStudio locally, then check the project and port. "+e.Message);}
                finally{
                    AssemblyReloadEvents.beforeAssemblyReload-=Cancel;
                    EditorApplication.quitting-=Cancel;
                    pending=null;
                }
            }
        }
    }
}
