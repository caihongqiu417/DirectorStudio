using UnityEngine;

public sealed partial class DirectorApp
{
    public PropFinishes PropMaterials(string id)
    {
        var tr=scenery.PropTransform(id);
        if(tr==null)return null;
        var finishes=tr.GetComponent<PropFinishes>();
        return finishes!=null?finishes:tr.gameObject.AddComponent<PropFinishes>();
    }
    void EvaluateFinishes(DirectorProject doc)
    {
        foreach(var prop in doc.props)
        {
            var root=scenery.PropTransform(prop.id);if(root==null)continue;
            var finishes=root.GetComponent<PropFinishes>();
            if(prop.finishes!=null && prop.finishes.Count>0 && finishes==null)finishes=root.gameObject.AddComponent<PropFinishes>();
            if(finishes!=null)finishes.Apply(prop.finishes);
        }
    }
}

