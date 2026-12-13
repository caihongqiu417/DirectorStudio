using System;
using System.Collections;
using System.IO;
using UnityEditor;
using UnityEngine;
using NpcSandbox.Unity;

// 只复制到验证工程。编辑器进入播放模式后，用真实 DSP 时钟和本地临时 HTTP 服务运行。
public sealed partial class CheckPlayer : MonoBehaviour
{
    partial void VerifySkills();
    public static void Enter() => EditorApplication.EnterPlaymode();

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Spawn()
    {
        var host = new GameObject("Isolated test");
        if (!FindAnyObjectByType<AudioListener>()) host.AddComponent<AudioListener>();
        host.AddComponent<CheckPlayer>();
    }

    double deadline;
    NpcPlayer player;
    int starts, ends, skills, finished, interrupted, failed;
    bool cancelSkill, testingSandbox;

    void Update()
    {
        if (deadline != 0 && Time.realtimeSinceStartupAsDouble > deadline)
            Check(false, "运行超时，DSP=" + AudioSettings.dspTime + " frame=" + player.Frame);
    }

    static void Check(bool valid, string message)
    {
        if (valid) return;
        Debug.LogError("NPC_TEST_FAILED " + message);
        EditorApplication.Exit(1);
        throw new Exception(message);
    }

    IEnumerator Start()
    {
        deadline = Time.realtimeSinceStartupAsDouble + 15;
        player = gameObject.AddComponent<NpcPlayer>();
        player.endpoint = File.ReadAllText("endpoint.txt");
        player.CueStarted += cue =>
        {
            starts++;
            Debug.Log("NPC_TEST cue=" + cue.action + " frame=" + player.Frame + " text=" + cue.text);
            Check(cue.text != "旧请求", "已打断的回复自行启动");
            if (cancelSkill && cue.action == "skill") player.Interrupt();
        };
        player.CueEnded += cue => ends++;
        player.SkillRequested += cue =>
        {
            if (!testingSandbox) Check(cue.skill == "pulse" && cue.actor == "leaf", "映射错误");
            skills++;
        };
        player.Finished += () => finished++;
        player.Interrupted += () => interrupted++;
        player.Failed += error => { Debug.Log("NPC_TEST rejected " + error); failed++; };
        var request = new PrepareRequest {
            story = "旧请求", skills = new[] { "pulse" },
            pins = new[] { new Pin { shot = 2, actor = "leaf", action = "pulse" } },
            skillSeconds = new System.Collections.Generic.Dictionary<string, float> { ["pulse"] = .5f },
            cast = new[] { new CastMember { id = "river", name = "河" }, new CastMember { id = "leaf", name = "叶" } }
        };
        player.Prepare(request);
        yield return new WaitForSecondsRealtime(.35f);
        request.story = "新请求";
        player.Prepare(request);
        yield return new WaitUntil(() => player.Scheduled || !player.Busy);
        Check(player.Scheduled, "本机请求失败");
        var source = GetComponent<AudioSource>();
        var samples = new float[3];
        Check(source.clip && source.clip.channels == 1 && source.clip.frequency == 24000 &&
              source.clip.samples == 24000 && source.clip.GetData(samples, 0) &&
              samples[0] == -1f && samples[1] > .999f && samples[2] == 0, "PCM 解析错误");
        yield return new WaitUntil(() => !player.Busy);
        Check(starts == 2 && ends == 2 && skills == 1 && finished == 1 && interrupted == 1 &&
              failed == 0 && player.Frame == 30, "播放事件或作品时钟不一致");
        string json = File.ReadAllText("Assets/FirstTake/Rehearsal.json");
        player.PlayJson(json.Replace("\"frame\":48", "\"frame\":47"));
        yield return new WaitUntil(() => !player.Busy);
        Check(failed == 1 && starts == 2, "重叠片段未拒绝");
        player.PlayJson(json.Replace("\"pcm\":\"\"", "\"pcm\":\"AA==\""));
        yield return new WaitUntil(() => !player.Busy);
        Check(failed == 2 && starts == 2, "奇数字节 PCM 未拒绝");
        player.PlayJson(json.Replace("\"pcm\":\"\"", "\"pcm\":\"AAA=\""));
        yield return new WaitUntil(() => player.Frame >= 0 || !player.Busy);
        Check(source.clip && player.Busy, "没有开始播放");
        player.Interrupt();
        Check(!source.isPlaying && !source.clip && interrupted == 2, "打断未停音");
        cancelSkill = true;
        player.PlayJson(json);
        yield return new WaitUntil(() => !player.Busy);
        Check(interrupted == 3 && skills == 1 && finished == 1 && failed == 2,
              "在动作回调中打断后仍请求了技能");
        VerifySkills();
        if (File.Exists("sandbox.txt"))
        {
            deadline = Time.realtimeSinceStartupAsDouble + 90;
            testingSandbox = true;
            cancelSkill = false;
            player.endpoint = File.ReadAllText("sandbox.txt");
            string original = File.ReadAllText("source.take.json");
            var before = JsonUtility.FromJson<Take>(original);
            player.PlayJson(original);
            yield return new WaitUntil(() => player.Scheduled || !player.Busy);
            Check(source.clip && player.Scheduled, "无法加载沙盒示例");
            var first = before.cues[0];
            var beat = new Beat { actor = first.actor, target = first.target, action = first.action,
                                  skill = first.skill, text = "刚收到这封信吗？" };
            player.Revise(0, beat, camera: "wide");
            yield return new WaitUntil(() => !player.Busy);
            var after = JsonUtility.FromJson<Take>(player.LastJson);
            Check(finished == 2 && failed == 2 && after.cues[0].text == beat.text &&
                  after.cues[0].pcm != first.pcm && after.cues[0].camera == "wide",
                  "单镜修改没有更新台词、语音和机位");
            int delta = after.cues[0].frames - first.frames;
            for (int i = 1; i < before.cues.Length; i++)
                Check(after.cues[i].pcm == before.cues[i].pcm &&
                      after.cues[i].frame == before.cues[i].frame + delta, "改错了其他镜头");
            Debug.Log("NPC_TEST_REVISE_OK frames=" + after.frames + " shift=" + delta);
        }
        Debug.Log("NPC_TEST_OK interrupted=" + interrupted + " finished=" + finished + " skills=" + skills);
        EditorApplication.Exit(0);
    }
}
