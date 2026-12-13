// Specialisation of v4's fixed 512x288 BGR8 proxy and reconstruction only.
// CPU AVX2. Keep the model's BGR order, 4x box filter and half-pixel centres.
#include <immintrin.h>
#include <cstdint>
#include <cstring>
using byte = unsigned char;
constexpr int W = 512, H = 288, stride = 3*W, row = stride/4;
#define EXPORT extern "C" __declspec(dllexport)

// Sum four source rows in 16-bit lanes, then the four same-colour taps.
// Each 48-byte span has four 12-byte groups. No overread at row ends.
EXPORT void reduce4(const byte* bgr, byte* proxy) {
    for (int y=0; y<H; y+=4) {
        for (int x=0; x<stride; x+=48) {
            __m256i sums[3] = {};
            for (int k=0;k<3;++k) {
                for(int j=0;j<4;++j)
                    sums[k]=_mm256_add_epi16(sums[k],_mm256_cvtepu8_epi16(
                        _mm_loadu_si128((const __m128i*)(bgr+(y+j)*stride+x+k*16))));
            }
            alignas(32) short r[48];
            for(int k=0;k<3;++k) _mm256_store_si256((__m256i*)(r+16*k),sums[k]);
            for(int k=0;k<4;++k) {
                auto p=r+12*k;
                auto a=_mm_loadu_si128((const __m128i*)p);
                auto b=_mm_loadu_si128((const __m128i*)(p+4));
                auto v=_mm_add_epi16(_mm_add_epi16(a,_mm_srli_si128(a,6)),
                       _mm_add_epi16(_mm_srli_si128(b,4),_mm_srli_si128(b,10)));
                // Round to nearest even, matching INTER_AREA at 4x.
                v=_mm_add_epi16(v,_mm_add_epi16(_mm_set1_epi16(7),
                    _mm_and_si128(_mm_srli_epi16(v,4),_mm_set1_epi16(1))));
                auto rgb=_mm_cvtsi128_si32(_mm_packus_epi16(_mm_srli_epi16(v,4),v));
                std::memcpy(proxy,&rgb,3);
                proxy+=3;
            }
        }
    }
}

static void expand(const float* p, float* dst) {
    // Left/right two pixels clamp to edge. Four output pixels share two
    // RGB inputs. Overlapping loads stay inside the 128-pixel source row.
    for (int c=0;c<6;++c) dst[c]=p[c%3];
    for (int i=0;i<127;++i) {
        auto pair=_mm256_castps128_ps256(_mm_loadu_ps(p+i*3));
        pair=_mm256_insertf128_ps(pair,_mm_loadu_ps(p+i*3+2),1);
        const __m256 a=_mm256_permutevar8x32_ps(pair,_mm256_setr_epi32(0,1,2,0,1,2,0,1));
        const __m256 b=_mm256_permutevar8x32_ps(pair,_mm256_setr_epi32(3,6,7,3,6,7,3,6));
        const __m256 t=_mm256_setr_ps(.125f,.125f,.125f,.375f,.375f,.375f,.625f,.625f);
        auto q=dst+6+i*12;
        // Match the local OpenCV IPP path: one rounded difference, then
        // one fused multiply-add. Separate taps can flip 8-bit ties.
        _mm256_storeu_ps(q,_mm256_fmadd_ps(_mm256_sub_ps(b,a),t,a));
        auto l=_mm256_permutevar8x32_ps(pair,_mm256_setr_epi32(2,0,1,2,0,0,0,0));
        auto h=_mm256_permutevar8x32_ps(pair,_mm256_setr_epi32(7,3,6,7,0,0,0,0));
        auto f=_mm_setr_ps(.625f,.875f,.875f,.875f);
        _mm_storeu_ps(q+8,_mm_fmadd_ps(_mm256_castps256_ps128(_mm256_sub_ps(h,l)),f,_mm256_castps256_ps128(l)));
    }
    for (int c=0;c<6;++c) dst[stride-6+c]=p[row-3+c%3];
}

static __m128 scaled(__m128 color, __m128 correction, double scale) {
    return _mm256_cvtpd_ps(_mm256_fmadd_pd(_mm256_cvtps_pd(color),
                           _mm256_set1_pd(scale),_mm256_cvtps_pd(correction)));
}

EXPORT void compose(const byte* src,const float* delta, double scale, byte* out) {
    // Two rows in L1 replace a full-size float image followed by addWeighted.
    alignas(32) float rows[2][stride];
    int done=-1;
    for (int y=0;y<H;++y) {
        int top=y<2?0:(y-2)/4, bottom=top==H/4-1?top:top+1;
        while (done<bottom) {
            ++done;
            expand(delta+row*done,rows[done%2]);
        }
        float t=(y<2 || bottom==top)?0.f:(((y-2)%4)+.5f)*.25f;
        for (int i=0;i<stride;i+=16) {
            __m128i bytes=_mm_loadu_si128((const __m128i*)(src+i));
            __m256i parts[2];
            for (int j=0;j<2;++j) {
                int pos=i+j*8;
                auto a=_mm256_load_ps(rows[top%2]+pos);
                auto b=_mm256_load_ps(rows[bottom%2]+pos);
                auto d=_mm256_fmadd_ps(_mm256_sub_ps(b,a),_mm256_set1_ps(t),a);
                auto c=_mm256_cvtepi32_ps(_mm256_cvtepu8_epi32(bytes));
                // addWeighted evaluates non-unit scale in double precision
                // before float rounding. Preserve it for the block model.
                auto sum=scale==1.0?_mm256_add_ps(c,d):_mm256_set_m128(
                    scaled(_mm256_extractf128_ps(c,1),_mm256_extractf128_ps(d,1),scale),
                    scaled(_mm256_castps256_ps128(c),_mm256_castps256_ps128(d),scale));
                parts[j]=_mm256_cvtps_epi32(sum);
                bytes=_mm_srli_si128(bytes,8);
            }
            auto words=_mm256_permute4x64_epi64(_mm256_packs_epi32(parts[0],parts[1]),0xd8);
            _mm_storeu_si128((__m128i*)(out+i),_mm_packus_epi16(_mm256_castsi256_si128(words),_mm256_extracti128_si256(words,1)));
        }
        src+=stride;
        out+=stride;
    }
}
