// Pointwise readout for the calibrated v4 colour features. The fitter
// sends the scene's colour projection and the original BGR bytes.
// Process eight pixels in parallel with planar registers, no frame-size
// intermediate and no spatial interpolation across silhouettes.
#include <immintrin.h>
using byte = unsigned char;

// Compute the 23x23 second moments of [1,B,G,R,h0..h15,deltaBGR].
// Padding to 24 keeps all loads aligned. One row of a half frame fits
// in L2. Four vector accumulators reuse features between neighbouring pairs.
extern "C" __declspec(dllexport)
void keyMoments(const byte* src, const byte* ref, const double* basis, double* out) {
    constexpr int width=512, half=width/2, height=288;
    alignas(32) double row[half][24];
    for(int y=0;y<height;++y){
        for(int x=0;x<width;x+=half){
            double* m=out+((y/(height/2))*2+x/half)*23*23;
            for(int i=0;i<half;++i,src+=3,ref+=3){
                auto p=row[i];
                p[0]=1;
                for(int k=0;k<3;++k){
                    p[1+k]=src[k];
                    p[20+k]=ref[k]-src[k];
                }
                p[23]=0;
                auto b=_mm256_set1_pd(p[1]),g=_mm256_set1_pd(p[2]),r=_mm256_set1_pd(p[3]);
                for(int j=0;j<16;j+=4){
                    auto a=_mm256_loadu_pd(basis+j);
                    a=_mm256_fmadd_pd(b,_mm256_loadu_pd(basis+16+j),a);
                    a=_mm256_fmadd_pd(g,_mm256_loadu_pd(basis+32+j),a);
                    a=_mm256_fmadd_pd(r,_mm256_loadu_pd(basis+48+j),a);
                    _mm256_store_pd(p+4+j,_mm256_max_pd(a,_mm256_setzero_pd()));
                }
            }
            for(int k=0;k<24;k+=4){
                for(int j=k;j<24;j+=4){
                    __m256d a[4]={};
                    for(auto &p:row){
                        auto v=_mm256_load_pd(p+j);
                        for(int t=0;t<4;++t)
                            a[t]=_mm256_fmadd_pd(_mm256_set1_pd(p[k+t]),v,a[t]);
                    }
                    for(int t=0;t<4&&k+t<23;++t){
                        alignas(32) double v[4];
                        _mm256_store_pd(v,a[t]);
                        for(int u=0;u<4&&j+u<23;++u)
                            if(k+t<=j+u)m[(k+t)*23+j+u]+=v[u];
                    }
                }
            }
        }
    }
    for(int q=0;q<4;++q,out+=23*23){
        for(int j=0;j<23;++j)
            for(int k=j;k<23;++k)
                out[j*23+k]=out[k*23+j]=out[j*23+k]/(half*(height/2));
    }
}

static __m256 channel(const byte* src, int k) {
    return _mm256_setr_ps(src[k],src[k+3],src[k+6],src[k+9],
                          src[k+12],src[k+15],src[k+18],src[k+21]);
}

extern "C" __declspec(dllexport)
void applyShot(const byte* src, int count, const float* hidden,
               const float* readout, byte* dst) {
    // Python dispatches multiples of 8. hidden is [4,16], readout is
    // [20,3]: bias, BGR skip, then one row for each v4 rectifier.
    for(int i=0;i+8<=count;i+=8,src+=24,dst+=24){
        auto b=channel(src,0),g=channel(src,1),r=channel(src,2);
        __m256 y[3];
        for(int c=0;c<3;++c){
            auto a=_mm256_set1_ps(readout[c]);
            a=_mm256_fmadd_ps(b,_mm256_set1_ps(readout[c+3]),a);
            a=_mm256_fmadd_ps(g,_mm256_set1_ps(readout[c+6]),a);
            y[c]=_mm256_fmadd_ps(r,_mm256_set1_ps(readout[c+9]),a);
        }
        for(int j=0;j<16;++j){
            auto a=_mm256_set1_ps(hidden[j]);
            a=_mm256_fmadd_ps(b,_mm256_set1_ps(hidden[j+16]),a);
            a=_mm256_fmadd_ps(g,_mm256_set1_ps(hidden[j+32]),a);
            a=_mm256_max_ps(_mm256_fmadd_ps(r,_mm256_set1_ps(hidden[j+48]),a),
                            _mm256_setzero_ps());
            for(int c=0;c<3;++c)
                y[c]=_mm256_fmadd_ps(a,_mm256_set1_ps(readout[12+3*j+c]),y[c]);
        }
        alignas(32) int rgb[3][8];
        for(int c=0;c<3;++c){
            auto val=_mm256_min_ps(_mm256_max_ps(y[c],_mm256_setzero_ps()),_mm256_set1_ps(255));
            _mm256_store_si256((__m256i*)rgb[c],_mm256_cvtps_epi32(val));
        }
        for(int j=0;j<8;++j)
            for(int c=0;c<3;++c) dst[j*3+c]=(byte)rgb[c][j];
    }
}
