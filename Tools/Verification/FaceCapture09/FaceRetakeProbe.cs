using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 临时 Player 在导入真实演员后读绑定。测试用的稀疏曲线还会覆盖单帧改演的两个邻帧。
public sealed class FaceRetakeProbe : MonoBehaviour
{
    [Serializable] sealed class Reading {public string left,right;public int valuesChecked;}

    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();string actor=app.Project.actors[0].id;
            var reading=new Reading{
                left=app.Stage.DeclaredCaptureShape(actor,"EyeBlinkLeft"),
                right=app.Stage.DeclaredCaptureShape(actor,"EyeBlinkRight")};
            var source=new FaceCaptureSpan{start=0,end=35,gain=.8f,keys=new List<FaceCaptureKey>()};
            foreach(int f in new[]{0,5,11,16,23,31,35})
                source.keys.Add(new FaceCaptureKey{frame=f,value=f==16?.85f:(f%7)*.07f});
            void Test(int first,int last,int from,int to,float shift){
                var take=JsonUtility.FromJson<FaceCaptureSpan>(JsonUtility.ToJson(source));
                take.keys=FaceRetake.Adjust(source,first,last,from,to,shift);
                for(int f=0;f<=35;f++){
                    if(f>=first&&f<=last&&f!=to)continue;
                    float expected=f==to?source.gain*Mathf.Clamp01(source.RawSample(from)+shift):source.Sample(f);
                    if(Mathf.Abs(take.Sample(f)-expected)>1e-5f)throw new Exception("改演局部性错误 @"+f);
                    reading.valuesChecked++;
                }
                for(int k=1;k<take.keys.Count;k++)if(take.keys[k-1].frame>=take.keys[k].frame)throw new Exception("键帧未严格递增");
            }
            Test(8,25,16,19,-.22f);Test(17,17,17,17,.35f);Test(17,18,17,17,-.3f);
            File.WriteAllText(Environment.GetEnvironmentVariable("DIRECTOR_RETAKE_PROOF"),JsonUtility.ToJson(reading,true));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
