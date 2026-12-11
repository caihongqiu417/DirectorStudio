using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public struct MotionCandidate
{
    public int clipIndex,sourceFrame,next;
    public Vector3 left,right,leftVelocity,rightVelocity;
    public bool leftContact,rightContact,stopping;
    public Vector2 near,far;
    public float turn,speed;
}

public struct MotionMatchState
{
    public string clip;
    public int sourceFrame,candidateCount;
    public float cost;
    public bool leftContact,rightContact,manualOverride;
    internal int fromClip,fromFrame;
    internal float blend;
}

internal sealed class ClassicWalkIndex
{
    readonly double[][] bank;
    readonly double[] mean, multiplier;

    internal ClassicWalkIndex(float[][] database,int[] widths,float[] weights)
    {
        if(database==null)throw new ArgumentNullException(nameof(database));
        if(widths==null)throw new ArgumentNullException(nameof(widths));
        if(weights==null)throw new ArgumentNullException(nameof(weights));
        if(widths.Length==0 || widths.Length!=weights.Length)
            throw new ArgumentException("每个特征组必须有一个权重。",nameof(weights));
        int dimensions=0;
        for(int g=0;g<widths.Length;g++){
            if(widths[g]<=0 || widths[g]>int.MaxValue-dimensions)throw new ArgumentOutOfRangeException(nameof(widths));
            if(!Finite(weights[g]) || weights[g]<0)throw new ArgumentOutOfRangeException(nameof(weights));
            dimensions+=widths[g];
        }

        bank=new double[database.Length][];
        mean=new double[dimensions];multiplier=new double[dimensions];
        if(database.Length==0)return;
        foreach(var row in database){
            if(row==null || row.Length!=dimensions)throw new ArgumentException("特征组宽度必须覆盖动作库每行的全部特征。",nameof(database));
            for(int d=0;d<dimensions;d++){
                if(!Finite(row[d]))throw new ArgumentException("动作库仅允许有限特征值。",nameof(database));
                mean[d]+=row[d];
            }
        }
        for(int d=0;d<dimensions;d++)mean[d]/=database.Length;
        var varianceSum=new double[dimensions];
        for(int i=0;i<database.Length;i++){
            var centered=bank[i]=new double[dimensions];
            for(int d=0;d<dimensions;d++){
                double delta=database[i][d]-mean[d];
                centered[d]=delta;varianceSum[d]+=delta*delta;
            }
        }
        // Motion-Matching/database.h: 逐维减均值，同组取各维标准差的均值，尺度为标准差除以权重。
        int start=0;
        for(int g=0;g<widths.Length;g++){
            int end=start+widths[g];double std=0;
            for(int d=start;d<end;d++)std+=Math.Sqrt(varianceSum[d]/database.Length);
            std/=widths[g];
            // 全组常量不区分候选，可置零；显式零权重同样忽略该组。
            double factor=std>0?weights[g]/std:0;
            for(int d=start;d<end;d++)multiplier[d]=factor;
            start=end;
        }
        foreach(var row in bank)for(int d=0;d<dimensions;d++)row[d]*=multiplier[d];
    }

    internal int Search(float[] query,int continuing,Func<int,bool> eligible,
        Func<int,double> trajectoryCost=null,double featureScale=1,int featureCount=int.MaxValue)
    {
        if(query==null)throw new ArgumentNullException(nameof(query));
        if(query.Length!=mean.Length)throw new ArgumentException("查询特征必须与动作库同维。",nameof(query));
        var normalized=new double[query.Length];
        for(int d=0;d<query.Length;d++){
            if(!Finite(query[d]))throw new ArgumentException("查询仅允许有限特征值。",nameof(query));
            normalized[d]=(query[d]-mean[d])*multiplier[d];
        }

        int best=-1;double cost=double.PositiveInfinity;
        int count=Math.Min(featureCount,normalized.Length);
        void Consider(int i)
        {
            double candidate=featureScale*Distance(normalized,bank[i],cost/featureScale,count);
            if(candidate>=cost)return;
            if(trajectoryCost!=null)candidate+=trajectoryCost(i);
            if(candidate<cost && (eligible==null || eligible(i))){best=i;cost=candidate;}
        }
        if(continuing>=0 && continuing<bank.Length)Consider(continuing);
        // 严格改善才切换：同分时保留自然后继，否则选择最早的库索引。
        for(int i=0;i<bank.Length && cost>0;i++)if(i!=continuing)Consider(i);
        return best;
    }

