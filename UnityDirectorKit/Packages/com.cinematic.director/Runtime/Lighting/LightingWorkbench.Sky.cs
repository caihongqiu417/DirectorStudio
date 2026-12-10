using System;
using System.IO;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class LightingWorkbench
    {
        Camera skyCamera;
        Skybox skybox;
        Material skyMaterial;
        Texture2D panorama;
        TextAsset[] presetSkies;
        bool showSky, linearPanorama;
        string skyMessage;

        internal void AttachSkyCamera(Camera camera)
        {
            skyCamera=camera;
            skybox=camera.gameObject.AddComponent<Skybox>();
            skybox.enabled=false;
        }

        /// <summary>导入完整球形全景。工程内保存原图字节，离开原文件所在电脑仍可调天。</summary>
        public void SetPanorama(string name,byte[] image)
        {
            var texture=DecodePanorama(image,out bool linear);
            var data=new PanoramaData { name=name, imageBase64=Convert.ToBase64String(image), visible=true,
                rotationDegrees=Data.sky?.rotationDegrees??0, exposureEV=Data.sky?.exposureEV??0 };
            Data.sky=data;
            ReplacePanorama(texture,linear);
        }

        static Texture2D DecodePanorama(byte[] image,out bool linear)
        {
            if(image==null || image.Length<8)throw new InvalidDataException("无法读取这张全景图。");
            // OpenEXR 魔数。EXR 中的数值是线性辐亮度，照片和普通 PNG 以 sRGB 读入。
            linear=image[0]==0x76 && image[1]==0x2f && image[2]==0x31 && image[3]==0x01;
            var texture=new Texture2D(2,2,linear?TextureFormat.RGBAFloat:TextureFormat.RGBA32,false,linear);
            if(!ImageConversion.LoadImage(texture,image,false) || texture.width!=2*texture.height)
            {
                UnityEngine.Object.Destroy(texture);
                throw new InvalidDataException("请选择宽为高两倍的 360° 等距柱状全景（EXR、PNG 或 JPG）。");
            }
            texture.wrapModeU=TextureWrapMode.Repeat;
            texture.wrapModeV=TextureWrapMode.Clamp;
            texture.filterMode=FilterMode.Bilinear;
            return texture;
        }

        static Texture2D ReadSavedPanorama(PanoramaData data,out bool linear)
        {
            linear=false;
            return string.IsNullOrEmpty(data?.imageBase64)?null:
                DecodePanorama(Convert.FromBase64String(data.imageBase64),out linear);
        }

        void ReplacePanorama(Texture2D next,bool linear)
        {
            if(panorama)UnityEngine.Object.Destroy(panorama);
            panorama=next;
            linearPanorama=linear;
            if(skyCamera && next && !skyMaterial)
                skyMaterial=new Material(Resources.Load<Shader>("DirectorEffects/DirectorPanorama"));
            if(skyMaterial)
            {
                skyMaterial.SetTexture("_MainTex",next);
                skyMaterial.SetFloat("_LinearImage",linear?1:0);
            }
            ApplySkyView();
        }

        /// <summary>旋转用度，曝光每增加 1 EV 将背景的线性亮度加倍。灯光保持作者设定。</summary>
        public void SetSkyView(float rotationDegrees,float exposureEV,bool visible)
        {
            if(!panorama)return;
            Data.sky.rotationDegrees=rotationDegrees;
            Data.sky.exposureEV=exposureEV;
            Data.sky.visible=visible;
            ApplySkyView();
        }

        void ApplySkyView()
        {
            if(!skyCamera)return;
            bool on=panorama && Data.sky.visible;
            skyCamera.clearFlags=on?CameraClearFlags.Skybox:CameraClearFlags.SolidColor;
            skybox.material=on?skyMaterial:null;
            skybox.enabled=on;
            if(!on)return;
            skyMaterial.SetFloat("_Yaw",Data.sky.rotationDegrees/360f);
            skyMaterial.SetFloat("_Gain",Mathf.Pow(2,Data.sky.exposureEV));
        }

        public void RemovePanorama()
        {
            Data.sky=null;
            ReplacePanorama(null,false);
        }

        void ReleasePanorama()
        {
            if(skybox){skybox.enabled=false;skybox.material=null;}
            if(panorama)UnityEngine.Object.Destroy(panorama);
            if(skyMaterial)UnityEngine.Object.Destroy(skyMaterial);
        }

        /// <summary>按上半球最亮方向建立一盏可单独编辑的方向光。操作一次写入作品。</summary>
        public SceneLightData SetKeyFromPanorama()
        {
            if(!panorama)return null;
            // 上半球分为等立体角的格子，均匀取 sin(仰角)，避免天顶占过多权重。
            const int columns=128,rows=32;
            float minLuminance=float.PositiveInfinity,maxLuminance=0;
            double total=0;
            var colors=new Color[columns*rows];
            for(int y=0;y<rows;y++)
            {
                float v=.5f+Mathf.Asin((y+.5f)/rows)/Mathf.PI;
                for(int x=0;x<columns;x++)
                {
                    var color=panorama.GetPixelBilinear((x+.5f)/columns,v);
                    if(!linearPanorama)color=color.linear;
                    colors[y*columns+x]=color;
                    float value=Luminance(color);
                    total+=value;
                    minLuminance=Mathf.Min(minLuminance,value);
                    maxLuminance=Mathf.Max(maxLuminance,value);
                }
            }
            if(maxLuminance==minLuminance)return null;
            float threshold=.5f*((float)(total/colors.Length)+maxLuminance);
            Vector3 direction=Vector3.zero;
            Color tint=Color.black;
            for(int y=0;y<rows;y++)
            {
                float h=(y+.5f)/rows;
                float r=Mathf.Sqrt(1-h*h);
                for(int x=0;x<columns;x++)
                {
                    var color=colors[y*columns+x];
                    float weight=Mathf.Max(0,Luminance(color)-threshold);
                    float azimuth=(((x+.5f)/columns-.5f)*360+Data.sky.rotationDegrees)*Mathf.Deg2Rad;
                    direction+=new Vector3(r*Mathf.Sin(azimuth),h,r*Mathf.Cos(azimuth))*weight;
                    tint+=color*weight;
                }
            }
            if(direction.sqrMagnitude<1e-10f)return null;
            const string id="panorama-key";
            var key=Data.lights.Find(lamp=>lamp.id==id)?.Copy() ?? new SceneLightData {
                id=id,name="天空主光",intensity=1,shadows=true
            };
            key.kind=DirectorLightKind.Directional;
            key.rotation=Quaternion.LookRotation(root.InverseTransformDirection(-direction.normalized)).eulerAngles;
            tint/=Mathf.Max(tint.r,tint.g,tint.b);
            key.color=tint.gamma;key.color.a=1;
            Apply(key);selected=id;
            return key;
        }

        static float Luminance(Color c)=>.2126f*c.r+.7152f*c.g+.0722f*c.b;

        internal void DrawSkyEditor()
        {
            showSky=GUILayout.Toggle(showSky,"天空与远景",GUI.skin.button);
            if(!showSky)return;
            if(presetSkies==null)presetSkies=Resources.LoadAll<TextAsset>("DirectorSkies");
            GUILayout.BeginHorizontal();
            foreach(var preset in presetSkies)
                if(GUILayout.Button(preset.name))TrySky(preset.name,()=>preset.bytes);
            GUILayout.EndHorizontal();
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if(GUILayout.Button("导入自己的全景图…"))
            {
                var paths=MapImagePicker.Select(false,"选择 360° 全景图",
                    "全景图 (*.exr, *.png, *.jpg, *.jpeg)\0*.exr;*.png;*.jpg;*.jpeg\0\0");
                if(paths.Length>0)TrySky(Path.GetFileNameWithoutExtension(paths[0]),()=>File.ReadAllBytes(paths[0]));
            }
#endif
            if(panorama)
            {
                var sky=Data.sky;
                GUILayout.Label(sky.name+"　"+panorama.width+" × "+panorama.height);
                bool visible=GUILayout.Toggle(sky.visible,"在镜头中显示全景");
                float yaw=Slider("水平转向",sky.rotationDegrees,-180,180,"°");
                float ev=Slider("背景曝光",sky.exposureEV,-6,6," EV");
                if(visible!=sky.visible || yaw!=sky.rotationDegrees || ev!=sky.exposureEV)SetSkyView(yaw,ev,visible);
                GUILayout.BeginHorizontal();
                if(GUILayout.Button("按天空亮部设主光"))
                    skyMessage=SetKeyFromPanorama()!=null?"已设置「天空主光」，可在灯列表中调整。":"这张图的上半球缺少可辨的来光方向。";
                if(GUILayout.Button("移除全景")){RemovePanorama();skyMessage=null;}
                GUILayout.EndHorizontal();
            }
            if(!string.IsNullOrEmpty(skyMessage))GUILayout.Label(skyMessage);
        }

        void TrySky(string name,Func<byte[]> load)
        {
            try {SetPanorama(name,load());skyMessage=null;}
            catch(Exception e) when(e is InvalidDataException || e is IOException || e is UnauthorizedAccessException){skyMessage=e.Message;}
        }
    }
}
