// Linear HDR pigments. The same material can render directly to the canvas
// or to the workbench's half-float target, where OutputPass performs ACES.
export const vertexShader=/* glsl */`
  attribute vec4 ink;
  attribute vec2 mode;
  varying vec2 st;
  varying vec4 paint;
  flat varying float kind;
  void main(){
    kind=mode.x;
    st=uv;
    paint=ink;
    vec4 view=modelViewMatrix*vec4(position,1.);
    if(kind>0.5 && kind<4.5){
      vec2 offset=(2.*st-1.)*mode.y;
      // Only the focal glint faces the viewer. The brush and its leaves are 3D.
      view.xy+=offset;
    }
    gl_Position=projectionMatrix*view;
  }`

export const fragmentShader=/* glsl */`
  varying vec2 st;
  varying vec4 paint;
  flat varying float kind;
  uniform vec3 base,tip,shadow;
  uniform float clock,energy,silk,gain,coverage;
  const float tau=6.2831853;
  float cell(vec2 p){
    p=fract(p*vec2(.1763,.2739));
    p+=dot(p,p.yx+19.87);
    return fract((p.x+p.y)*p.y);
  }
  float wash(vec2 p){
    vec2 a=floor(p), t=fract(p);
    t=t*t*(3.-2.*t);
    return mix(mix(cell(a),cell(a+vec2(1,0)),t.x),
               mix(cell(a+vec2(0,1)),cell(a+1.),t.x),t.y);
  }
  float square(float x){return x*x;}
  float line(float d,float w){
    float aa=clamp(fwidth(d)*.64,.0005,.07);
    return 1.-smoothstep(w-aa,w+aa,abs(d));
  }
  float sat(float x){return clamp(x,0.,1.);}
  // The lengthwise grain carries the flow. Across it the ink has a dark
  // pooling edge, a broken middle value, and a narrow rim of hot pigment.
  vec4 brush(){
    float u=st.x,v=st.y;
    float flow=u*4.-clock*1.85+paint.x;
    float curl=wash(vec2(flow,2.*v+paint.x))-.5;
    float s=v+.18*curl*(1.-v)+.034*sin(u*16.-clock*4.2)*(1.-v);
    float noise=wash(vec2(flow*1.6,s*12.));
    float fiber=wash(vec2(flow,s*35.+curl));
    float chips=.67*noise+.33*fiber;
    float cut=mix(.38,.18,silk)*(1.-chips)*(1.-s);
    float border=min(s-cut,.976-v+.055*curl);
    float aa=clamp(fwidth(v)*.65,.007,.23);
    float opacity=smoothstep(-aa,aa+.022,border);
    float loss=paint.w*1.44-.10;
    float granulation=.56*chips+.18*curl+.25*u+.24*v;
    float flakes=.24*chips+.38*cell(floor(vec2(u*17.,v*5.)))+.39*(1.-v)+.17*u;
    float remain=mix(granulation,flakes,silk)-loss;
    opacity*=smoothstep(-.055,.08,remain);
    float ridge=.824+.055*curl+.035*(noise-.5);
    float crest=line(v-ridge,.026+.025*noise);
    float seam=line(v-.933,.009);
    float thread=smoothstep(.64,.92,fiber)*smoothstep(.38,.74,noise);
    float washEdge=line(remain,.054);
    float body=smoothstep(.18,.87,s+.42*(chips-.5));
    float bands=.5+.5*sin(28.*s+6.*curl-u*6.);
    float fold=.28+.72*smoothstep(.23,.95,bands);
    float spec=pow(.5+.5*cos(u*17.-clock*5.4+2.*s+paint.x),5.);
    vec3 dye=mix(shadow*.18,base*(.35+.49*fold+.24*spec),body);
    dye=mix(dye,shadow*.32,line(s-.37-.11*noise,.043)*.63);
    float glints=.34*thread+.83*washEdge+.39*line(border,.016);
    float ornament;
    if(silk>.5){
      // Two woven rails and intermittent repeating lozenges.
      float q=abs(fract(u*12.-clock*.71)-.5);
      float brocade=line(.26*q+abs(s-.58)-.082,.009);
      ornament=.79*line(v-.21,.014)+.73*line(v-.264,.007)+.7*brocade;
      dye+=base*.22*fold;
    }else{
      float foam=line(s-.57+.14*curl+.081*sin(flow*3.3),.014)*smoothstep(.32,.64,chips);
      ornament=foam+.32*line(s-.64+.13*curl,.006);
      dye+=base*(thread*.47+.28*body);
      opacity*=.48+.52*smoothstep(.04,.8,v+chips*.26);
    }
    float gold=sat(paint.z+crest+seam+ornament+glints);
    vec3 color=mix(dye,tip*(.91+.34*spec),gold);
    color+=energy*((.21*base+tip*.98)*(crest*(.41+spec)+.61*glints+.24*seam)+
      .39*base*body*spec);
    return vec4(color,opacity);
  }
  vec4 light(vec2 q){
    float r=length(q);
    float aura=square(1.-smoothstep(.02,.98,r));
    vec3 c=mix(base,tip,paint.z);
    if(kind<1.5)return vec4(c*(1.+energy),sat(energy*.46)*aura);
    float a=paint.x;
    q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;
    vec2 b=abs(q);
    if(kind<2.5){
      float d=sqrt(b.x*1.72)+sqrt(b.y*1.12);
      float shine=1.-smoothstep(.86,1.,d);
      float streak=exp(-b.x*54.-b.y*3.)+exp(-b.y*70.-b.x*4.);
      return vec4(mix(c,vec3(1.),shine*.39)*(1.+energy*.93),sat(shine+streak+.27*aura));
    }
    // Celestial pearl and embroidered shuttle share a glint, not a silhouette.
    float outer=1.-smoothstep(.77,.80,r);
    float shadowD=length(q-vec2(.27,.17));
    float crescent=smoothstep(.641,.664,shadowD)*outer;
    float reflection=smoothstep(.2,.85,cos(35.*q.y+3.*sin(q.x*4.+clock)+clock*2.))*
                     smoothstep(.08,.57,-q.y)*outer;
    float rim=line(r-.785,.016);
    float diamond=b.x*1.54+b.y;
    if(kind>3.5){
      outer=1.-smoothstep(.86,.92,diamond);
      crescent=outer*smoothstep(.53,.65,diamond);
      rim=line(diamond-.68,.045);
      reflection=line(diamond-.31,.035);
    }
    vec3 dark=mix(shadow*.16,base*.7,sat(.42-q.y*.55+reflection*.37));
    float silver=sat(crescent*.81+rim+reflection*.67);
    return vec4(mix(dark,tip*(.94+.61*energy),silver),sat(outer*.84+silver+.16*aura));
  }
  vec4 inlay(vec2 p){
    float r=length(p),a=atan(p.x,p.y+.00001);
    float t=clock*.42+paint.x;
    float fan=mod(kind+1.,2.);
    float arc=1.3962634;
    float bounds=1.-smoothstep(.989,1.,r);
    bounds*=1.-fan*smoothstep(arc-.02,arc,abs(a));
    float pulse=paint.z;
    if(kind>6.5){
      // Preview is a fixed footprint. The fill advances inside the same edge.
      float fringe=line(r-.986,.009)+fan*line((abs(a)-arc+.009)*max(r,.08),.007);
      float current=line(r-.953*pulse,.008)*smoothstep(.0,.16,pulse);
      float dashes=step(.56,fract(a*24./tau+.27))*line(r-.932,.009);
      float edge=sat(fringe+.65*dashes);
      float fill=1.-smoothstep(.953*pulse,.953*pulse+.09,r);
      vec3 tone=mix(shadow*.23,base*.43,.29+.34*fill);
      tone=mix(tone,tip*.83,edge)+base*.43*current;
      return vec4(tone,bounds*sat(.26+.16*fill+.42*current+.74*edge));
    }
    float phase=a+t*.46;
    float fringe=exp(-square((r-.96)*17.));
    float stroke=line(r-.977,.009)+.48*line(r-.923,.003);
    float flank=fan*line((abs(a)-arc+.01)*max(r,.16),.006);
    float surf=wash(p*3.+vec2(t,-t));
    float front=exp(-square((r-pulse)*16.));
    float wiggle=.024*sin(4.*a-4.*t+4.*r)+.063*(surf-.5);
    float waves=pow(.5+.5*sin((r+wiggle)*35.-t*7.),4.);
    float stamp,glyph;
    if(silk<.5){
      // Eight phases with an offset circular cut, suspended in three currents.
      float cellAngle=fract(phase*8./tau+.5)-.5;
      vec2 moon=vec2(cellAngle*.57,r-.776);
      float disk=1.-smoothstep(.085,.094,length(moon));
      float cut=smoothstep(.070,.080,length(moon-vec2(.057*cos(phase),.024)));
      stamp=disk*cut+.75*line(length(moon)-.101,.004);
      float lobe=(a-t*.26+1.21*r)*3.;
      float spine=.48+.16*sin(lobe);
      glyph=line(r-spine,.012)+.54*line(r-spine+.046,.006);
      glyph+=.54*waves*smoothstep(.15,.58,r)*(1.-smoothstep(.58,.74,r));
    }else{
      float petals=cos((a+t*.21)*6.);
      float spine=.196+.52*pow(.5+.5*petals,.66);
      float second=.22+.42*pow(.5-.5*petals,.85);
      glyph=line(r-spine,.012)+.7*line(r-second,.008);
      glyph+=.68*line(r-spine+.055,.005)+.25*smoothstep(.1,.3,spine-r);
      float loop=abs(fract((a-t*.32)*12./tau)-.5);
      stamp=line(abs(r-.807)+.21*loop-.108,.012)+.64*line(abs(r-.807)+.21*loop-.066,.006);
    }
    float threads=line(r-.654,.004)+line(r-.892,.003);
    float mark=sat(stamp+glyph+threads*.62)*(1.-fan*.84);
    float focus=sat(stroke+flank+.66*front);
    vec3 color=mix(shadow*.18,base*(.27+.45*waves),surf*.59);
    color=mix(color,base*(1.21+.38*energy),focus);
    color=mix(color,tip*(1.+.4*energy),mark);
    color+=(front*.52+fringe*.32)*base*energy;
    float alpha=.49+.13*waves+.1*fringe;
    alpha=mix(alpha,.98,sat(mark+focus));
    alpha*=bounds*smoothstep(.0,.23,r);
    alpha*=1.-smoothstep(1.-paint.w,1.35-paint.w,r*.65+surf*.32);
    return vec4(color,alpha);
  }
  void main(){
    vec4 c;
    if(kind<.5)c=brush();
    else if(kind<4.5)c=light(st*2.-1.);
    else c=inlay(st*2.-1.);
    gl_FragColor=vec4(c.rgb*gain,c.a*paint.y*coverage);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
