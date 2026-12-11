using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using UnityEngine;

internal sealed class DirectorAudio
{
    internal const int Rate = 48000;
    internal sealed class Source
    {
        public int channels, rate;
        public float[] samples;
        public int Frames => samples.Length / channels;
    }
    private readonly Dictionary<string, Source> library = new Dictionary<string, Source>();
    private readonly Dictionary<DialogueCue, AudioSource> voices = new Dictionary<DialogueCue, AudioSource>();
    private readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
    private readonly GameObject host;
    internal DirectorAudio(GameObject host) { this.host = host; }
    // 对白之外由片场推算出来的声音，比如对战的击打和技能
    internal Func<DirectorProject,List<DialogueCue>> extra;
    IEnumerable<DialogueCue> All(DirectorProject project)
    {
        // 台词轨「静音」只关声音：字幕照常显示，所以这里只跳过音频。
        foreach (var cue in project.dialogue)
        {
            var owner = project.actors.Find(a => a.id == cue.actor);
            if (owner != null && owner.speechMuted) continue;
            yield return cue;
        }
        var more = extra?.Invoke(project);
        if (more != null) foreach (var cue in more) yield return cue;
    }

    internal static Source ReadFile(string path)
    {
        using (var f = File.OpenRead(path))
        using (var r = new BinaryReader(f))
        {
            string Tag() { return Encoding.ASCII.GetString(r.ReadBytes(4)); }
            if (Tag() != "RIFF") throw new InvalidDataException("需要 RIFF WAV 音频。");
            r.ReadUInt32();
            if (Tag() != "WAVE") throw new InvalidDataException("文件不是 WAV 音频。");
            int format = 0, channels = 0, rate = 0, bits = 0, stride = 0;
            long audioOffset = 0;
            int byteCount = 0;
            while (f.Position + 8 <= f.Length)
            {
                string tag = Tag();
                uint size = r.ReadUInt32();
                long pos = f.Position, end = pos + size;
                if (end > f.Length) throw new InvalidDataException("WAV 数据不完整。");
                if (tag == "fmt " && size >= 16)
                {
                    format = r.ReadUInt16(); channels = r.ReadUInt16(); rate = r.ReadInt32();
                    r.ReadUInt32(); stride = r.ReadUInt16(); bits = r.ReadUInt16();
                    if (format == 65534 && size >= 40) { f.Position = pos + 24; format = r.ReadUInt16(); }
                }
                if (tag == "data") { audioOffset = pos; byteCount = checked((int)size); }
                f.Position = end + (size % 2);
            }
            bool pcm = format == 1 && (bits == 8 || bits == 16 || bits == 24 || bits == 32);
            if ((!pcm && !(format == 3 && bits == 32)) || channels < 1 || channels > 2 || rate < 1 || stride != channels * (bits / 8) || byteCount < stride)
                throw new InvalidDataException("请选择单声道或双声道 PCM / Float WAV。");
            f.Position = audioOffset;
            var data = new float[(byteCount / stride) * channels];
            for (int i = 0; i < data.Length; i++)
            {
                if (format == 3) data[i] = r.ReadSingle();
                else if (bits == 8) data[i] = (r.ReadByte() - 128) / 128f;
                else if (bits == 16) data[i] = r.ReadInt16() / 32768f;
                else if (bits == 24) data[i] = (r.ReadByte() | r.ReadByte() << 8 | r.ReadSByte() << 16) / 8388608f;
                else data[i] = r.ReadInt32() / 2147483648f;
            }
            return new Source { channels = channels, rate = rate, samples = data };
        }
    }

    private Source Get(string uri, string projectPath)
    {
        if (!library.TryGetValue(uri, out var source))
        {
            source = ReadFile(Path.IsPathRooted(uri) && File.Exists(uri) ? uri : ProjectFiles.ResolveMedia(uri, projectPath));
            library.Add(uri, source);
        }
        return source;
    }

    internal void Sync(DirectorProject project,string path,int frame,bool playing,float rate)
    {
        if (!playing) { Stop(); return; }
        foreach (var cue in All(project))
        {
            if (string.IsNullOrEmpty(cue.audio)) continue;
            voices.TryGetValue(cue, out var voice);
            if (frame < cue.start || frame >= (long)cue.start + cue.length)
            {
                if (voice != null) { UnityEngine.Object.Destroy(voice); voices.Remove(cue); }
                continue;
            }
            if (voice != null) continue;
            var source = Get(cue.audio, path);
            int sample = (int)(((long)frame - cue.start) * source.rate / project.fps);
            if (sample >= source.Frames) continue;
            if (!clips.TryGetValue(cue.audio, out var clip))
            {
                clip = AudioClip.Create(Path.GetFileName(cue.audio), source.Frames, source.channels, source.rate, false);
                clip.SetData(source.samples, 0);
                clips.Add(cue.audio, clip);
            }
            voice = host.AddComponent<AudioSource>();
            voice.clip = clip; voice.playOnAwake = false;voice.pitch=rate;
            voice.timeSamples = sample;
            voice.Play();
            voices.Add(cue, voice);
        }
    }

    internal byte[] Mix(DirectorProject project, string path, long from, int count)
    {
        float[] mix = new float[count * 2];
        foreach (var cue in All(project))
        {
            if (string.IsNullOrEmpty(cue.audio)) continue;
            long first = (long)cue.start * Rate / project.fps;
            long end = ((long)cue.start + cue.length) * Rate / project.fps;
            if (from >= end || from + count <= first) continue;
            var source = Get(cue.audio, path);
            for (long t = Math.Max(first, from); t < Math.Min(end, from + count); t++)
            {
                double pos = (t - first) * ((double)source.rate / Rate);
                int n = (int)pos;
                if (n >= source.Frames) break;
                int m = Math.Min(n + 1, source.Frames - 1);
                for (int c = 0; c < 2; c++)
                {
                    int inputChannel = Math.Min(c, source.channels - 1);
                    mix[(int)(t - from) * 2 + c] += Mathf.Lerp(source.samples[n * source.channels + inputChannel],
                        source.samples[m * source.channels + inputChannel], (float)(pos - n));
                }
            }
        }
        byte[] bytes = new byte[mix.Length * 2];
        for (int i = 0; i < mix.Length; i++)
        {
            short v = (short)Mathf.RoundToInt(Mathf.Clamp(mix[i], -1, 1) * 32767);
            bytes[2*i] = (byte)v; bytes[2*i+1] = (byte)(v >> 8);
        }
        return bytes;
    }

    internal void Stop()
    {
        foreach (var source in voices.Values)
        {
            source.Stop();
            UnityEngine.Object.Destroy(source);
        }
        voices.Clear();
    }

    internal void Clear()
    {
        Stop();
        foreach (var c in clips.Values) UnityEngine.Object.Destroy(c);
        clips.Clear();
        library.Clear();
    }
}
