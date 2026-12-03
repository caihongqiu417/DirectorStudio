using System;
using UnityEngine;

// 绘制 Player 工作台的工具条、属性和轨道，所有尺寸均为逻辑像素。
internal sealed class DirectorWorkbenchSkin
{
    internal static readonly Color Background = Hex(0x13191b), Panel = Hex(0x20292b),
        Well = Hex(0x192224), Line = Hex(0x364447), Text = Hex(0xeaf0eb),
        Muted = Hex(0xa6b4af), Active = Hex(0x355648), Accent = Hex(0xb4ddc0),
        Gold = Hex(0xe5bb7e), DarkInk = Hex(0x173327);
    internal readonly GUIStyle Heading, Label, Detail, Button, Field, Center, Small, ProjectTitle;
    private readonly Font m_Font;

    internal DirectorWorkbenchSkin()
    {
        m_Font = Font.CreateDynamicFontFromOSFont(new [] {
            "Microsoft YaHei UI", "Microsoft YaHei", "DengXian", "SimHei",
            "Noto Sans CJK SC", "PingFang SC", "Arial" }, 18);
        Heading = Type(18, Text, FontStyle.Bold);
        ProjectTitle = Type(20, Text, FontStyle.Bold);
        Label = Type(15, Text);
        Detail = Type(13, Muted);
        Small = Type(12, Muted);
        Center = Type(13, Muted); Center.alignment = TextAnchor.MiddleCenter;
        Button = Type(14, Text); Button.alignment = TextAnchor.MiddleCenter;
        Button.padding = new RectOffset(3,3,1,1);
        Field = new GUIStyle(GUI.skin.textField) {font = m_Font, fontSize = 15,
            alignment = TextAnchor.MiddleLeft, padding = new RectOffset(7,4,2,2)};
        Field.normal.textColor = Text; Field.focused.textColor = Color.white;
    }

    internal void Dispose() { if (m_Font) UnityEngine.Object.Destroy(m_Font); }

    private GUIStyle Type(int size, Color color, FontStyle style = FontStyle.Normal)
    {
        var result = new GUIStyle {font = m_Font, fontSize = size, fontStyle = style,
            alignment = TextAnchor.MiddleLeft, clipping = TextClipping.Clip, richText = false};
        result.normal.textColor = color; result.hover.textColor = color;
        result.active.textColor = color; result.focused.textColor = color;
        return result;
    }
    internal static Color Hex(int value)
    {
        return new Color32((byte)(value >> 16), (byte)(value >> 8), (byte)value, 255);
    }
    internal static void Fill(Rect r, Color color)
    {
        if (Event.current.type != EventType.Repaint) return;
        var saved = GUI.color; GUI.color = color; GUI.DrawTexture(r, Texture2D.whiteTexture); GUI.color = saved;
    }
    internal bool Hit(Rect r, string value, bool selected=false, bool primary=false, string tooltip=null)
    {
        Color surface = selected ? Active : Well;
        if (primary) surface = Accent;
        if (GUI.enabled && r.Contains(Event.current.mousePosition))
            surface = Color.Lerp(surface, Color.white, .085f);
        Fill(r, selected ? Accent : Line);
        Fill(new Rect(r.x+1,r.y+1,r.width-2,r.height-2), surface);
        Button.normal.textColor = Button.hover.textColor = Button.active.textColor =
            Button.focused.textColor = primary ? DarkInk : selected ? Accent : Text;
        return GUI.Button(r, new GUIContent(value, tooltip ?? ""), Button);
    }
}

// 属性检查器按阅读顺序落位，滚动区宽度改变时，输入框与标签一起调整。
internal sealed class DirectorDeskColumn
{
    internal readonly float Width;
    internal float Y;
    internal DirectorDeskColumn(float w) { Width = w; Y=5; }
    internal Rect Row(float height=29, float gap=5)
    {
        var r = new Rect(1,Y,Width-2,height); Y+=height+gap; return r;
    }
    internal static Rect Part(Rect r,int part,int total,float gap=4)
    {
        float w=(r.width-(total-1)*gap)/total;
        return new Rect(r.x+part*(w+gap),r.y,w,r.height);
    }
}
