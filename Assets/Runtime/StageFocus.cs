using UnityEngine;

/* Built-in 管线片场预览景深。依据焦距、光圈、焦平面和相机深度近似弥散圆。 */
[RequireComponent(typeof(Camera))]
public sealed class StageFocus : MonoBehaviour
{
    Camera film;
    Material blur;
    void Awake()
    {
        film=GetComponent<Camera>(); film.depthTextureMode|=DepthTextureMode.Depth;
        var shader=Resources.Load<Shader>("Cast/StageDepthOfField");
        if(shader!=null && shader.isSupported) blur=new Material(shader);
    }
    void OnRenderImage(RenderTexture source,RenderTexture destination)
    {
        if(blur==null){Graphics.Blit(source,destination);return;}
        blur.SetVector("_Lens",new Vector4(film.focalLength*.001f,film.aperture,film.focusDistance,
            film.sensorSize.x*.001f));
        Graphics.Blit(source,destination,blur);
    }
    void OnDestroy(){if(blur!=null) Destroy(blur);}
}
