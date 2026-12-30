#ifndef OMNI_BATTLE_AI_H
#define OMNI_BATTLE_AI_H

#include <stdint.h>

/* Owned by one player. No simulator, command buffer, callbacks or RNG pointers.
 * Only the observation adapter knows how to map a ruleset's menu to these
 * choices. Opposing stats/sets are estimates from public events, never a copy
 * of the opponent's request. The first width members are the field positions,
 * including empty slots. Move/item/ability IDs follow the battle data numbers. */
enum {
    AI_PARTY = 6, AI_MOVES = 4, AI_WIDTH = 3, AI_OPTIONS = 72,
    AI_BEAM = 14, AI_REPLIES = 8, AI_ROSTERS = 16
};
enum {
    AI_NONE, AI_NORMAL, AI_FIRE, AI_WATER, AI_ELECTRIC, AI_GRASS, AI_ICE,
    AI_FIGHTING, AI_POISON, AI_GROUND, AI_FLYING, AI_PSYCHIC, AI_BUG,
    AI_ROCK, AI_GHOST, AI_DRAGON, AI_DARK, AI_STEEL, AI_FAIRY, AI_STELLAR
};
enum { AI_ATK, AI_DEF, AI_SPA, AI_SPD, AI_SPE, AI_ACC, AI_EVA };
enum { AI_HEALTHY, AI_BRN, AI_PAR, AI_PSN, AI_TOX, AI_SLP, AI_FRZ };
enum { AI_CLEAR, AI_SUN, AI_RAIN, AI_SAND, AI_HAIL, AI_SNOW, AI_HARSH_SUN, AI_HEAVY_RAIN };
enum { AI_NO_TERRAIN, AI_GRASSY, AI_ELECTRIFIED, AI_PSYCHIC_FIELD, AI_MISTY };
enum { AI_PASS, AI_MOVE, AI_SWITCH, AI_REVIVE, AI_SHIFT };
enum { AI_BASE, AI_MEGA, AI_Z, AI_MAX, AI_TERA, AI_ULTRA, AI_BOND };
enum { AI_STATUS, AI_PHYSICAL, AI_SPECIAL };
enum {
    AI_CONTACT = 1, AI_SOUND = 2, AI_PUNCH = 4, AI_BITE = 8, AI_SLICING = 16,
    AI_BULLET = 32, AI_POWDER = 64, AI_REFLECTABLE = 128, AI_SPREAD = 256,
    AI_HITS_ALLY = 512, AI_PIVOT = 1024, AI_PHAZE = 2048, AI_BYPASS = 4096,
    AI_CHARGE = 8192, AI_RECHARGE = 16384
};
enum {
    AI_SUB = 1, AI_SEEDED = 2, AI_TAUNTED = 4, AI_CONFUSED = 8,
    AI_DYNAMAXED = 16, AI_FRESH = 32, AI_GUARDED = 64, AI_CHOICE_LOCK = 128,
    AI_GROUNDED = 256, AI_SASH_BROKEN = 512, AI_TRANSFORMED = 1024,
    AI_REVEALED_ABILITY = 2048, AI_ABILITY_SUPPRESSED = 4096, AI_EMPTY_ITEM = 8192, AI_STALLED = 16384
};
/* All fields in wire records are signed 16-bit integers. No variable-length
 * pointers or strings. Host bridge checks record sizes before copying. */
typedef struct {
    int16_t id, type, category, power, accuracy, priority, pp, flags;
    int16_t heal, drain, recoil, status, chance, hits;
    int16_t self[5], foe[5];
} OmniAiMove;
typedef struct {
    int16_t species, level, hp, max_hp, stats[5], types[2], ability, item;
    int16_t boost[7], status, flags, tera, tera_type, weight, last_move, known;
    int16_t alt_stats[5], alt_types[2], alt_ability;
    OmniAiMove moves[AI_MOVES];
} OmniAiMon;
typedef struct {
    int16_t rocks, spikes, toxic_spikes, web, reflect, light_screen, veil, tailwind;
    int16_t remaining, recent_switches;
    OmniAiMon mon[AI_PARTY];
} OmniAiParty;
typedef struct {
    int16_t kind, slot, target, mechanic; /* slot zero based, target +/- (position + 1) */
} OmniAiOption;
typedef struct {
    int16_t count;
    OmniAiOption options[AI_OPTIONS];
    OmniAiMove special[AI_MOVES]; /* Advertised Z or Max move variants */
} OmniAiMenu;
typedef struct {
    int16_t gen, width, weather, terrain, trick_room, gravity, turn, forced;
    int16_t required_switches, sleep_clause, level, bring; /* level: 0 basic, 1 hard, 2 expert */
    OmniAiParty side[2]; /* self, public opponent model */
    OmniAiMenu menu[AI_WIDTH];
    int16_t max_total_level; /* preview only, 0 for unrestricted */
    int16_t lost_roles; /* previous loss in this series: own leads in bits 0..5, reserves in 6..11 */
} OmniAiView;

typedef struct {
    uint8_t index[AI_WIDTH]; /* exact menu indices, including pass */
    int16_t score;
    uint16_t weight;
} OmniAiPlan;
typedef struct {
    OmniAiPlan plans[AI_BEAM];
    uint16_t count, chosen, nodes, total_weight;
} OmniAiDecision;

/* No heap or global state. Decision includes all retained plans, their integer
 * probability mass, and the sampled plan. seed belongs only to this policy.
 * Returns 0 for a malformed or empty menu. Never invent a legal action. */
int omni_ai_choose(const OmniAiView *view, uint32_t seed, OmniAiDecision *out);
int omni_ai_preview(const OmniAiView *view, uint8_t order[AI_PARTY]);
/* Each input is a legal, complete set of builds (including held items) approved
 * for this trainer/ruleset. Team selection has no opponent input. */
int omni_ai_roster(const OmniAiParty *library, unsigned count, unsigned gen,
                   unsigned width, uint32_t seed);
int omni_ai_effectiveness(unsigned gen, unsigned type, unsigned target); /* 4 = neutral */
int omni_ai_damage(const OmniAiView *view, const OmniAiMon *user, const OmniAiMon *target,
                   const OmniAiMove *move, unsigned side); /* estimated HP at mean roll */
#endif
