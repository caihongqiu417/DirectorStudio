using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;

/* 生成导演台的面板设置资产：主题随资产保存，运行时不再出现「未设置主题」的告警。
   命令行：-executeMethod DirectorPanelAsset.Create -quit */
public static class DirectorPanelAsset
{
    const string Path="Assets/Resources/Desk/DeskPanel.asset";

    public static void Create()
    {
        var theme=Resources.Load<ThemeStyleSheet>("Desk/DeskTheme");
        if(theme==null)throw new System.Exception("缺少 Assets/Resources/Desk/DeskTheme.tss");

        var panel=AssetDatabase.LoadAssetAtPath<PanelSettings>(Path);
        if(panel==null){
            panel=ScriptableObject.CreateInstance<PanelSettings>();
            AssetDatabase.CreateAsset(panel,Path);
        }
        panel.themeStyleSheet=theme;
        panel.scaleMode=PanelScaleMode.ConstantPixelSize;
        panel.sortingOrder=10;
        panel.clearColor=false;
        EditorUtility.SetDirty(panel);
        AssetDatabase.SaveAssets();
        Debug.Log("PANEL 已写入 "+Path+" 主题="+panel.themeStyleSheet.name);
    }
}
