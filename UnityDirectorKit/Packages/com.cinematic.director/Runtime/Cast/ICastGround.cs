using UnityEngine;

namespace CinematicDirector
{
    /// <summary>演员排演和摆走位点共用的承重面。由宿主指定这场戏中哪些碰撞体可作为地面。</summary>
    public interface ICastGround
    {
        /// <summary>沿世界竖直方向查指定 X/Z 上的地面或桥面。没有承重面返回 false。</summary>
        bool TryAt(Vector3 world,out RaycastHit support);
        bool TryPick(Ray ray,out RaycastHit support);
    }
}
