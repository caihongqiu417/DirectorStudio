// Compile read-only slices of the production C# sources with a small CPU adapter.
// No writes to the repository or the user-wide dotnet and NuGet directories.
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
export const repo=resolve(import.meta.dirname,'../../../../..')
export const hash=buf=>createHash('sha256').update(buf).digest('hex')
export const json=async f=>JSON.parse((await readFile(f,'utf8')).replace(/^\uFEFF/,''))
export async function build(out){
  const cwd=join(out,'cpu'),env={...process.env,DOTNET_CLI_HOME:cwd,NUGET_PACKAGES:join(cwd,'packages'),
    DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false',
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'1',
    TEMP:join(out,'tmp'),TMP:join(out,'tmp'),MAP_DIST:join(out,'dist')}
  for(const d of [cwd,env.TEMP,env.MAP_DIST])await mkdir(d,{recursive:true})
  const dotnet=args=>execFileSync('dotnet',args,{cwd,env,windowsHide:true,encoding:'utf8',timeout:120000})
  const sdk=Number(dotnet(['--version']).split('.')[0])
  const files={}
  const read=async name=>{
    const text=await readFile(join(repo,'Assets/Runtime',name+'.cs'),'utf8')
    files[name]=hash(text)
    return text
  }
  function region(s,start,end){
    const i=start?s.indexOf(start):0,j=s.indexOf(end,i)
    if(i<0||j<=i)throw Error('项目源码结构已变，请复核读取范围 '+start+' / '+end)
    return s.slice(i,j)
  }
  const pack=await read('ProjectPackage'),contact=await read('StagePlayback.Contact')
  const skip=contact.match(/if\((frame<item\.carryStart[^\n]+)\)continue;/)?.[1]
  if(!skip)throw Error('未找到交接有效期判断')
  const subset=[region(pack,null,'internal static IEnumerable<string> Resources'),
    region(pack,'internal static void CheckName','internal static string Stage('),
    region(pack,'static string Copy(','static bool IsAsset('),
    region(pack,'internal static string Unpack(','internal static DirectorProject OpenLocal'),
    pack.slice(pack.indexOf('internal static void RemoveOwned'))].join('\n')
  const runtime='using System;\nstatic class RuntimeSubset {\n'+
    region(await read('PropPhysics'),'internal static bool TryPose(','internal static Bounds Shape(')+
    'internal static bool Carry(Transfer item,int frame)=>!('+skip+');\n}'
  const generated={'Package.cs':subset,'Wear.cs':region(await read('PropWear'),null,'public sealed partial class StagePlayback'),
    'Runtime.cs':runtime,'Animation.cs':await read('PropAnimation'),
    'NuGet.Config':'<configuration><packageSources><clear/></packageSources></configuration>',
    'Reader.csproj':'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net'+sdk+'.0</TargetFramework><NuGetAudit>false</NuGetAudit><UseSharedCompilation>false</UseSharedCompilation></PropertyGroup></Project>'}
  for(const [name,s] of Object.entries(generated))await writeFile(join(cwd,name),s)
  await copyFile(join(import.meta.dirname,'Probe.cs'),join(cwd,'Probe.cs'))
  try{
    dotnet(['build','Reader.csproj','-c','Release','--configfile','NuGet.Config','--nologo','-m:1','--disable-build-servers'])
  }catch(e){console.error(e.stdout?.slice(0,1700));throw e}
  const dll=join(cwd,'bin/Release/net'+sdk+'.0/Reader.dll')
  return {files,sdk,read:async (path,stem)=>{
    const dest=join(out,stem),data=join(dest,'sampled.json')
    await mkdir(dest,{recursive:true})
    dotnet([dll,resolve(path),dest,data])
    return json(data)
  }}
}
