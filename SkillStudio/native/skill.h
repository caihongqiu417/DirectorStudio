#ifndef SKILLSTUDIO_RUNTIME_H
#define SKILLSTUDIO_RUNTIME_H

#if defined(_WIN32) && defined(SK_BUILD_DLL)
#define SK_API __declspec(dllexport)
#else
#define SK_API
#endif

#ifdef __cplusplus
extern "C" {
#endif

enum { SK_ABI = 1, SK_ENTITIES = 64, SK_SHOTS = 32, SK_TRAIL = 122 };
enum SkTarget { SK_ENEMY, SK_ALLY, SK_SELF, SK_GROUND };
enum SkOrder { SK_NEAREST, SK_FARTHEST, SK_CLUSTER };
enum SkPath { SK_LINE, SK_ARC, SK_HOME, SK_RETURN, SK_ORBIT, SK_SWEEP, SK_FIELD };
enum SkEffect { SK_FREEZE, SK_SLOW, SK_ROOT, SK_SILENCE, SK_HASTE, SK_NONE };
enum SkResult { SK_OK, SK_BAD_INPUT, SK_BAD_ENTITY };

/* Right handed, +Y up. Distances in metres and times in seconds.
   Entity 0 is the caster. Positions are the feet at the FIRST release.
   IDs are unique, nonnegative signed 32-bit integers. */
typedef struct SkPoint { double x, y, z; } SkPoint;
typedef struct SkEntity {
    int id, team, immune, reserved;
    SkPoint pos, velocity;
    double radius, height;
} SkEntity;
typedef struct SkCast {
    int target, order, path, effect, count, stacks;
    double release, interval, range, bend, lift, speed, radius, area, duration, trail;
    SkPoint origin, aim;
} SkCast;
typedef struct SkShot {
    int id, target, trail_count, ended;
    SkPoint pos;
    double progress;
    SkPoint trail[SK_TRAIL];
} SkShot;
typedef struct SkContact {
    int shot, target, immune, secondary;
    SkPoint pos;
    double time;
} SkContact;
typedef struct SkStatus {
    int target, effect, stacks, active;
    double start, end;
} SkStatus;
typedef struct SkMotion {
    SkPoint pos, velocity;
    double distance;
} SkMotion;
typedef struct SkFrame {
    int shot_count, contact_count, status_count, reserved;
    SkShot shots[SK_SHOTS];
    SkContact contacts[SK_SHOTS * (SK_ENTITIES + 1)];
    SkStatus statuses[SK_ENTITIES];
} SkFrame;

/* Caller owns all buffers. No allocation, engine dependencies or hidden history.
   time is relative to the beginning of the action, including windup.
   Only read entries below the returned counts. ended shots contain fading trails. */
SK_API int sk_abi(void);
SK_API int sk_sample(const SkCast *cast, const SkEntity *entities, int entity_count,
                     double time, SkFrame *out);
/* Optional extra output, one entry per entity in input order. */
SK_API int sk_sample_motion(const SkCast *cast, const SkEntity *entities, int entity_count,
                            double time, SkFrame *out, SkMotion *motion);
/* Optional array of world-space release sockets for shots [0, origin_count).
   Later shots use cast.origin translated by the caster's movement. */
SK_API int sk_sample_origins(const SkCast *cast, const SkEntity *entities, int entity_count,
                            double time, SkFrame *out, SkMotion *motion,
                            const SkPoint *origins, int origin_count);

#ifdef __cplusplus
}
#endif
#endif
