"""Pure text adapter for a private build after bridge.install and resave.guard.protect."""
from pathlib import Path

SOURCE=Path(__file__).with_name('SaveGuard.cs').resolve()


def adapt(host, linked):
    start='static void RefuseLinkedFile(string path,bool packed)'
    end='\n    public void Save()'
    if host.count(start)!=1 or host.count(end)!=1:
        raise ValueError('Unexpected DirectorApp source')
    a=host.index(start)
    b=host.index(end,a)
    if '.Contains(key)' not in host[a:b]:
        raise ValueError('Unexpected legacy guard')
    host=host[:a]+start+' => SaveGuard.RequireOrdinary(path,packed,ProjectPackage.CheckName);\n'+host[b:]
    anchor='        int i=json.LastIndexOf(mark,StringComparison.Ordinal);'
    tail='        Require(json.Length-i<='
    if linked.count(anchor)!=1 or linked.count(tail)!=1:
        raise ValueError('Unexpected linked reader')
    a=linked.index(anchor)
    b=linked.index(tail,a)
    if 'if(i<0)' not in linked[a:b] or 'return null;' not in linked[a:b]:
        raise ValueError('Unexpected marker block')
    linked=linked[:a]+'        if(!SaveGuard.HasTopLevelArm(json))return null;\n'+anchor+'\n        Require(i>=0);\n'+linked[b:]
    return host,linked
