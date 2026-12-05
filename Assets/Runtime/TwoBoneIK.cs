using UnityEngine;

/* 接触约束和摆四肢共用两段骨长。末端局部点可取腕、踝原点或绑定后的掌垫。 */
internal static class TwoBoneIK
{
    internal static void Solve(Transform upper,Transform middle,Transform end,Vector3 localPoint,Vector3 target,
        Vector3 hint,float weight,float swivel=0,bool keepBendPlane=false)
    {
        if(weight<=0)return;
        Vector3 a=upper.position,b=middle.position,c=end.TransformPoint(localPoint),delta=target-a;
        float first=Vector3.Distance(a,b),second=Vector3.Distance(b,c),distance=delta.magnitude;
        if(first<.0001f || second<.0001f)return;
        var oldAxis=(c-a).normalized;
        Vector3 forward=distance>.0001f?delta/distance:oldAxis;
        float reach=Mathf.Clamp(distance,Mathf.Abs(first-second)+.00001f,first+second-.00001f);

        // 导演拖动时，把原来的肘弯或膝弯随骨链转向目标。接触约束仍按原有的肘部位置选平面。
        var pole=keepBendPlane && oldAxis.sqrMagnitude>.5f
            ?Quaternion.FromToRotation(oldAxis,forward)*Vector3.ProjectOnPlane(b-a,oldAxis)
            :Vector3.ProjectOnPlane(b-a,forward);
        if(pole.sqrMagnitude<.000002f)pole=Vector3.ProjectOnPlane(hint,forward);
        if(pole.sqrMagnitude<.000002f)pole=Vector3.ProjectOnPlane(Vector3.up,forward);
        if(pole.sqrMagnitude<.000002f)pole=Vector3.ProjectOnPlane(Vector3.right,forward);
        if(swivel!=0)pole=Quaternion.AngleAxis(swivel,forward)*pole;

        float along=(first*first-second*second+reach*reach)/(2*reach);
        var joint=a+forward*along+pole.normalized*Mathf.Sqrt(Mathf.Max(0,first*first-along*along));
        var goal=a+forward*reach;
        var rawUpper=upper.localRotation;var rawMiddle=middle.localRotation;
        upper.rotation=Quaternion.FromToRotation(b-a,joint-a)*upper.rotation;
        middle.rotation=Quaternion.FromToRotation(end.TransformPoint(localPoint)-middle.position,goal-middle.position)*middle.rotation;
        var solvedUpper=upper.localRotation;var solvedMiddle=middle.localRotation;
        upper.localRotation=Quaternion.Slerp(rawUpper,solvedUpper,weight);
        middle.localRotation=Quaternion.Slerp(rawMiddle,solvedMiddle,weight);
    }
}
