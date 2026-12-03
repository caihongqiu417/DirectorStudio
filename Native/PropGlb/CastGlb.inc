/* 骨骼、形态键与动作只在演员入口取出。静态道具沿用烘入世界矩阵的网格。 */
static int NodeIndex(Model* model,const cgltf_node* node) {return node?int(node-model->data->nodes):-1;}
API int CastNodeCount(Model* m){return int(m->data->nodes_count);}
API const char* CastNode(Model* m,int i,int* parent,float* matrix,float* trs){
 auto n=&m->data->nodes[i];*parent=NodeIndex(m,n->parent);cgltf_node_transform_local(n,matrix);
 memcpy(trs,n->translation,12);memcpy(trs+3,n->rotation,16);memcpy(trs+7,n->scale,12);trs[10]=float(n->has_matrix);return n->name;
}
API int CastPartNode(Model* m,int i){return NodeIndex(m,m->parts[i].node);}
API int CastJointCount(Model* m,int i){auto skin=m->parts[i].node->skin;return skin?int(skin->joints_count):0;}
API int CastSkin(Model* m,int i,int* joints,float* inverseBind,int* skeleton){
 auto skin=m->parts[i].node->skin;*skeleton=NodeIndex(m,skin->skeleton);
 for(size_t j=0;j<skin->joints_count;j++)joints[j]=NodeIndex(m,skin->joints[j]);
 if(skin->inverse_bind_matrices)return cgltf_accessor_unpack_floats(skin->inverse_bind_matrices,inverseBind,skin->joints_count*16)==skin->joints_count*16;
 for(size_t j=0;j<skin->joints_count;j++)for(int k=0;k<16;k++)inverseBind[j*16+k]=k%5==0?1.f:0.f;
 return 1;
}
API int CastWeights(Model* m,int i,int set,int which,float* values,int length){
 auto p=m->parts[i].primitive;auto a=cgltf_find_accessor(p,which?cgltf_attribute_type_weights:cgltf_attribute_type_joints,set);
 if(!a)return 0;return cgltf_accessor_unpack_floats(a,values,length)==(size_t)length?1:-1;
}
API int CastMorphCount(Model* m,int i){return int(m->parts[i].primitive->targets_count);}
API const char* CastMorph(Model* m,int i,int target,float* weight){
 auto n=m->parts[i].node;auto mesh=n->mesh;
 *weight=size_t(target)<n->weights_count?n->weights[target]:size_t(target)<mesh->weights_count?mesh->weights[target]:0.f;
 return size_t(target)<mesh->target_names_count?mesh->target_names[target]:nullptr;
}
API int CastMorphDelta(Model* m,int i,int j,int field,float* values,int length){
 auto& t=m->parts[i].primitive->targets[j];const cgltf_attribute_type types[]={cgltf_attribute_type_position,cgltf_attribute_type_normal,cgltf_attribute_type_tangent};
 for(size_t k=0;k<t.attributes_count;k++)if(t.attributes[k].type==types[field])return cgltf_accessor_unpack_floats(t.attributes[k].data,values,length)==(size_t)length?1:-1;return 0;
}
API int CastAnimationCount(Model* m){return (int)m->data->animations_count;}
API const char* CastAnimation(Model* m,int i,int* count){auto& a=m->data->animations[i];*count=(int)a.channels_count;return a.name;}
API int CastChannel(Model* m,int a,int c,int* node,int* path,int* interpolation,int* keys,int* values){
 auto& ch=m->data->animations[a].channels[c];auto s=ch.sampler;*node=NodeIndex(m,ch.target_node);*path=(int)ch.target_path;*interpolation=(int)s->interpolation;
 size_t floats=cgltf_num_components(s->output->type)*s->output->count;if(!s->input->count||s->input->count>INT_MAX||floats>INT_MAX)return 0;
 *keys=int(s->input->count);*values=int(floats);return *node>=0 && *path>=1 && *path<=4;
}
API int CastChannelData(Model* m,int a,int c,float* keys,int count,float* data,int length){
 auto s=m->data->animations[a].channels[c].sampler;
 return cgltf_accessor_unpack_floats(s->input,keys,count)==size_t(count) && cgltf_accessor_unpack_floats(s->output,data,length)==size_t(length);
}
