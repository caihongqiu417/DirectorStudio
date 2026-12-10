using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace CinematicDirector
{
    // 意图检索决定照明处理；参考图提供相对色彩和亮侧，镜头与主体决定灯的实际位置。
    internal sealed partial class DirectorLightingGuide : IDisposable
    {
        readonly LightingWorkbench work;
        readonly MapIntent model=new MapIntent("/lighting");
        string words="", message="", actorId;
        bool open, useReference=true,compareReference;
        int sideChoice;
        static readonly string[] SideLabels={"按参考","从左照","从右照"};

        public DirectorLightingGuide(LightingWorkbench work) { this.work=work; }

        public void Reset()
        {
            model.Cancel();work.ClearPreview();message="";actorId=null;sampleTarget=0;compareReference=false;
        }

        public void Draw(MapWorkbench map,CastWorkbench cast,Camera camera,Vector3 cameraTarget,Transform stage)
        {
            open=GUILayout.Toggle(open,"参考图与 AI 布光",GUI.skin.button);
            if(!open)return;
            var reference=map.SelectedReferenceView;
            if(reference!=null)
            {
                bool chosen=GUILayout.Toggle(useReference,"取参考图的颜色");
                if(chosen!=useReference){useReference=chosen;Invalidate();}
                GUILayout.Label(reference.name);
                if(useReference) DrawSamplingTools(map,reference);
                compareReference=GUILayout.Toggle(compareReference,"与原画左右对照",GUI.skin.button);
                if(compareReference) map.DrawReferenceSplitControl();
            }
            if(map.Data.referenceViews.Count>1 && GUILayout.Button("更换参考图"))
            {
                int index=map.Data.referenceViews.IndexOf(reference);
                map.SelectReferenceView(map.Data.referenceViews[(index+1)%map.Data.referenceViews.Count].id);
                Invalidate();
                reference=map.SelectedReferenceView;
            }

            var actor=cast.Performers.Count>0 ? FindActor(cast,actorId) : null;
            if(cast.Performers.Count>0 && GUILayout.Button("布光主体　"+(actor!=null ? actor.Label : "镜头中心")))
            {
                int index=actor!=null ? cast.Data.actors.IndexOf(actor.Actor)+1 : 0;
                actorId=index<cast.Performers.Count ? cast.Performers[index].Id : null;
                actor=FindActor(cast,actorId);
                Invalidate();
            }
            GUILayout.Label("想要怎样的光？例如“晴天，屋檐下有清楚的影子”。");
            string next=GUILayout.TextField(words,320);
            if(next!=words){words=next;Invalidate();}
            int side=GUILayout.Toolbar(sideChoice,SideLabels);
            if(side!=sideChoice){sideChoice=side;Invalidate();}

            var selectedImage=useReference && reference!=null ? reference : null;
            Vector3 right=stage.InverseTransformDirection(camera.transform.right);
            float span=actor!=null ? 3f : Mathf.Clamp(map.WidthMeters*.25f,3f,15f);
            if(GUILayout.Button(model.Busy?"正在理解照明描述…":"预览布光"))
            {
                Invalidate();
                if(!string.IsNullOrWhiteSpace(words)) model.Start(words);
                else if(selectedImage!=null) Show("reference",map,selectedImage,Target(),right,span);
                else message="请写一句照明要求，或先在地图的参考板中添加一张画。";
            }
            if(Event.current.type==EventType.Layout && model.Take(out var reply,out string error))
            {
                if(reply==null) message="本地照明模型未完成请求。"+error;
                else if(string.IsNullOrEmpty(reply.treatment))message=reply.message;
                else Show(reply.treatment,map,selectedImage,Target(),right,span);
            }
            if(work.HasPreview)
            {
                GUILayout.BeginHorizontal();
                if(GUILayout.Button("采用这组灯")){work.CommitPreview();message="已加入作品，可以逐盏调整。";}
                if(GUILayout.Button("恢复原灯光")){work.ClearPreview();message="已恢复原灯光。";}
                GUILayout.EndHorizontal();
            }
            if(!string.IsNullOrEmpty(message))GUILayout.Label(message);

            Vector3 Target()
            {
                if(actor!=null)return stage.InverseTransformPoint(actor.Root.position)+Vector3.up*1.2f;
                var ray=camera.ViewportPointToRay(new Vector3(.5f,.5f,0f));
                var physics=stage.gameObject.scene.GetPhysicsScene();
                if(physics.Raycast(ray.origin,ray.direction,out var hit,camera.farClipPlane))
                    return stage.InverseTransformPoint(hit.point);
                return stage.InverseTransformPoint(cameraTarget);
            }
        }

        static CastPerformer FindActor(CastWorkbench cast,string id)
        {
            foreach(var actor in cast.Performers)if(actor.Id==id)return actor;
            return null;
        }

        void Invalidate(){model.Cancel();work.ClearPreview();message="";}

        void Show(string treatment,MapWorkbench map,MapReferenceView view,Vector3 target,Vector3 right,float span)
        {
            var image=view!=null ? map.GetReferenceTexture(view.id) : null;
            var rig=ReferenceLighting.Create(treatment,image,sideChoice,target,right,span,
                view?.keyColorRegion??Rect.zero,view?.fillColorRegion??Rect.zero);
            // 旧工程三点灯与布光建议承担同一职责。预览时换掉对应灯位，避免两组相加导致高光过曝。
            var starter=LightingData.ThreePoint().lights;
            for(int i=0;i<rig.Count;i++)
                if(!work.Data.lights.Exists(lamp=>lamp.id==rig[i].id) && work.Data.lights.Exists(lamp=>lamp.id==starter[i].id))
                    rig[i].id=starter[i].id;
            work.Preview(rig);
            message=rig[0].name+" · 预览主光、补光、轮廓光。"+(image?"颜色取自参考图。":"");
        }

        public void Dispose(){model.Dispose();}
    }
}
