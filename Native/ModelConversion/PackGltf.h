#pragma once
#include "json.hpp"
#include <filesystem>
#include <fstream>
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <vector>

using Json=nlohmann::json;
using Bytes=std::vector<uint8_t>;
namespace fs=std::filesystem;
inline void need(bool ok,const std::string& msg){if(!ok)throw std::runtime_error(msg);}
inline Bytes readFile(const fs::path& path){
    std::ifstream f(path,std::ios::binary|std::ios::ate);need(bool(f),"Cannot read local file: "+path.u8string());
    auto n=f.tellg();need(n>=0&&n<=1024LL*1024*1024,"Single source asset exceeds 1 GiB");
    Bytes b(static_cast<size_t>(n));f.seekg(0);if(!b.empty())f.read(reinterpret_cast<char*>(b.data()),b.size());
    need(bool(f),"Incomplete local file: "+path.u8string());return b;
}
inline void writeFile(const fs::path& path,const Bytes& b){
    std::ofstream f(path,std::ios::binary);f.write(reinterpret_cast<const char*>(b.data()),b.size());f.close();need(bool(f),"Cannot write model file");
}
inline uint32_t u32(const Bytes& b,size_t i){need(i+4<=b.size(),"Truncated GLB");uint32_t v;std::memcpy(&v,b.data()+i,4);return v;}
inline void put32(Bytes& b,uint32_t v){auto p=reinterpret_cast<const uint8_t*>(&v);b.insert(b.end(),p,p+4);}
inline void pad(Bytes& b,uint8_t fill=0){while(b.size()%4)b.push_back(fill);}
inline Bytes percent(const std::string& text){
    auto hex=[](char c){if(c>='0'&&c<='9')return c-'0';if(c>='A'&&c<='F')return c-'A'+10;if(c>='a'&&c<='f')return c-'a'+10;return -1;};
    Bytes out;
    for(size_t i=0;i<text.size();i++){
        if(text[i]!='%'){out.push_back(uint8_t(text[i]));continue;}
        need(i+2<text.size()&&hex(text[i+1])>=0&&hex(text[i+2])>=0,"Invalid percent-encoded URI");
        out.push_back(uint8_t(hex(text[i+1])*16+hex(text[i+2])));i+=2;
    }return out;
}
inline Bytes payload(const std::string& uri,const fs::path& base){
    if(uri.rfind("data:",0)==0){
        auto comma=uri.find(',');need(comma!=std::string::npos,"Invalid data URI");
        auto body=uri.substr(comma+1);if(uri.substr(0,comma).find(";base64")==std::string::npos)return percent(body);
        const std::string alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        Bytes out;unsigned bits=0,count=0;bool padded=false;
        for(char c:body){
            if(c==' '||c=='\n'||c=='\r'||c=='\t')continue;
            if(c=='='){padded=true;continue;}
            auto value=alphabet.find(c);need(value!=std::string::npos&&!padded,"Invalid base64 resource");
            bits=(bits<<6)|unsigned(value);count+=6;if(count>=8){count-=8;out.push_back(uint8_t(bits>>count));}
        }return out;
    }
    auto bytes=percent(uri);std::string local(bytes.begin(),bytes.end());
    need(local.find('\0')==std::string::npos&&local.find(':')==std::string::npos&&local.rfind("//",0)!=0&&local.rfind("\\\\",0)!=0,"Only relative local dependencies are supported: "+uri);
    auto path=fs::u8path(local);need(!path.is_absolute()&&!path.has_root_name(),"Expected a relative local resource: "+uri);
    return readFile(base/path);
}
inline std::string imageMime(const uint8_t* p,size_t n){
    static const uint8_t png[]={137,80,78,71,13,10,26,10};
    if(n>=8&&std::memcmp(p,png,8)==0)return "image/png";
    if(n>=3&&p[0]==255&&p[1]==216&&p[2]==255)return "image/jpeg";
    throw std::runtime_error("The image is not PNG/JPEG. Convert the source texture before import.");
}
struct Packed {
    Json doc;Bytes bin;bool nativeClosed=false;
    static Packed read(const fs::path& file){
        Bytes raw=readFile(file),sourceBin;Packed out;
        if(raw.size()>=12&&u32(raw,0)==0x46546c67){
            out.nativeClosed=true;
            need(u32(raw,4)==2&&u32(raw,8)==raw.size(),"Invalid GLB length or version");
            size_t pos=12;while(pos<raw.size()){
                uint32_t n=u32(raw,pos),type=u32(raw,pos+4);pos+=8;need(n<=raw.size()-pos,"Invalid GLB chunk");
                if(type==0x4e4f534a){need(out.doc.is_null(),"Duplicate GLB JSON");out.doc=Json::parse(raw.begin()+pos,raw.begin()+pos+n);}
                else if(type==0x004e4942){need(sourceBin.empty(),"Duplicate GLB BIN");sourceBin.assign(raw.begin()+pos,raw.begin()+pos+n);}
                else throw std::runtime_error("Unsupported private GLB chunk");
                pos+=n;
            }
        }else out.doc=Json::parse(raw);
        auto& d=out.doc;
        need(d.at("asset").value("version","")=="2.0","Only glTF 2.0 assets are supported");
        for(auto& ext:d.value("extensionsRequired",Json::array()))
            need(ext!="KHR_draco_mesh_compression"&&ext!="EXT_meshopt_compression"&&ext!="KHR_texture_basisu","Compressed geometry or KTX2 texture needs offline decoding first: "+ext.get<std::string>());
        for(auto& ext:d.value("extensionsUsed",Json::array()))
            need(ext!="EXT_meshopt_compression"&&ext!="KHR_draco_mesh_compression","This converter needs uncompressed geometry: "+ext.get<std::string>());
        need(d.contains("buffers")&&d["buffers"].is_array(),"glTF has no geometry buffers");
        out.nativeClosed=out.nativeClosed&&d["buffers"].size()==1&&!d["buffers"][0].contains("uri");
        std::vector<size_t> offsets,sizes;
        for(size_t i=0;i<d["buffers"].size();i++){
            auto& b=d["buffers"][i];size_t n=b.at("byteLength").get<size_t>();
            Bytes input=b.contains("uri")?payload(b["uri"],file.parent_path()):sourceBin;
            need(n<=input.size()&&(b.contains("uri")||i==0),"Missing glTF buffer bytes");
            pad(out.bin);need(n<=1024ULL*1024*1024-out.bin.size(),"Combined geometry and textures exceed 1 GiB");offsets.push_back(out.bin.size());sizes.push_back(n);out.bin.insert(out.bin.end(),input.begin(),input.begin()+n);
        }
        if(!d.contains("bufferViews"))d["bufferViews"]=Json::array();
        for(auto& view:d["bufferViews"]){
            auto i=view.at("buffer").get<size_t>();size_t offset=view.value("byteOffset",size_t(0)),len=view.at("byteLength").get<size_t>();
            need(i<offsets.size()&&offset<=sizes[i]&&len<=sizes[i]-offset,"Invalid glTF bufferView");
            view["buffer"]=0;view["byteOffset"]=offsets[i]+offset;
        }
        if(d.contains("images"))for(auto& im:d["images"]){
            if(im.contains("uri")){
                out.nativeClosed=false;
                Bytes bytes=payload(im.at("uri"),file.parent_path());auto mime=imageMime(bytes.data(),bytes.size());
                pad(out.bin);need(bytes.size()<=1024ULL*1024*1024-out.bin.size(),"Combined geometry and textures exceed 1 GiB");size_t offset=out.bin.size();out.bin.insert(out.bin.end(),bytes.begin(),bytes.end());
                im.erase("uri");im["mimeType"]=mime;im["bufferView"]=d["bufferViews"].size();
                d["bufferViews"].push_back({{"buffer",0},{"byteOffset",offset},{"byteLength",bytes.size()}});
            }else{
                auto& v=d["bufferViews"].at(im.at("bufferView").get<size_t>());size_t at=v.value("byteOffset",size_t(0)),n=v.at("byteLength").get<size_t>();
                need(n>0&&at<=out.bin.size()&&n<=out.bin.size()-at,"Invalid embedded image");auto mime=imageMime(out.bin.data()+at,n);
                out.nativeClosed=out.nativeClosed&&im.value("mimeType","")==mime;im["mimeType"]=mime;
            }
        }
        d["buffers"]=Json::array({{{"byteLength",out.bin.size()}}});
        auto check=[&](auto&& self,const Json& j)->void{
            if(j.is_array()){for(auto& v:j)self(self,v);return;}
            if(!j.is_object())return;
            for(auto it=j.begin();it!=j.end();++it){
                if(it.key()=="extras")continue;
                if(it.key()=="uri"&&it->is_string())need(it->get_ref<const std::string&>().rfind("data:",0)==0,"An extension still references an external resource");
                else self(self,it.value());
            }
        };check(check,d);return out;
    }
    Bytes glb() const{
        std::string s=doc.dump();Bytes header(s.begin(),s.end());pad(header,' ');Bytes blob=bin;pad(blob);
        need(header.size()+blob.size()+28<=std::numeric_limits<uint32_t>::max(),"GLB exceeds 4 GiB");
        Bytes out;out.reserve(header.size()+blob.size()+28);put32(out,0x46546c67);put32(out,2);put32(out,uint32_t(header.size()+blob.size()+28));
        put32(out,uint32_t(header.size()));put32(out,0x4e4f534a);out.insert(out.end(),header.begin(),header.end());
        put32(out,uint32_t(blob.size()));put32(out,0x004e4942);out.insert(out.end(),blob.begin(),blob.end());return out;
    }
};
