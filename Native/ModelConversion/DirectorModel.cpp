#define NOMINMAX
#include <windows.h>
#include <assimp/cimport.h>
#include <assimp/cexport.h>
#include <assimp/postprocess.h>
#include <assimp/scene.h>
#include "PackGltf.h"
#define CGLTF_IMPLEMENTATION
#include "../PropGlb/cgltf.h"
#include <iomanip>
#include <memory>
#include <set>

template<class F> F api(HMODULE dll,const char* name){auto fn=GetProcAddress(dll,name);need(fn!=nullptr,name);return reinterpret_cast<F>(fn);}
struct AssimpDecoder {
    HMODULE dll;
    decltype(&aiImportFileExWithProperties) import;
    decltype(&aiExportScene) save;
    decltype(&aiReleaseImport) release;
    decltype(&aiGetErrorString) error;
    decltype(&aiCreatePropertyStore) props;
    decltype(&aiSetImportPropertyInteger) integer;
    decltype(&aiReleasePropertyStore) freeProps;
    decltype(&aiGetMaterialTextureCount) texCount;
    decltype(&aiGetMaterialTexture) texture;
    explicit AssimpDecoder(fs::path dir){
        dll=LoadLibraryExW((dir/L"assimp-vc145-mt.dll").c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
        need(dll!=nullptr,"Cannot load bundled Assimp; Win32 "+std::to_string(GetLastError()));
        import=api<decltype(import)>(dll,"aiImportFileExWithProperties");save=api<decltype(save)>(dll,"aiExportScene");release=api<decltype(release)>(dll,"aiReleaseImport");
        error=api<decltype(error)>(dll,"aiGetErrorString");props=api<decltype(props)>(dll,"aiCreatePropertyStore");
        integer=api<decltype(integer)>(dll,"aiSetImportPropertyInteger");freeProps=api<decltype(freeProps)>(dll,"aiReleasePropertyStore");
        texCount=api<decltype(texCount)>(dll,"aiGetMaterialTextureCount");texture=api<decltype(texture)>(dll,"aiGetMaterialTexture");
    }
    ~AssimpDecoder(){FreeLibrary(dll);}
};
struct Extent {float lo[3]={FLT_MAX,FLT_MAX,FLT_MAX},hi[3]={-FLT_MAX,-FLT_MAX,-FLT_MAX};int vertices=0;};
Extent inspect(const Bytes& blob,Json& report){
    cgltf_options options{};cgltf_data* ptr=nullptr;
    need(cgltf_parse(&options,blob.data(),blob.size(),&ptr)==cgltf_result_success,"Unable to parse converted GLB");
    std::unique_ptr<cgltf_data,decltype(&cgltf_free)> d(ptr,cgltf_free);
    need(cgltf_load_buffers(&options,ptr,nullptr)==cgltf_result_success&&cgltf_validate(ptr)==cgltf_result_success,"GLB accessors, skin, animation or mesh indices failed validation");
    Extent out;
    auto visit=[&](auto&& self,cgltf_node* n)->void{
        if(n->mesh){float m[16];cgltf_node_transform_world(n,m);
            for(size_t i=0;i<n->mesh->primitives_count;i++){
                auto& p=n->mesh->primitives[i];auto* a=cgltf_find_accessor(&p,cgltf_attribute_type_position,0);
                if(!a||a->type!=cgltf_type_vec3)continue;
                std::vector<float> xyz(a->count*3);need(cgltf_accessor_unpack_floats(a,xyz.data(),xyz.size())==xyz.size(),"Cannot decode mesh positions");
                for(size_t j=0;j<a->count;j++)for(int k=0;k<3;k++){
                    float result=m[k]*xyz[3*j]+m[k+4]*xyz[3*j+1]+m[k+8]*xyz[3*j+2]+m[k+12];
                    need(std::isfinite(result),"Non-finite model dimensions");out.lo[k]=std::min(out.lo[k],result);out.hi[k]=std::max(out.hi[k],result);
                }out.vertices+=int(a->count);
            }
        }for(size_t i=0;i<n->children_count;i++)self(self,n->children[i]);
    };
    auto* scene=ptr->scene?ptr->scene:ptr->scenes_count?ptr->scenes:nullptr;
    if(scene){for(size_t i=0;i<scene->nodes_count;i++)visit(visit,scene->nodes[i]);}
    else{for(size_t i=0;i<ptr->nodes_count;i++)if(ptr->nodes[i].parent==nullptr)visit(visit,ptr->nodes+i);}
    need(out.vertices>0,"Model has no visible mesh positions");
    report["meshes"]=ptr->meshes_count;report["materials"]=ptr->materials_count;report["images"]=ptr->images_count;
    report["skins"]=ptr->skins_count;report["animations"]=ptr->animations_count;report["animationNames"]=Json::array();
    for(size_t i=0;i<ptr->animations_count;i++)report["animationNames"].push_back(ptr->animations[i].name?ptr->animations[i].name:"");
    report["morphTargets"]=0;for(size_t i=0;i<ptr->meshes_count;i++)for(size_t j=0;j<ptr->meshes[i].primitives_count;j++)
        report["morphTargets"]=std::max(report["morphTargets"].get<int>(),int(ptr->meshes[i].primitives[j].targets_count));
    return out;
}
void validateObjMtl(const fs::path& src){
    std::ifstream f(src);std::string line;
    while(std::getline(f,line)){std::istringstream row(line);std::string key;row>>key;if(key!="mtllib")continue;
        std::string name;std::getline(row>>std::ws,name);if(!name.empty()&&name.back()=='\r')name.pop_back();
        if(fs::exists(src.parent_path()/fs::u8path(name)))continue;
        std::istringstream list(name);bool found=false;while(list>>std::quoted(name)){found=true;need(fs::is_regular_file(src.parent_path()/fs::u8path(name)),"Missing OBJ material library: "+name);}
        need(found,"Empty OBJ material library");
    }
}
int normalizeExportedWeights(Packed& model){
    std::set<size_t> accessors;
    for(auto& mesh:model.doc.at("meshes"))for(auto& p:mesh.at("primitives")){
        auto& attributes=p.at("attributes");
        if(attributes.contains("WEIGHTS_0"))accessors.insert(attributes["WEIGHTS_0"].get<size_t>());
    }
    int adjusted=0;
    for(size_t id:accessors){
        auto& a=model.doc.at("accessors").at(id);auto& view=model.doc.at("bufferViews").at(a.at("bufferView").get<size_t>());
        need(a.at("componentType")==5126&&a.at("type")=="VEC4","Unexpected FBX exporter skin weight encoding");
        size_t start=view.value("byteOffset",size_t(0))+a.value("byteOffset",size_t(0)),stride=view.value("byteStride",size_t(16));
        for(size_t i=0;i<a.at("count").get<size_t>();i++){
            size_t offset=start+i*stride;need(offset+16<=model.bin.size(),"Invalid exported skin weights");
            float w[4];std::memcpy(w,model.bin.data()+offset,16);float total=w[0]+w[1]+w[2]+w[3];
            need(std::isfinite(total)&&total>0,"FBX skin contains a vertex without usable joint weights");
            if(std::abs(total-1)>.000001f){for(float& weight:w)weight/=total;std::memcpy(model.bin.data()+offset,w,16);adjusted++;}
        }
        a.erase("min");a.erase("max");
    }return adjusted;
}
Packed convertLegacy(const fs::path& src,const fs::path& intermediate,const fs::path& decoder,Json& report){
    AssimpDecoder lib(decoder);
    std::string ext=report.at("sourceFormat");bool fbx=(ext=="fbx");if(!fbx)validateObjMtl(src);
    auto* settings=lib.props();
    // 保留原 FBX 基准，随后用单个父节点对整个层级、蒙皮与动作共同做单位/轴向转换。
    lib.integer(settings,AI_CONFIG_IMPORT_FBX_IGNORE_UP_DIRECTION,1);
    lib.integer(settings,AI_CONFIG_PP_LBW_MAX_WEIGHTS,4);
    unsigned flags=aiProcess_Triangulate|aiProcess_EmbedTextures;
    if(fbx)flags|=aiProcess_LimitBoneWeights;
    auto* raw=lib.import(src.u8string().c_str(),flags,nullptr,settings);lib.freeProps(settings);
    if(!raw)throw std::runtime_error(std::string("Assimp import: ")+lib.error());
    std::unique_ptr<const aiScene,decltype(lib.release)> scene(raw,lib.release);
    for(unsigned i=0;i<raw->mNumMaterials;i++)for(int k=1;k<=int(aiTextureType_UNKNOWN);k++){
        auto type=aiTextureType(k);
        for(unsigned j=0;j<lib.texCount(raw->mMaterials[i],type);j++){
            aiString name;lib.texture(raw->mMaterials[i],type,j,&name,nullptr,nullptr,nullptr,nullptr,nullptr,nullptr);
            if(name.length&&name.C_Str()[0]!='*')need(raw->GetEmbeddedTexture(name.C_Str())!=nullptr,"Missing or unsupported material texture: "+std::string(name.C_Str()));
        }
    }
    need(lib.save(raw,"glb2",intermediate.u8string().c_str(),0)==aiReturn_SUCCESS,std::string("Assimp export: ")+lib.error());
    Packed packed=Packed::read(intermediate);
    Json before;auto bounds=inspect(packed.glb(),before);
    report["sourceMin"]=bounds.lo;report["sourceMax"]=bounds.hi;
    report["sourceUnit"]=fbx?"FBX GlobalSettings":"OBJ 未声明单位，按 1 单位 = 1 米";
    report["sourceUp"]=fbx?"":"OBJ 未声明上轴，按 +Y";report["metersPerSourceUnit"]=1.0;
    if(fbx){
        report["adjustedWeightVertices"]=normalizeExportedWeights(packed);
        auto* meta=raw->mMetaData;need(meta!=nullptr,"Missing FBX GlobalSettings");
        int axes[3]={0,1,2},signs[3]={1,1,1};double cm=1;
        meta->Get("CoordAxis",axes[0]);meta->Get("UpAxis",axes[1]);meta->Get("FrontAxis",axes[2]);
        meta->Get("CoordAxisSign",signs[0]);meta->Get("UpAxisSign",signs[1]);meta->Get("FrontAxisSign",signs[2]);
        if(!meta->Get("UnitScaleFactor",cm)){float cm32=1;meta->Get("UnitScaleFactor",cm32);cm=cm32;}
        need(cm>0&&std::isfinite(cm)&&axes[0]!=axes[1]&&axes[1]!=axes[2]&&axes[0]!=axes[2],"Invalid FBX axis or scale");
        std::vector<double> mat(16);mat[15]=1;
        for(int i=0;i<3;i++){need(axes[i]>=0&&axes[i]<3&&std::abs(signs[i])==1,"Invalid FBX coordinate axis");mat[4*axes[i]+i]=signs[i]*cm*.01;}
        report["sourceUp"]=std::string(signs[1]<0?"-":"+")+"XYZ"[axes[1]];report["metersPerSourceUnit"]=cm*.01;
        report["sourceUnit"]=cm==1?"厘米":cm==100?"米":"FBX 自定义单位（参见每单位米数）";
        for(auto& s:packed.doc.at("scenes")){
            auto roots=s.at("nodes");size_t n=packed.doc.at("nodes").size();
            packed.doc["nodes"].push_back({{"name","Source axes to glTF metres"},{"matrix",mat},{"children",roots}});s["nodes"]=Json::array({n});
        }
        if(raw->mNumAnimations&&before.value("animations",0)==0)throw std::runtime_error("FBX animation tracks were lost in conversion");
        bool bones=false;for(unsigned i=0;i<raw->mNumMeshes;i++)bones|=raw->mMeshes[i]->HasBones();
        need(!bones||before.value("skins",0)>0,"FBX skin was lost in conversion");
        report["diagnostics"]="FBX 按作者单位和上轴转入右手 +Y、米制 glTF。每顶点最多保留 4 个骨骼权重并归一。请检查材质、约束、枢轴与曲线。";
    }else report["diagnostics"]="OBJ 导入几何、UV 与可解析的 MTL 材质。源格式未规定单位和上轴，按米、+Y 放置。";
    return packed;
}
int wmain(){
    if(const wchar_t* owner=_wgetenv(L"DIRECTOR_MODEL_OWNER")){
        HANDLE parent=OpenProcess(SYNCHRONIZE,FALSE,DWORD(std::wcstoul(owner,nullptr,10))),wait=nullptr;
        if(parent)RegisterWaitForSingleObject(&wait,parent,[](void*,BOOLEAN){ExitProcess(3);},nullptr,INFINITE,WT_EXECUTEONLYONCE);
    }
    const auto src=fs::path(_wgetenv(L"DIRECTOR_MODEL_INPUT")),dest=fs::path(_wgetenv(L"DIRECTOR_MODEL_OUTPUT")),log=fs::path(_wgetenv(L"DIRECTOR_MODEL_REPORT"));
    Json report;
    try{
        wchar_t path[32768];GetModuleFileNameW(nullptr,path,32768);auto decoder=fs::path(path).parent_path();
        need(fs::file_size(src)<=1024ULL*1024*1024,"Single source model exceeds 1 GiB");
        auto ext=src.extension().u8string();std::transform(ext.begin(),ext.end(),ext.begin(),[](char c){return char(std::tolower(static_cast<unsigned char>(c)));});
        report["sourceFormat"]=ext.substr(1);report["sourceName"]=src.filename().u8string();
        Packed model;bool legacy=ext==".fbx"||ext==".obj";fs::path intermediate=dest.parent_path()/L"intermediate.glb";
        if(legacy){fs::current_path(src.parent_path());model=convertLegacy(src,intermediate,decoder,report);}
        else{
            need(ext==".glb"||ext==".gltf"||ext==".vrm","Choose a .fbx, .obj, .gltf, .glb or .vrm model");
            model=Packed::read(src);
            if(ext==".vrm"){auto exts=model.doc.value("extensions",Json::object());
                need(exts.contains("VRM")||exts.contains("VRMC_vrm"),"File has no VRM character metadata");}
            report["sourceUnit"]="glTF 米";report["sourceUp"]="+Y";report["metersPerSourceUnit"]=1.0;
            report["diagnostics"]=ext==".vrm"?"保留 VRM 扩展与基础网格、骨骼；弹簧骨、表情控制与第一人称设置取决于演员播放器。":"保留 glTF 核心节点、蒙皮、动作与材质表。PNG/JPEG 和几何缓冲已内嵌。";
        }
        auto bytes=!legacy&&model.nativeClosed?readFile(src):model.glb();auto bounds=inspect(bytes,report);
        report["minMeters"]=bounds.lo;report["maxMeters"]=bounds.hi;
        if(!legacy){report["sourceMin"]=bounds.lo;report["sourceMax"]=bounds.hi;}
        report["extensions"]=model.doc.value("extensionsUsed",Json::array());report["success"]=true;
        writeFile(dest,bytes);
    }catch(const std::exception& e){report["success"]=false;report["diagnostics"]=e.what();}
    auto text=report.dump(2,' ',false,Json::error_handler_t::replace);writeFile(log,Bytes(text.begin(),text.end()));return report["success"].get<bool>()?0:2;
}
