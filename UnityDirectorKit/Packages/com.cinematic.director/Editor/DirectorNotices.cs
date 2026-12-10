using System.IO;
using UnityEditor;
using UnityEditor.Callbacks;
using UnityEngine;

namespace CinematicDirector.EditorTools
{
    internal static class DirectorNotices
    {
        // 独立客户端和其他 Windows 宿主都带有 Resources 里的角色，署名随每次构建写出。
        [PostProcessBuild(50)]
        static void CopyCastCredits(BuildTarget target, string file)
        {
            if (target != BuildTarget.StandaloneWindows64 && target != BuildTarget.StandaloneWindows) return;
            var credits = Resources.Load<TextAsset>("CinematicGuest/Einar-Credits");
            if (!credits) return;
            string folder = Path.Combine(Path.GetDirectoryName(file), "ThirdPartyNotices");
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "Einar.txt"), credits.text);
        }
    }
}
