using UnityEngine;

namespace CinematicDirector
{
    /// <summary>会移动的踏板可提供作品时钟下的支撑查询。宿主将落脚时的世界点变换到当前相同碰撞体上。</summary>
    public interface ICastPlantSurface
    {
        bool TryCarryPlant(Vector3 pointAtPlant, float plantSeconds, float nowSeconds,
            out Vector3 carriedPoint, out Collider surface);
    }

    /// <summary>演员排演和摆走位点共用的承重面。由宿主指定这场戏中哪些碰撞体可作为地面。</summary>
    public interface ICastGround
    {
        /// <summary>沿世界竖直方向查指定 X/Z 上的地面或桥面。没有承重面返回 false。</summary>
        bool TryAt(Vector3 world,out RaycastHit support);
        bool TryPick(Ray ray,out RaycastHit support);
    }
}
