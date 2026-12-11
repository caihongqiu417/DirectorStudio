using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_TerrainPanel,m_Painting;
    string m_Brush;
    float m_BrushRadius=2.5f,m_BrushStep=.7f,m_LevelHeight;
    Vector3 m_LastStamp;
    StageTerrain m_PaintTarget;

    void TerrainInspector(DirectorDeskColumn c,StageSettings s)
    {
        if(!StageTerrainGrid.IsLand(s)||s.terrain==null)
        {
            Small(c,"本场可换为由你塑形的室外地面。");
            if(B(c.Row(31),"创建可雕刻外景",false,true))Commit("创建可雕刻外景",()=>{s.set="Terrain";if(s.terrain==null)s.terrain=new StageTerrain();});
            return;
        }
        var t=s.terrain;Section(c,"地表画笔");
        var row=c.Row(30);string[] ops={"raise","lower","level"},labels={"抬高","压低","平整"};
        for(int i=0;i<3;i++)if(B(Part(row,i,3),labels[i],m_Brush==ops[i])){m_Brush=m_Brush==ops[i]?null:ops[i];m_Place=Place.None;}
        Small(c,"在画面点按或拖动，一笔可撤销。");
        row=c.Row(45);Num(Part(row,0,2),"brushRadius","半径（米）",m_BrushRadius);Num(Part(row,1,2),"brushStep","高差（米）",m_BrushStep);
        if(m_Brush=="level")Num(c.Row(45),"brushLevel","平整至海拔（米）",m_LevelHeight);
        if(B(c.Row(26),"应用画笔参数")){m_BrushRadius=F("brushRadius",m_BrushRadius,.4f,30);m_BrushStep=F("brushStep",m_BrushStep,.01f,15);m_LevelHeight=F("brushLevel",m_LevelHeight,-60,90);m_Drafts.Remove("brushRadius");m_Drafts.Remove("brushStep");m_Drafts.Remove("brushLevel");}
        if(m_Brush!=null && B(c.Row(27),"结束绘制"))m_Brush=null;
        row=c.Row(28);if(B(Part(row,0,2),"＋ 岸草"))AddProp("Grass","岸草");if(B(Part(row,1,2),"＋ 岩块"))AddProp("Rock","岩块");
        Section(c,"地形范围与生成");
        row=c.Row(45);Num(Part(row,0,2),"landX","中心 X（米）",t.centerX);Num(Part(row,1,2),"landZ","中心 Z（米）",t.centerZ);
        row=c.Row(45);Num(Part(row,0,2),"landW","宽（米）",t.width);Num(Part(row,1,2),"landD","深（米）",t.depth);
        row=c.Row(45);Num(Part(row,0,2),"landY","基准高（米）",t.baseY);Num(Part(row,1,2),"landRelief","起伏（米）",t.relief);
        row=c.Row(45);Num(Part(row,0,2),"landRidge","远处山脊（米）",t.ridge);Int(Part(row,1,2),"landSeed","地形种子",t.seed);
        Apply(c,"应用地形参数",()=>{
            t.centerX=F("landX",t.centerX,-200,200);t.centerZ=F("landZ",t.centerZ,-200,200);
            t.width=F("landW",t.width,6,160);t.depth=F("landD",t.depth,6,160);
            t.baseY=F("landY",t.baseY,-60,90);t.relief=F("landRelief",t.relief,0,20);t.ridge=F("landRidge",t.ridge,0,45);
            t.seed=I("landSeed",t.seed,0,999999);t.revision++;
        });
        Small(c,"网格间距 "+(t.width/StageTerrainGrid.Cells).ToString("0.##")+" × "+(t.depth/StageTerrainGrid.Cells).ToString("0.##")+" 米");
    }
    void GroundOption(DirectorDeskColumn c,bool enabled,System.Action<bool> set)
    {
        if(B(c.Row(27),"跟随地表高度",enabled))Commit("切换地表跟随",()=>set(!enabled));
        if(enabled)Small(c,"位置 Y 为相对地面的高度（米）。");
    }
    void Stamp(StageTerrain t,Vector3 point)
    {
        t.strokes.Add(new TerrainStamp{operation=m_Brush,x=point.x,z=point.z,radius=m_BrushRadius,strength=m_BrushStep,level=m_LevelHeight});
        t.revision++;m_LastStamp=point;
    }
    void EndStroke()
    {
        if(!m_Painting)return;
        m_Painting=false;m_PaintTarget=null;GUIUtility.hotControl=0;m_App.EndDrag();Remember("已记录地形笔触");
    }
    void ViewportTerrain()
    {
        int control=GUIUtility.GetControlID(815324,FocusType.Passive);var e=Event.current;
        if(m_Painting&&(e.rawType==EventType.MouseUp||!GUI.enabled||m_Bare||m_View!=View.Stage)){EndStroke();if(e.rawType==EventType.MouseUp)e.Use();return;}
        if(!GUI.enabled||m_View!=View.Stage||m_App.Playing||m_Modal!=Modal.None||!m_TerrainPanel||m_Brush==null||m_Place!=Place.None||Cam==null)return;
        var s=P.StageAt(Frame);var selected=m_StageCue>=0&&m_StageCue<P.stageCues.Count?P.stageCues[m_StageCue].settings:P.stage;
        if(s!=selected||!StageTerrainGrid.IsLand(s)||s.terrain==null)return;
        if(!m_Film.Contains(e.mousePosition)||!m_App.TerrainHit(ViewRay(e.mousePosition),out var hit))return;
        if(e.type==EventType.Repaint){BrushOutline(StageTerrainGrid.Read(s),hit);return;}
        if(e.button!=0)return;
        if(e.type==EventType.MouseDown){m_App.BeginDrag("雕刻外景地形");m_Painting=true;m_PaintTarget=s.terrain;GUIUtility.hotControl=control;Stamp(m_PaintTarget,hit);m_App.PreviewDrag();e.Use();return;}
        if(e.type!=EventType.MouseDrag||!m_Painting||s.terrain!=m_PaintTarget)return;
        var delta=new Vector2(hit.x-m_LastStamp.x,hit.z-m_LastStamp.z);float step=Mathf.Max(.28f,m_BrushRadius*.45f);
        if(delta.magnitude>=step){
            var from=m_LastStamp;int count=Mathf.FloorToInt(delta.magnitude/step);
            for(int i=1;i<=count;i++)Stamp(m_PaintTarget,Vector3.LerpUnclamped(from,hit,i*step/delta.magnitude));
            m_App.PreviewDrag();
        }
        e.Use();
    }
    void BrushOutline(StageTerrainGrid grid,Vector3 target)
    {
        Vector2 last=default;bool wasVisible=false;var color=new Color(.99f,.78f,.34f,.95f);
        for(int i=0;i<=36;i++){
            float a=i*Mathf.PI/18,x=target.x+Mathf.Cos(a)*m_BrushRadius,z=target.z+Mathf.Sin(a)*m_BrushRadius;
            bool inside=grid.Sample(x,z,out float h);var v=Cam.WorldToViewportPoint(new Vector3(x,h+.015f,z));
            var next=new Vector2(m_Film.x+v.x*m_Film.width,m_Film.y+(1-v.y)*m_Film.height);bool visible=inside&&v.z>0&&m_Film.Contains(next);
            if(wasVisible&&visible){var d=next-last;var saved=GUI.matrix;GUIUtility.RotateAroundPivot(Mathf.Atan2(d.y,d.x)*Mathf.Rad2Deg,last);Fill(new Rect(last.x,last.y,d.magnitude,1.5f),color);GUI.matrix=saved;}
            last=next;wasVisible=visible;
        }
    }
}
