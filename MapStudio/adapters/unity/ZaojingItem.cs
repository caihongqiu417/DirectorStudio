using UnityEngine;

namespace Zaojing
{
    // Preserve identity even if an artist changes the display name or hierarchy.
    [DisallowMultipleComponent]
    public sealed class ZaojingItem : MonoBehaviour
    {
        public string id, sourceId, kind, meshSha256, note, collision;
        public string[] tags;
        public bool sourceLocked;
    }
}
