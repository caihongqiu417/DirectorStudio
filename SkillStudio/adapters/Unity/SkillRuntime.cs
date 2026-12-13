using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using UnityEngine;

namespace SkillStudio
{
    // Load trusted, schema-validated project.json from the SDK. One instance
    // owns one cast snapshot and one reusable frame buffer. Dispose on teardown.
    public sealed class SkillRuntime : IDisposable
    {
        [Serializable,StructLayout(LayoutKind.Sequential)]
        public struct Point
        {
            public double x, y, z;
            public Vector3 World => new Vector3((float)-x,(float)y,(float)z);
            public static Point FromWorld(Vector3 v) => new Point { x=-v.x, y=v.y, z=v.z };
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct Actor
        {
            public int id, team, immune, reserved;
            public Point pos, velocity;
            public double radius, height;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Cast
        {
            public int target, order, path, effect, count, stacks;
            public double release, interval, range, bend, lift, speed, radius, area, duration, trail;
            public Point origin, aim;
        }
        [StructLayout(LayoutKind.Sequential)]
        public struct Shot
        {
            public int id, target, trailCount, ended;
            public Point pos;
            public double progress;
        }
        [StructLayout(LayoutKind.Sequential)]
        public struct Contact
        {
            public int shot, target, immune, secondary;
            public Point pos;
            public double time;
        }
        [StructLayout(LayoutKind.Sequential)]
        public struct Status
        {
            public int target, effect, stacks, active;
            public double start, end;
        }
        [StructLayout(LayoutKind.Sequential)]
        public struct Movement
        {
            public Point pos, velocity;
            public double distance;
        }

        #pragma warning disable 0649
        [Serializable] class Recipe
        {
            public string target, sort, path, pattern, effect;
            public int count, stacks;
            public double release, interval, range, bend, lift, speed, radius, area, duration, trail;
        }
        [Serializable] class Entity
        {
            public int id, team;
            public bool immune;
            public Point pos, velocity;
            public double radius, height;
        }
        [Serializable] class Project
        {
            public string format;
            public int fps;
            public Recipe[] skills;
            public Entity[] actors;
            public Point aim;
        }
        #pragma warning restore 0649

        const int ShotsAt=16, ContactsAt=ShotsAt+32*2976, StatusesAt=ContactsAt+32*65*48;
        sealed class FrameHandle : SafeHandleZeroOrMinusOneIsInvalid
        {
            public FrameHandle() : base(true) => SetHandle(Marshal.AllocHGlobal(StatusesAt+64*32));
            protected override bool ReleaseHandle() { Marshal.FreeHGlobal(handle); return true; }
        }
        [DllImport("SkillRuntime",CallingConvention=CallingConvention.Cdecl)]
        static extern int sk_abi();
        [DllImport("SkillRuntime",CallingConvention=CallingConvention.Cdecl)]
        static extern int sk_sample_motion(ref Cast cast, [In] Actor[] entities, int n, double time,
            FrameHandle result, [Out] Movement[] motion);
        [DllImport("SkillRuntime",CallingConvention=CallingConvention.Cdecl)]
        static extern int sk_sample_origins(ref Cast cast, [In] Actor[] entities, int n, double time,
            FrameHandle result, [Out] Movement[] motion, [In] Point[] origins, int originCount);
        readonly FrameHandle buffer;
        Cast cast;
        public int Fps {get;}
        public Actor[] Actors {get;}
        public Movement[] Motion {get;}
        public int ShotCount {get;private set;}
        public int ContactCount {get;private set;}
        public int StatusCount {get;private set;}
        public Vector3 Aim {get=>cast.aim.World; set=>cast.aim=Point.FromWorld(value);}

        // project@1 files predating local effects have no pattern. A sweep
        // action alone is an animation and must keep its original flight.
        static int NativePath(Recipe s)
        {
            if(s.pattern=="sweep")return 5;
            if(s.pattern=="field")return 6;
            if(!string.IsNullOrEmpty(s.pattern)&&s.pattern!="flight")
                throw new InvalidDataException("Unknown SkillStudio pattern");
            return Array.IndexOf(new[]{"line","arc","home","return","orbit"},s.path);
        }

        public SkillRuntime(string json,int slot=0)
        {
            if(sk_abi()!=1 || Marshal.SizeOf<Actor>()!=80 || Marshal.SizeOf<Cast>()!=152)
                throw new InvalidOperationException("Skill runtime ABI mismatch");
            var doc=JsonUtility.FromJson<Project>(json);
            if(doc?.format!="skillstudio/project@1" || slot<0 || doc.skills==null || slot>=doc.skills.Length ||
               doc.actors==null || doc.actors.Length<1 || doc.actors.Length>64 || doc.fps<=0)
                throw new InvalidDataException("Expected a SkillStudio project and a valid slot");
            Fps=doc.fps;
            Recipe s=doc.skills[slot];
            cast=new Cast {
                target=Array.IndexOf(new[]{"enemy","ally","self","ground"},s.target),
                order=Array.IndexOf(new[]{"nearest","farthest","cluster"},s.sort),
                path=NativePath(s),
                effect=Array.IndexOf(new[]{"freeze","slow","root","silence","haste","none"},s.effect),
                count=s.count, stacks=s.stacks, release=s.release, interval=s.interval, range=s.range,
                bend=s.bend, lift=s.lift, speed=s.speed, radius=s.radius, area=s.area,
                duration=s.duration, trail=s.trail, aim=doc.aim
            };
            Actors=Array.ConvertAll(doc.actors,a=>new Actor {
                id=a.id, team=a.team, immune=a.immune?1:0, pos=a.pos,
                velocity=a.velocity, radius=a.radius, height=a.height
            });
            Motion=new Movement[Actors.Length];
            buffer=new FrameHandle();
        }

        // releaseSocket is sampled once at first emission, not the live hand
        // position on each call. Inputs and output properties use host metres.
        public void Sample(double seconds,Vector3 releaseSocket,Point[] origins=null)
        {
            cast.origin=Point.FromWorld(releaseSocket);
            int code=origins==null || origins.Length==0
                ? sk_sample_motion(ref cast,Actors,Actors.Length,seconds,buffer,Motion)
                : sk_sample_origins(ref cast,Actors,Actors.Length,seconds,buffer,Motion,origins,origins.Length);
            if(code!=0)throw new InvalidDataException("Cannot sample cast, runtime code "+code);
            ShotCount=Read<int>(0);
            ContactCount=Read<int>(4);
            StatusCount=Read<int>(8);
        }
        T Read<T>(int offset) where T:struct
        {
            if(buffer.IsClosed)throw new ObjectDisposedException(nameof(SkillRuntime));
            var value=Marshal.PtrToStructure<T>(IntPtr.Add(buffer.DangerousGetHandle(),offset));
            GC.KeepAlive(buffer);
            return value;
        }
        static int Index(int i,int count) => i>=0&&i<count?i:throw new ArgumentOutOfRangeException(nameof(i));
        public Shot GetShot(int i) => Read<Shot>(ShotsAt+2976*Index(i,ShotCount));
        public Point GetTrailPoint(int i,int point) =>
            Read<Point>(ShotsAt+2976*i+48+24*Index(point,GetShot(i).trailCount));
        public Contact GetContact(int i) => Read<Contact>(ContactsAt+48*Index(i,ContactCount));
        public Status GetStatus(int i) => Read<Status>(StatusesAt+32*Index(i,StatusCount));
        public void Dispose() => buffer.Dispose();
    }
}
