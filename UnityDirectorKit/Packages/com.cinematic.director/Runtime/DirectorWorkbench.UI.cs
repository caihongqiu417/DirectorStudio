using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class DirectorWorkbench
    {
        GUISkin skin;
        Font font;
        GUIStyle titleStyle, quiet, tabStyle;
        readonly System.Collections.Generic.List<Texture2D> surfaces=new System.Collections.Generic.List<Texture2D>();
        bool orbiting, largeView;
        readonly Color frame = new Color(.075f,.095f,.119f);
        readonly Color panel = new Color(.12f,.148f,.17f);
        readonly Color active = new Color(.26f,.67f,.62f);
        const float Top = 53, Bottom = 102;

        Texture2D Surface(Color color)
        {
            var texture=new Texture2D(1,1,TextureFormat.RGBA32,false) {hideFlags=HideFlags.HideAndDontSave};
            texture.SetPixel(0,0,color); texture.Apply();
            surfaces.Add(texture);
            return texture;
        }

        void Paint(GUIStyleState state, Texture2D background, Color text)
        {
            state.background=background; state.textColor=text;
        }

        void EnsureSkin()
        {
            if (skin) return;
            skin = Instantiate(GUI.skin);
            font = Font.CreateDynamicFontFromOSFont(new[] {"Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI"}, 18);
            if(font) skin.font = font;
            foreach(var style in new[] {skin.button,skin.label,skin.textField,skin.textArea,skin.toggle,skin.box}) {
                style.font = font;
                style.fontSize = 18;
                if(style == skin.button) { style.padding = new RectOffset(6,6,4,4); style.margin=new RectOffset(2,2,2,2); }
            }
            skin.label.wordWrap = true;
            var idle=Surface(new Color(.18f,.218f,.246f));
            var hover=Surface(new Color(.23f,.29f,.32f));
            var selected=Surface(new Color(.125f,.36f,.355f));
            var input=Surface(new Color(.085f,.115f,.135f));
            var text=new Color(.91f,.94f,.95f);
            var light=new Color(.8f,1,.94f);
            foreach(var style in new[]{skin.button,skin.textField,skin.textArea}) {
                var resting=style==skin.button?idle:input;
                style.border=new RectOffset(0,0,0,0);
                Paint(style.normal,resting,text); Paint(style.hover,hover,Color.white);
                Paint(style.active,selected,light); Paint(style.focused,resting,text);
                Paint(style.onNormal,selected,light); Paint(style.onHover,selected,Color.white);
                Paint(style.onActive,selected,Color.white); Paint(style.onFocused,selected,light);
            }
            skin.textField.padding=new RectOffset(7,5,4,4);
            skin.button.alignment=TextAnchor.MiddleCenter;
            skin.label.normal.textColor=text;
            titleStyle = new GUIStyle(skin.label){fontSize=20,fontStyle=FontStyle.Bold,alignment=TextAnchor.MiddleLeft};
            quiet = new GUIStyle(skin.label) {fontSize=13,alignment=TextAnchor.MiddleLeft,wordWrap=false,clipping=TextClipping.Clip};
            quiet.normal.textColor = new Color(.68f,.76f,.79f);
            tabStyle = new GUIStyle(skin.button) {fontSize=17};
        }

        static void Fill(Rect rect,Color color)
        {
            var previous=GUI.color; GUI.color=color;
            GUI.DrawTexture(rect, Texture2D.whiteTexture); GUI.color=previous;
        }

        void OnGUI()
        {
            if (ExternalFrameControl) return;
            EnsureSkin();
            var previousSkin = GUI.skin;
            GUI.skin = skin;
            float width=Screen.width, height=Screen.height;
            float side = largeView ? 0 : Mathf.Clamp(width*.31f,340,475);
            Rect work = new Rect(side+8,Top+6,width-side-16,height-Top-Bottom-12);
            float pictureWidth=Mathf.Min(work.width,work.height*16/9);
            Rect image = new Rect(work.center.x-pictureWidth/2,work.center.y-pictureWidth*9/32,pictureWidth,pictureWidth*9/16);
            Fill(new Rect(0,0,width,height),frame);
            Fill(new Rect(0,0,width,Top),panel);
            GUI.Label(new Rect(15,5,140,40),"导演工作台",titleStyle);

            GUI.enabled = !recording;
            for(int i=0;i<pages.Length;i++) {
                Rect tab = new Rect(149+i*76,7,72,35);
                if(GUI.Button(tab,pages[i],tabStyle)) {
                    if(page==4 && i!=page) lightGuide.Reset();
                    page=i; largeView=false; showProjects=false;
                }
                if(page==i) Fill(new Rect(tab.x+6,44,tab.width-12,3), active);
            }
            float right = width-12;
            if(GUI.Button(new Rect(right-87,8,87,33),"保存工程")) SaveProject();
            if(GUI.Button(new Rect(right-161,8,70,33),"打开")) showProjects=!showProjects;
            if(GUI.Button(new Rect(right-235,8,70,33),"新建")) {
                if(cast.Performers.Count>0 || map.Data.resolution>0 || map.Data.referenceViews.Count>0 ||
                   map.Data.placements.Count>0 || map.Data.HasTopology || map.Data.regions.Count>0 ||
                   lighting.Data.lights.Count>0 || !string.IsNullOrEmpty(lighting.Data.sky?.imageBase64) ||
                   skills.Data.uses.Count>0 || project.cameraKeys.Count>0) SaveProject();
                StartBlank(); showProjects=false;
            }
            if(width>1000) project.title=GUI.TextField(new Rect(right-448,10,200,29),project.title);
            if(!largeView)
            {
                Fill(new Rect(0,Top,side,height-Top-Bottom),panel);
                GUILayout.BeginArea(new Rect(10,Top+8,side-20,height-Top-Bottom-13));
                pageScroll[page]=GUILayout.BeginScrollView(pageScroll[page]);
                switch(page)
                {
                    case 0: map.DrawEditor(); break;
                    case 1: cast.DrawEditor(project.duration); break;
                    case 2: skills.DrawEditor(cast.Performers,cursor); break;
                    case 3: DrawCamera(); break;
                    case 4:
                        lighting.DrawSkyEditor();
                        lightGuide.Draw(map,cast,output,lens.pose.target,stage.transform);
                        lighting.DrawEditor();
                        break;
                }
                GUILayout.EndScrollView(); GUILayout.EndArea();
            }
            Fill(work,Color.black);
            if(view) GUI.DrawTexture(image,view,ScaleMode.StretchToFill,false);
            bool samplingColor=false;
            if(!showProjects && !largeView) {
                if(page==0) map.DrawViewport(image,output);
                if(page==1) cast.DrawViewport(image,output);
                if(page==2) skills.DrawViewport(image,output);
                if(page==4) {
                    samplingColor=lightGuide.DrawSamplingViewport(image,map);
                    if(!samplingColor) lighting.DrawViewport(image,output);
                }
            }
            if(!showProjects && !samplingColor) Orbit(image);
            DrawTransport(width,height);
            if(showProjects) ProjectPicker(width,height);
            GUI.enabled=true;
            GUI.skin = previousSkin;
        }

        void DrawTransport(float width, float height)
        {
            var top=height-Bottom;
            Fill(new Rect(0,top,width,Bottom),panel);
            if(GUI.Button(new Rect(12,top+9,76,32),playing?"暂停":"播放")) {
                if(cursor >= project.duration) cursor=0;
                playing=!playing;
            }
            if(GUI.Button(new Rect(93,top+9,64,32),"归零")) Seek(0);
            GUI.Label(new Rect(170,top+9,147,33),cursor.ToString("0.00")+" / "+project.duration.ToString("0.0")+" s");
            var ruler=new Rect(320,top+15,Mathf.Max(120,width-630),20);
            float next=GUI.HorizontalSlider(ruler,cursor,0,project.duration);
            if(Mathf.Abs(next-cursor)>.002f) Seek(next);
            foreach(var use in skills.Data.uses) {
                float x=ruler.x+Mathf.Clamp01(use.time/project.duration)*ruler.width;
                Fill(new Rect(x,top+36,3,6),new Color(1f,.67f,.22f));
            }
            foreach(var key in project.cameraKeys) {
                float x=ruler.x+Mathf.Clamp01(key.time/project.duration)*ruler.width;
                Fill(new Rect(x,top+43,3,5),active);
            }
            if(page==1) cast.DrawContactTimeline(new Rect(ruler.x,top+49,ruler.width,8),project.duration,Seek);
            if(GUI.Button(new Rect(width-294,top+9,78,32),largeView?"工作台":"大画面")) largeView=!largeView;
            if(GUI.Button(new Rect(width-211,top+9,90,32),"工作台图")) StartCoroutine(CaptureWorkspace());
            var recordButton=new Rect(width-116,top+9,104,32);
            if(filmProcess!=null) {
                if(GUI.Button(recordButton,"取消出片"))CancelFilmExport();
            }
            else if (movieExport!=null) {
                if (GUI.Button(recordButton,"取消合成")) movieExport.Cancel();
            }
            else if (GUI.Button(recordButton,"录制排演")) StartRecording();
            string message=movieExport!=null ? $"合成 MP4  {movieProgress:P0}" : recording?"录制中  "+recordedFrames+" / "+Mathf.CeilToInt(project.duration*Fps):status;
            if(filmProcess!=null)message=cancellingFilm?"正在取消电影出片":filmProgress==null?"正在加载电影渲染器":$"电影出片　{filmProgress.done} / {filmJob.frameCount} 帧　{filmProgress.message}";
            GUI.Label(new Rect(16,top+54,width-30,33),message,quiet);
        }

        void ProjectPicker(float width,float height)
        {
            float w=Mathf.Min(550,width*.65f), h=Mathf.Min(460,height*.7f);
            var box=new Rect((width-w)/2,(height-h)/2,w,h);
            Fill(box,new Color(.11f,.15f,.18f));
            GUILayout.BeginArea(new Rect(box.x+15,box.y+12,w-30,h-22));
            GUILayout.BeginHorizontal();
            GUILayout.Label("本机作品",titleStyle);
            if(GUILayout.Button("关闭",GUILayout.Width(65))) showProjects=false;
            GUILayout.EndHorizontal();
            scroll=GUILayout.BeginScrollView(scroll);
            var files=Directory.GetFiles(folder,"*.director.json").OrderByDescending(File.GetLastWriteTimeUtc);
            foreach(var file in files) if(GUILayout.Button(Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(file)),GUILayout.Height(32))) OpenProject(file);
            GUILayout.EndScrollView();
            GUILayout.Label(folder,quiet);
            GUILayout.EndArea();
        }

        void Orbit(Rect image)
        {
            var e=Event.current;
            if(e.type==EventType.MouseDown && e.button==1 && image.Contains(e.mousePosition)) {orbiting=true; e.Use();}
            if(e.type==EventType.MouseUp && e.button==1) orbiting=false;
            if(orbiting && e.type==EventType.MouseDrag) {
                EditCurrentShot();
                lens.pose.yaw+= e.delta.x*.42f;
                lens.pose.pitch=Mathf.Clamp(lens.pose.pitch+e.delta.y*.35f,-5,89);
                e.Use();
            }
            if(!image.Contains(e.mousePosition) || e.type!=EventType.ScrollWheel) return;
            EditCurrentShot();
            if(lens.pose.subjectFill>0) {
                lens.pose.distance=lens.Resolve(lens.pose).distance;
                lens.pose.subjectFill=0;
            }
            lens.pose.distance=Mathf.Clamp(lens.pose.distance*Mathf.Exp(e.delta.y*.075f),1.2f,80);
            e.Use();
        }

        float Knob(string label,float value,float min,float max,string unit)
        {
            GUILayout.Label(label+"   "+value.ToString("0.0")+unit);
            return GUILayout.HorizontalSlider(value,min,max);
        }

        void DrawCamera()
        {
            GUILayout.Label("导演相机",titleStyle);
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("俯视全图")) {lens.useKeys=false; lens.pose=new ShotPose {pitch=86,yaw=0,distance=map.WidthMeters*1.48f,focalLength=30};}
            if(GUILayout.Button("群像")) {
                lens.useKeys=false; lens.pose=new ShotPose {pitch=21,yaw=26,distance=14,focalLength=34,target=Vector3.up};
                if(cast.Performers.Count>0)SetShotSubjects(cast.Performers.Select(actor=>actor.Id).ToArray());
            }
            if(GUILayout.Button("近景")) {
                var shot=lens.Sample(cursor,project.cameraKeys,false);
                var actor=cast.Performers.FirstOrDefault(a=>shot.subjects!=null && Array.IndexOf(shot.subjects,a.Id)>=0)
                    ??cast.Performers.FirstOrDefault();
                lens.useKeys=false;
                lens.pose = new ShotPose {pitch=9,yaw=26,distance=4,focalLength=45,target=Vector3.up};
                if(actor!=null) {
                    SetShotSubjects(new[]{actor.Id},0);
                    lens.pose.subjectOffset=Vector3.up*actor.FramingBounds.size.y*.2f;
                }
            }
            GUILayout.EndHorizontal();
            DrawShotSubjects();
            if(GUILayout.Button("在当前帧记录机位"))RecordShotKey();
            FollowShotTrack=GUILayout.Toggle(FollowShotTrack,"按镜头轨回放  ·  "+project.cameraKeys.Count+" 个机位");
            var pose=ReadShot();
            bool prior=GUI.changed;GUI.changed=false;
            pose.focalLength=Knob("焦距",pose.focalLength,Mathf.Min(16,pose.focalLength),Mathf.Max(100,pose.focalLength)," mm");
            pose.yaw=Knob("水平角",pose.yaw,Mathf.Min(-180,pose.yaw),Mathf.Max(180,pose.yaw),"°");
            pose.pitch=Knob("俯仰",pose.pitch,Mathf.Min(-5,pose.pitch),Mathf.Max(89,pose.pitch),"°");
            pose.roll=Knob("横滚",pose.roll,-180,180,"°");
            bool followed=pose.subjects!=null && pose.subjects.Length>0;
            if(followed) {
                bool fit=GUILayout.Toggle(pose.subjectFill>0,"随演员间距自动取景");
                if(fit && pose.subjectFill<=0)pose.subjectFill=.78f;
                if(!fit && pose.subjectFill>0){pose.distance=lens.Resolve(pose).distance;pose.subjectFill=0;}
                if(fit)pose.subjectFill=Knob("画幅占比",pose.subjectFill*100,25,98,"%")/100;
            }
            if(!followed || pose.subjectFill<=0)
                pose.distance=Knob("拍摄距离",pose.distance,Mathf.Min(1,pose.distance),Mathf.Max(pose.distance,55,map.WidthMeters*1.65f)," m");
            Vector3 aim=followed?pose.subjectOffset:pose.target;
            float range=followed?4:Mathf.Max(12,map.WidthMeters*.5f);
            string label=followed?"构图偏移 ":"看向 ";
            aim.x=Knob(label+"X",aim.x,Mathf.Min(-range,aim.x),Mathf.Max(range,aim.x)," m");
            aim.y=Knob(label+"Y",aim.y,Mathf.Min(-range,aim.y),Mathf.Max(range,aim.y)," m");
            aim.z=Knob(label+"Z",aim.z,Mathf.Min(-range,aim.z),Mathf.Max(range,aim.z)," m");
            if(followed)pose.subjectOffset=aim;else pose.target=aim;
            if(GUI.changed) SetShot(pose);
            GUI.changed|=prior;
            project.duration=Knob("作品时长",project.duration,2,30," s");
            GUILayout.Label("录制画幅  ·  24 fps");
            project.outputSize=(DirectorFrameSize)GUILayout.Toolbar((int)project.outputSize,new[]{"540p","1080p","2160p"});
            project.losslessFrames=GUILayout.Toggle(project.losslessFrames,"使用无损 PNG 帧序列");
            DrawMovieOutput();
            GUILayout.Label("右键转动视角，滚轮拉近或拉远。",quiet);
        }

        IEnumerator CaptureWorkspace()
        {
            yield return new WaitForEndOfFrame();
            var shot=new Texture2D(Screen.width,Screen.height,TextureFormat.RGB24,false);
            shot.ReadPixels(new Rect(0,0,Screen.width,Screen.height),0,0);
            shot.Apply(false);
            var path=Path.Combine(folder,"工作台-"+DateTime.Now.ToString("HHmmssfff")+".png");
            File.WriteAllBytes(path,shot.EncodeToPNG()); Destroy(shot);
            status="已存工作台图  "+Path.GetFileName(path);
        }
    }
}
