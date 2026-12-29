#ifndef OMNI_AI_INTERNAL_H
#define OMNI_AI_INTERNAL_H

#include "omni/battle_ai.h"
#include "omni/memory.h"
#include "ai_ids.h"

typedef OmniAiMon Mon;
typedef OmniAiView View;
typedef OmniAiParty Party;
typedef OmniAiMove Move;
typedef OmniAiOption Option;

static inline int min_i(int a, int b) { return a < b ? a : b; }
static inline int max_i(int a, int b) { return a > b ? a : b; }
static inline int clamp(int x, int lo, int hi) { return min_i(max_i(x, lo), hi); }
static inline int percent(int n, int d) { return n * 100 / max_i(1, d); }
static inline int hp_pct(const Mon *m) {
    return m->hp > 0 ? max_i(1,percent(m->hp,m->max_hp)) : 0;
}
static inline int original_type(const Mon *m, int t) {
    return t && (m->types[0] == t || m->types[1] == t);
}
static inline int has_type(const Mon *m, int t) {
    return m->tera && m->tera != AI_STELLAR ? m->tera == t : original_type(m, t);
}
static inline int ability(const Mon *m) {
    return (m->flags & AI_ABILITY_SUPPRESSED) ? 0 : m->ability;
}
static inline int mold(int a) {
    return a == A_MOLDBREAKER || a == A_TURBOBLAZE || a == A_TERAVOLT;
}
static inline int choice(int item) {
    return item == I_CHOICEBAND || item == I_CHOICESPECS || item == I_CHOICESCARF;
}
static inline int grounded(const View *v, const Mon *m) {
    return v->gravity || (m->flags & AI_GROUNDED) ||
           (!has_type(m, AI_FLYING) && ability(m) != A_LEVITATE && m->item != I_AIRBALLOON);
}
static inline int sunny(int w) { return w == AI_SUN || w == AI_HARSH_SUN; }
static inline int rainy(int w) { return w == AI_RAIN || w == AI_HEAVY_RAIN; }
static inline int icy(int w) { return w == AI_HAIL || w == AI_SNOW; }
static inline int protect(int id) {
    return id == M_PROTECT || id == M_DETECT || id == M_KINGSSHIELD ||
           id == M_SPIKYSHIELD || id == M_BANEFULBUNKER || id == M_SILKTRAP ||
           id == M_OBSTRUCT || id == M_MAXGUARD;
}
static inline uint32_t mix(uint32_t x) {
    x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu;
    return x ^ (x >> 16);
}
static inline int stage_stat(int value, int stage) {
    stage = clamp(stage, -6, 6);
    return stage >= 0 ? value * (2 + stage) / 2 : value * 2 / (2 - stage);
}
static inline int stat(const Mon *m, int which) {
    return stage_stat(m->stats[which], m->boost[which]);
}
int ai_speed(const View *, const Mon *, int side);
int ai_priority(const View *, const Mon *, const Move *);
int ai_accuracy(const View *, const Mon *, const Mon *, const Move *);
int ai_type(const View *, const Mon *, const Move *);
int ai_modifier(const View *, const Mon *, const Mon *, int type, const Move *);
int ai_best_hit(const View *, const Mon *, const Mon *, unsigned side, int *priority);
int ai_hazards(const View *, const Mon *, int side);
#endif
