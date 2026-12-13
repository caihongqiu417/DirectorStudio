using NpcSandbox.Unity;
using UnityEngine;

[RequireComponent(typeof(NpcPlayer))]
public sealed class FirstTake : MonoBehaviour
{
    [Tooltip("拖入台本 JSON 可离线播放，留空时请求本机服务")]
    public TextAsset take;
    public string story = "阿云和文笙在山路上遇见，阿云演示微光术，文笙问起它的来历。";
    NpcPlayer player;

    void Awake() => player = GetComponent<NpcPlayer>();

    void OnEnable()
    {
        player.CueStarted += Subtitle;
        player.SkillRequested += RequestSkill;
        player.Failed += Report;
    }

    void OnDisable()
    {
        player.CueStarted -= Subtitle;
        player.SkillRequested -= RequestSkill;
        player.Failed -= Report;
    }

    void Start()
    {
        if (take) player.PlayJson(take.text);
        else Generate("");
    }

    public void Generate(string intervention)
    {
        player.Prepare(new PrepareRequest {
            story = story, intervention = intervention,
            cast = new[] { new CastMember { id = "a", name = "阿云" },
                           new CastMember { id = "b", name = "文笙" } },
            skills = new[] { "pulse" }
        });
    }

    public void Stop() => player.Interrupt();

    void Subtitle(Cue cue) => Debug.Log($"第 {player.Frame} 帧　{cue.actor}　{cue.text}");
    void Report(string reason) => Debug.LogError(reason);

    void RequestSkill(Cue cue)
    {
        // 在自己项目中把这一行日志换成角色技能组件的请求调用。
        if (cue.skill == "pulse") Debug.Log($"请求 {cue.actor} 对 {cue.target} 演示微光术");
    }
}
