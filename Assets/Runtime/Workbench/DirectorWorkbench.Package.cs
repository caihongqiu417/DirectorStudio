using System;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_PackageDetails;
    void PackageInspector(DirectorDeskColumn c)
    {
        if(m_App.Packaging)
        {
            Small(c,m_App.Status);
            if(B(c.Row(27),"取消作品包操作"))m_App.CancelPackage();
            return;
        }
        if(B(c.Row(29),"打包可编辑作品"))m_App.ChoosePackage(false);
        if(B(c.Row(29),"打开作品包"))m_App.ChoosePackage(true);
        if(B(c.Row(26),"作品说明与署名",m_PackageDetails))m_PackageDetails=!m_PackageDetails;
        if(!m_PackageDetails)return;
        var pub=P.publication;
        Str(c,"packAuthor","作者",pub?.author??"");
        void Multi(string key,string title,string value)
        {
            Small(c,title);string before=S(key,value);
            var style=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
            string after=GUI.TextArea(c.Row(78),before,style);if(after!=before)m_Drafts[key]=after;
        }
        Multi("packIntro","作品说明",pub?.description??"");
        Multi("packCredits","补充素材作者、来源与许可",pub?.credits??"");
        Apply(c,"保存说明与署名",()=>{
            if(P.publication==null)P.publication=new ProjectPublication();
            P.publication.author=S("packAuthor",pub?.author??"").Trim();
            P.publication.description=S("packIntro",pub?.description??"");P.publication.credits=S("packCredits",pub?.credits??"");
        });
        if(B(c.Row(27),"附上来源说明（TXT）"))m_App.AddPackageNote();
        if(pub?.notes!=null)foreach(var note in pub.notes.ToArray())
            if(B(c.Row(25),"移除附录 · "+note.name))Commit("移除来源附录",()=>pub.notes.Remove(note));
    }
}