    static bool Finite(float value)=>!float.IsNaN(value) && !float.IsInfinity(value);

    static double Distance(double[] a,double[] b,double limit,int count)
    {
        double cost=0;
        for(int d=0;d<count && cost<limit;d++){
            double delta=a[d]-b[d];cost+=delta*delta;
        }
        return cost;
    }
}

internal static class WalkSignal
{
    const int Order=3;

    internal static Vector3[] Smooth(Vector3[] values,int oddWindow)
    {
        if(values==null)throw new ArgumentNullException(nameof(values));
        if(oddWindow<=0 || (oddWindow&1)==0)throw new ArgumentOutOfRangeException(nameof(oddWindow));
        int window=Math.Min(values.Length,oddWindow);
        if((window&1)==0)window--;
        // 不能拟合三阶时，降阶插值会原样保留每个采样点。
        if(window<=Order)return (Vector3[])values.Clone();

        int half=window/2;
        var basis=new double[Order+1][];
        var norm=new double[basis.Length];
        for(int k=0;k<basis.Length;k++)basis[k]=new double[window];
        double sum2=0,sum4=0;
        for(int i=0;i<window;i++){
            double x=(i-half)/(double)half,x2=x*x;
            sum2+=x2;sum4+=x2*x2;
        }
        double meanSquare=sum2/window,cubicSlope=sum4/sum2;
        // 在对称窗口上正交化 1, x, x², x³，按最小二乘投影得到三次多项式。
        for(int i=0;i<window;i++){
            double x=(i-half)/(double)half,x2=x*x;
            basis[0][i]=1;basis[1][i]=x;basis[2][i]=x2-meanSquare;basis[3][i]=x*(x2-cubicSlope);
            for(int k=0;k<basis.Length;k++)norm[k]+=basis[k][i]*basis[k][i];
        }
        var center=new double[window];
        for(int i=0;i<window;i++){
            for(int k=0;k<basis.Length;k++)basis[k][i]/=norm[k];
            center[i]=basis[0][i]-meanSquare*basis[2][i];
        }
        var result=new Vector3[values.Length];
        for(int i=half;i<values.Length-half;i++)result[i]=WeightedSum(values,i-half,center);

        // Holden 的 Savitzky–Golay mode='interp'：边缘各拟合一个完整的有效窗口，不做镜像或补值。
        int last=values.Length-window;
        var left=new Vector3[basis.Length];var right=new Vector3[basis.Length];
        for(int k=0;k<basis.Length;k++){
            left[k]=WeightedSum(values,0,basis[k]);
            right[k]=last==0?left[k]:WeightedSum(values,last,basis[k]);
        }
        for(int i=0;i<half;i++){
            double x=(i-half)/(double)half;
            result[i]=Evaluate(left,x,meanSquare,cubicSlope);
            result[values.Length-1-i]=Evaluate(right,-x,meanSquare,cubicSlope);
        }
        return result;
    }

    static Vector3 WeightedSum(Vector3[] values,int start,double[] weights)
    {
        double x=0,y=0,z=0;
        for(int i=0;i<weights.Length;i++){
            var v=values[start+i];double w=weights[i];
            x+=v.x*w;y+=v.y*w;z+=v.z*w;
        }
        return new Vector3((float)x,(float)y,(float)z);
    }

    static Vector3 Evaluate(Vector3[] p,double x,double meanSquare,double cubicSlope)
    {
        double x2=x*x,b2=x2-meanSquare,b3=x*(x2-cubicSlope);
        return new Vector3((float)(p[0].x+x*p[1].x+b2*p[2].x+b3*p[3].x),
            (float)(p[0].y+x*p[1].y+b2*p[2].y+b3*p[3].y),(float)(p[0].z+x*p[1].z+b2*p[2].z+b3*p[3].z));
    }
}

