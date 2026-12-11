#define CGLTF_IMPLEMENTATION
#include "cgltf.h"
#include <climits>
#include <cmath>
#include <new>
#include <vector>
#define API extern "C" __declspec(dllexport)

// C# pins its complete GLB until Close. cgltf's buffer views continue to refer to these original bytes.
struct Part {const cgltf_node* node; const cgltf_primitive* primitive;};
struct Model {cgltf_data* data=nullptr; std::vector<Part> parts; std::vector<const cgltf_node*> sockets; ~Model(){cgltf_free(data);} };
struct MaterialData {float color[4],emission[3],metal,rough,normalScale,occlusion,cutoff;int twoSided,baseMap,normalMap,mrMap,aoMap,emissionMap,alphaBlend,unlit;};
static const char* Check(Model& model,bool actor){
 auto d=model.data;
 if(d->file_type!=cgltf_file_type_glb || d->buffers_count!=1 || d->buffers[0].uri || !d->bin)return "须使用仅含一个内嵌二进制缓冲区的 GLB 2.0。";
 if(!actor && (d->animations_count||d->skins_count))return "目前导入静态道具；请导出不含动画与蒙皮的 GLB。";
 for(size_t i=0;i<d->extensions_required_count;i++){
  const char* name=d->extensions_required[i];
  if(strcmp(name,"KHR_materials_unlit") && strcmp(name,"KHR_materials_anisotropy"))return "此 GLB 含不支持的必需扩展。";
 }
 cgltf_options options={};
 if(cgltf_load_buffers(&options,d,nullptr)!=cgltf_result_success || cgltf_validate(d)!=cgltf_result_success)return "GLB 的网格缓冲或索引无效。";
 for(size_t i=0;i<d->images_count;i++){
  auto& t=d->images[i];
  // cgltf preserves JSON escapes; decode the MIME string before enforcing the format allowlist.
  if(t.mime_type)cgltf_decode_string(t.mime_type);
  if(t.uri||!t.buffer_view||!t.mime_type || (strcmp(t.mime_type,"image/png")&&strcmp(t.mime_type,"image/jpeg")))return "贴图须为存放在 GLB 内的 PNG 或 JPEG。";
 }
 for(size_t i=0;i<d->materials_count;i++){
  auto& m=d->materials[i];
  if(m.has_pbr_specular_glossiness)return "道具须使用 metallic-roughness 材质。";
  const cgltf_texture_view* views[]={&m.pbr_metallic_roughness.base_color_texture,&m.pbr_metallic_roughness.metallic_roughness_texture,&m.normal_texture,&m.occlusion_texture,&m.emissive_texture,&m.anisotropy.anisotropy_texture};
  for(auto v:views)if(v->texture && (v->texcoord!=0 || v->has_transform || !v->texture->image))return "贴图须使用第一套 UV，可将 UV 变换烘焙后再导入。";
 }
 const auto scene=d->scene?d->scene:(d->scenes_count?&d->scenes[0]:nullptr);
 for(size_t i=0;i<d->nodes_count;i++){
  auto n=&d->nodes[i];
  auto root=n;while(root->parent)root=root->parent;
  if(scene){bool partOfScene=false;for(size_t j=0;j<scene->nodes_count;j++)if(scene->nodes[j]==root)partOfScene=true;if(!partOfScene)continue;}
  if(n->name && strncmp(n->name,"SOCKET_",7)==0 && n->name[7])model.sockets.push_back(n);
  if(!n->mesh)continue;
  for(size_t j=0;j<n->mesh->primitives_count;j++){
   auto p=&n->mesh->primitives[j];auto pos=cgltf_find_accessor(p,cgltf_attribute_type_position,0);
   if(p->type!=cgltf_primitive_type_triangles || (!actor && p->targets_count) || p->has_draco_mesh_compression || !pos || pos->type!=cgltf_type_vec3)return "道具须为没有形变目标的静态三角网格。";
   if(p->indices && p->indices->is_sparse)return "暂不接收稀疏索引，请导出普通索引。";
   size_t count=p->indices?p->indices->count:pos->count;if(pos->count>INT_MAX/4 || count>INT_MAX || count%3 || !count)return "三角形索引数量无效。";
   model.parts.push_back({n,p});
  }
 }
 return model.parts.empty()?"当前 glTF 场景不含可导入的网格。":nullptr;
}
static const char* Open(const unsigned char* bytes,int length,Model** result,bool actor){
 *result=nullptr;auto m=new(std::nothrow) Model;if(!m)return "内存不足。";
 cgltf_options o={};const char* err=nullptr;
 try{if(length<20 || cgltf_parse(&o,bytes,length,&m->data)!=cgltf_result_success)err="无法解析 GLB 2.0 文件。";else err=Check(*m,actor);}catch(...){err="解析网格时内存不足。";}
 if(err){delete m;return err;}*result=m;return nullptr;
}
API const char* GlbOpen(const unsigned char* bytes,int length,Model** result){return Open(bytes,length,result,false);}
API const char* GlbCastOpen(const unsigned char* bytes,int length,Model** result){return Open(bytes,length,result,true);}
API void GlbClose(Model* m){delete m;}
API int GlbPartCount(Model* m){return (int)m->parts.size();}
API int GlbMaterialCount(Model* m){return (int)m->data->materials_count;}
API const char* GlbMaterialName(Model* m,int sourceIndex){return m->data->materials[sourceIndex].name;}
API int GlbSocketCount(Model* m){return (int)m->sockets.size();}
API const char* GlbSocket(Model* m,int index,float* matrix){auto n=m->sockets[index];cgltf_node_transform_world(n,matrix);return n->name+7;}
API int GlbPart(Model* m,int part,float* matrix,int* vertices,int* indices,int* material,const char** name){
 const Part& p=m->parts[part];cgltf_node_transform_world(p.node,matrix);auto prim=p.primitive;auto pos=cgltf_find_accessor(prim,cgltf_attribute_type_position,0);
 *vertices=(int)pos->count;*indices=int(prim->indices?prim->indices->count:pos->count);*material=prim->material?int(prim->material-m->data->materials):-1;*name=p.node->name?p.node->name:p.node->mesh->name;return 1;
}
API int GlbFloats(Model* m,int part,int field,float* out,int length){
 const cgltf_attribute_type kinds[]={cgltf_attribute_type_position,cgltf_attribute_type_normal,cgltf_attribute_type_texcoord,cgltf_attribute_type_tangent};
 const auto a=cgltf_find_accessor(m->parts[part].primitive,kinds[field],0);if(!a)return 0;
 return cgltf_accessor_unpack_floats(a,out,length)==(size_t)length?1:-1;
}
API const char* GlbVrm(Model* m){
 for(cgltf_size i=0;i<m->data->data_extensions_count;i++){auto& e=m->data->data_extensions[i];if(!strcmp(e.name,"VRM"))return e.data;}return nullptr;
}
API int GlbColors(Model* m,int i,float* values,int length){
 auto a=cgltf_find_accessor(m->parts[i].primitive,cgltf_attribute_type_color,0);if(!a)return 0;
 int width=int(cgltf_num_components(a->type));if((width!=3&&width!=4)||a->count*size_t(width)>size_t(length))return -1;
 return cgltf_accessor_unpack_floats(a,values,a->count*width)==a->count*width?width:-1;
}
API int GlbIndices(Model* m,int part,int* out,int count){auto a=m->parts[part].primitive->indices;if(!a){for(int i=0;i<count;i++)out[i]=i;return 1;}return cgltf_accessor_unpack_indices(a,out,4,count)==(size_t)count;}
API void GlbMaterial(Model* m,int i,MaterialData* out){
 auto& s=m->data->materials[i];auto& p=s.pbr_metallic_roughness;memcpy(out->color,p.base_color_factor,16);memcpy(out->emission,s.emissive_factor,12);
 out->metal=p.metallic_factor;out->rough=p.roughness_factor;out->normalScale=s.normal_texture.scale;out->occlusion=s.occlusion_texture.scale;
 out->cutoff=s.alpha_mode==cgltf_alpha_mode_mask?s.alpha_cutoff:-1;out->twoSided=s.double_sided;out->alphaBlend=s.alpha_mode==cgltf_alpha_mode_blend;out->unlit=s.unlit;
 auto index=[&](cgltf_texture_view v){return v.texture?(int)(v.texture-m->data->textures):-1;};
 out->baseMap=index(p.base_color_texture);out->normalMap=index(s.normal_texture);out->mrMap=index(p.metallic_roughness_texture);out->aoMap=index(s.occlusion_texture);out->emissionMap=index(s.emissive_texture);
}
API const unsigned char* GlbTexture(Model* m,int id,int* length,int* wrapS,int* wrapT){
 auto& t=m->data->textures[id];auto v=t.image->buffer_view;*length=(int)v->size;*wrapS=t.sampler?(int)t.sampler->wrap_s:10497;*wrapT=t.sampler?(int)t.sampler->wrap_t:10497;return cgltf_buffer_view_data(v);
}

API void GlbAnisotropy(Model* m,int material,float* strength,float* radians,int* map){
 const auto& s=m->data->materials[material];
 *strength=s.has_anisotropy?s.anisotropy.anisotropy_strength:0;
 *radians=s.has_anisotropy?s.anisotropy.anisotropy_rotation:0;
 auto texture=s.anisotropy.anisotropy_texture.texture;
 *map=texture?static_cast<int>(texture-m->data->textures):-1;
}

#include "CastGlb.inc"
