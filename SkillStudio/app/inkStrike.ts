// The strike uses Batch's linear inkPalette and normal alpha blending. Curl the
// fibres in stroke space so they move with the sweep, even on a reversed seek.
export const inkStrike=/* glsl */`
  float scatterInk(vec2 p){
    vec3 h=fract(p.xyx*vec3(.173,.237,.191));
    h+=dot(h,h.zyx+27.73);
    return fract(h.y*(h.z+h.x));
  }
  float grainInk(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(scatterInk(i),scatterInk(i+vec2(1.,0.)),f.x),
               mix(scatterInk(i+vec2(0.,1.)),scatterInk(i+1.),f.x),f.y);
  }
  float edgeInk(float d,float w){
    float aa=max(.001,fwidth(d)*.66);
    return (1.-smoothstep(max(0.,w-aa),w+aa,abs(d)))*min(1.,w/aa);
  }
  vec4 darkStroke(){
    float u=vUv.x,v=vUv.y;
    float travel=u*6.-time*2.5+vInk.y*3.;
    float bend=.037*sin(2.1*travel+4.*v)+.015*sin(4.*travel+9.*v);
    float p=v+bend*(1.-v);
    float wet=grainInk(vec2(1.6*travel,p*11.));
    float fibre=grainInk(vec2(.83*travel,p*37.+wet));
    float grain=.57*wet+.43*fibre;
    // The inner edge splits into dry brush marks. Preserve an unbroken
    // ridge through the belly of the stroke until the trailing edge dries.
    float rag=.018+(.44-.27*u)*(1.-grain);
    float border=min(p-rag,.99-v-.031*(1.-wet));
    float split=abs(p-.334-.063*sin(travel))-.038*(1.-u);
    border=min(border,max(split,grain-.52));
    float dry=(1.-clamp(vInk.w,0.,1.))*.92;
    border=min(border,grain*.68+.29*p+.26*u-dry);
    float aa=clamp(fwidth(p)*.63,.006,.16);
    float coverage=smoothstep(-aa,aa,border)*smoothstep(0.,.84,vInk.w);
    vec3 violet=vec3(.006,.0022,.018);
    vec3 pigment=mix(violet,tint,.32)*(.48+.62*grain+.40*p);
    pigment+=vec3(.009,.003,.022)*smoothstep(.54,.91,p)*wet;
    float rim=edgeInk(p-.92-.034*(wet-.5),.018);
    float strand=edgeInk(p-.62+.057*sin(travel),.009)*smoothstep(.37,.78,fibre);
    float nick=edgeInk(p-rag-.043,.013)*smoothstep(.46,.81,wet);
    vec3 enamel=mix(vec3(.29,.08,.57),accent,.68);
    float gleam=(rim*(.53+.47*grain)+.63*strand+.41*nick)*(.76+.15*glow);
    return vec4(mix(pigment,enamel,min(.95,gleam)),coverage);
  }
`
