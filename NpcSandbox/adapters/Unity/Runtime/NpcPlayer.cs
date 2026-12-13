using System;
using System.Collections;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;

namespace NpcSandbox.Unity
{
    /// <summary>一条独立演出轨。所有公开方法和事件都在 Unity 主线程上使用。</summary>
    public sealed class NpcPlayer : MonoBehaviour
    {
        public string endpoint = "http://127.0.0.1:47972/api/prepare";
        [Min(1)] public int timeoutSeconds = 240;
        [Range(.02f, .5f)] public float leadSeconds = .08f;

        public event Action<Cue> CueStarted, CueEnded, SkillRequested;
        public event Action Finished, Interrupted;
        public event Action<string> Failed;
        public int Fps { get; private set; }
        public int Frame { get; private set; } = -1;
        public bool Busy => lifetime != null;
        public bool Scheduled => take != null;
        public double StartDspTime { get; private set; }
        public string LastJson { get; private set; }

        AudioSource voice;
        AudioClip clip;
        CancellationTokenSource lifetime;
        UnityWebRequest pending;
        Take take;
        Cue current;
        int next;

        void Awake()
        {
            // 只停止本组件创建的音源，宿主已有的对白、背景音乐不受打断影响。
            voice = gameObject.AddComponent<AudioSource>();
            voice.playOnAwake = false;
            voice.spatialBlend = 0f;
            voice.pitch = 1f;
            voice.loop = false;
        }

        void OnDisable() => Interrupt();
        void OnDestroy() { if (voice) Destroy(voice); }

        /// <summary>异步解码整段 JSON。切换台本会立即停掉原表演。</summary>
        public void PlayJson(string json) => Begin(json, null);

        /// <summary>通过 HTTP 取得一段新表演。请在主线程调用。</summary>
        public void Prepare(PrepareRequest request)
        {
            if (request == null) throw new ArgumentNullException(nameof(request));
            Begin(request.ToJson(), endpoint);
        }

        [Serializable]
        sealed class Revision
        {
            public int index;
            public Beat beat;
            public string instruction, camera;
        }

        /// <summary>对最近载入的作品改一拍。index 从 0 开始，原始作品包含其他镜头的语音与宿主附加字段。</summary>
        public void Revise(int index, Beat beat, string instruction = "", string camera = "auto")
        {
            if (string.IsNullOrEmpty(LastJson)) throw new InvalidOperationException("还没有可修改的台本");
            if (beat == null) throw new ArgumentNullException(nameof(beat));
            var revision = new Revision { index = index, beat = beat, instruction = instruction, camera = camera };
            string fields = JsonUtility.ToJson(revision);
            string data = fields.Substring(0, fields.Length - 1) + ",\"take\":" + LastJson + "}";
            Begin(data, new Uri(new Uri(endpoint), "revise").AbsoluteUri);
        }

        void Begin(string data, string url)
        {
            Interrupt();
            // Interrupted 订阅者可能已经发出了更新的请求。
            if (Busy || !isActiveAndEnabled) return;
            lifetime = new CancellationTokenSource();
            Frame = -1;
            Fps = 0;
            StartCoroutine(Load(data, url, lifetime.Token));
        }

        IEnumerator Load(string data, string url, CancellationToken token)
        {
            if (url != null)
            {
                UnityWebRequestAsyncOperation operation;
                try
                {
                    pending = new UnityWebRequest(url, UnityWebRequest.kHttpVerbPOST);
                    pending.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(data));
                    pending.downloadHandler = new DownloadHandlerBuffer();
                    pending.SetRequestHeader("Content-Type", "application/json");
                    pending.timeout = Mathf.Max(1, timeoutSeconds);
                    pending.redirectLimit = 0;
                    operation = pending.SendWebRequest();
                }
                catch (Exception error) { Fail(error.Message); yield break; }
                yield return operation;
                if (token.IsCancellationRequested) yield break;
                if (pending.result != UnityWebRequest.Result.Success)
                {
                    Fail(pending.error);
                    yield break;
                }
                data = pending.downloadHandler.text;
                pending.Dispose();
                pending = null;
            }

            // 网络和解码都可能在玩家改戏之后才返回。旧任务只持有自己的取消标记。
            var decode = Task.Run(() => new PreparedTake(data, token), token);
            while (!decode.IsCompleted)
            {
                if (token.IsCancellationRequested) yield break;
                yield return null;
            }
            if (token.IsCancellationRequested) yield break;
            if (decode.IsFaulted) { Fail(decode.Exception.GetBaseException().Message); yield break; }
            try
            {
                var ready = decode.Result;
                if (ready.Audio != null)
                {
                    clip = AudioClip.Create("NPC dialogue", ready.Audio.Length, 1, PreparedTake.SampleRate, false);
                    if (!clip || !clip.SetData(ready.Audio, 0))
                        throw new InvalidOperationException("无法创建 NPC 语音缓冲");
                    voice.clip = clip;
                }
                take = ready.Take;
                LastJson = data;
                Fps = take.fps;
                next = 0;
                StartDspTime = AudioSettings.dspTime + Mathf.Clamp(leadSeconds, .02f, .5f);
                if (clip) voice.PlayScheduled(StartDspTime);
            }
            catch (Exception error) { Fail(error.Message); }
        }

        void Update()
        {
            if (take == null) return;
            double elapsed = AudioSettings.dspTime - StartDspTime;
            if (elapsed < 0) return;
            Frame = (int)Math.Min(take.frames, Math.Floor(elapsed * Fps));
            var session = lifetime;
            if (current != null && Frame >= current.frame + current.frames)
            {
                var ended = current;
                current = null;
                CueEnded?.Invoke(ended);
                if (session != lifetime) return;
            }
            if (Frame >= take.frames)
            {
                Clear();
                Finished?.Invoke();
                return;
            }
            // 跳过卡顿期间已完全过期的片段，避免恢复时补发一串技能请求。
            while (next < take.cues.Length && take.cues[next].frame <= Frame)
            {
                var cue = take.cues[next++];
                if (Frame >= cue.frame + cue.frames) continue;
                current = cue;
                CueStarted?.Invoke(cue);
                if (session == lifetime && cue.action == "skill")
                    SkillRequested?.Invoke(cue);
                return;
            }
        }

        public void Interrupt()
        {
            if (!Busy) return;
            Clear();
            Interrupted?.Invoke();
        }

        void Fail(string reason)
        {
            Clear();
            if (Failed == null) Debug.LogError(reason, this);
            else Failed.Invoke(reason);
        }

        void Clear()
        {
            lifetime.Cancel();
            lifetime.Dispose();
            lifetime = null;
            current = null;
            take = null;
            if (pending != null)
            {
                pending.Abort();
                pending.Dispose();
                pending = null;
            }
            if (voice)
            {
                voice.Stop();
                voice.clip = null;
            }
            if (clip) Destroy(clip);
            clip = null;
        }
    }
}
