using UnityEngine;

/* 海面在当前取景相机绘制前，向镜像相机索取一张降采样反射。
   倒拖或导出用的仍是当前帧的场景与镜头。退出场地时释放自己的相机和纹理。 */
[ExecuteAlways]
public sealed class CoastalReflection : MonoBehaviour
{
    Material water;
    Camera reflected;
    RenderTexture image;
    bool rendering;

    public void Bind(Material material) {water=material;gameObject.layer=4;}

    void OnWillRenderObject()
    {
        Camera source=Camera.current;
        if(rendering || !water || !source || source.cameraType==CameraType.Reflection || source.cameraType==CameraType.Preview) return;
        if(!reflected)
        {
            var holder=new GameObject("水面反射相机"){hideFlags=HideFlags.HideAndDontSave};
            reflected=holder.AddComponent<Camera>();reflected.enabled=false;
        }
        float ratio=Mathf.Min(.5f,840f/Mathf.Max(1,source.pixelWidth));
        int w=Mathf.Max(64,Mathf.RoundToInt(source.pixelWidth*ratio)),h=Mathf.Max(48,Mathf.RoundToInt(source.pixelHeight*ratio));
        if(!image || image.width!=w || image.height!=h)
        {
            ReleaseImage();
            image=new RenderTexture(w,h,16,RenderTextureFormat.ARGB32){name="港湾水面反射",filterMode=FilterMode.Trilinear,wrapMode=TextureWrapMode.Clamp,useMipMap=true,autoGenerateMips=true};
            image.Create();
        }
        float height=transform.TransformPoint(new Vector3(0,-.64f,0)).y;
        Matrix4x4 flip=Matrix4x4.identity;flip.m11=-1;flip.m13=2*height;
        reflected.CopyFrom(source);
        reflected.enabled=false;reflected.useOcclusionCulling=false;reflected.cameraType=CameraType.Reflection;
        reflected.cullingMask=source.cullingMask & ~(1<<4);
        reflected.targetTexture=image;reflected.rect=new Rect(0,0,1,1);reflected.allowMSAA=false;
        reflected.transform.position=flip.MultiplyPoint(source.transform.position);
        reflected.transform.rotation=Quaternion.LookRotation(flip.MultiplyVector(source.transform.forward),flip.MultiplyVector(source.transform.up));
        reflected.worldToCameraMatrix=source.worldToCameraMatrix*flip;

        Matrix4x4 worldToView=reflected.worldToCameraMatrix;
        Vector3 planePoint=worldToView.MultiplyPoint(new Vector3(0,height+.025f,0));
        Vector3 normal=worldToView.MultiplyVector(Vector3.up).normalized;
        Vector4 plane=new Vector4(normal.x,normal.y,normal.z,-Vector3.Dot(planePoint,normal));
        reflected.projectionMatrix=source.CalculateObliqueMatrix(plane);
        bool culling=GL.invertCulling;
        try {
            rendering=true;GL.invertCulling=!culling;reflected.Render();
        }
        finally {GL.invertCulling=culling;rendering=false;}
        water.SetTexture("_ReflectTex",image);
    }

    static void Dispose(Object resource)
    {
        if(Application.isPlaying)Destroy(resource);else DestroyImmediate(resource);
    }
    void ReleaseImage()
    {
        if(!image)return;
        if(reflected)reflected.targetTexture=null;
        image.Release();Dispose(image);image=null;
    }
    void OnDestroy()
    {
        ReleaseImage();if(reflected)Dispose(reflected.gameObject);
    }
}
