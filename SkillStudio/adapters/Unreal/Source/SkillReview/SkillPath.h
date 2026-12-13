#pragma once
#include "skill.h"
#include <string_view>

// Enum values in project@1 are ASCII. Do not send a local pattern to the
// ordinary self-targeting flight path: that would apply control to the caster.
inline int SkillStudioPath(std::string_view Path,std::string_view Pattern)
{
    if(Pattern=="sweep")return SK_SWEEP;
    if(Pattern=="field")return SK_FIELD;
    if(!Pattern.empty()&&Pattern!="flight")return -1;
    if(Path=="line")return SK_LINE;
    if(Path=="arc")return SK_ARC;
    if(Path=="home")return SK_HOME;
    if(Path=="return")return SK_RETURN;
    if(Path=="orbit")return SK_ORBIT;
    return -1;
}
