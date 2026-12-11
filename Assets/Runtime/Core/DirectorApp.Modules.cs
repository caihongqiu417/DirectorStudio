using System.Collections.Generic;
using System.Linq;
using UnityEngine;


public sealed partial class DirectorApp
{
    public bool TrySocketPose(string id,string socket,out Vector3 position,out Vector3 forward) => scenery.TryGetSocketPose(id,socket,out position,out forward);
    public bool TryPickSocketSurface(string id,Ray ray,out Vector3 localPoint,out Vector3 localNormal) => scenery.TryPickPropSurface(id,ray,out localPoint,out localNormal);
}
