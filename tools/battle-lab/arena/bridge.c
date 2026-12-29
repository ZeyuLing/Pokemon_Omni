/* Host-only Wasm ABI. The ROM calls the typed C API directly. */
#include "omni/battle_ai.h"

static OmniAiView view;
static OmniAiDecision decision;
static OmniAiParty pool[AI_ROSTERS];
static uint8_t order[AI_PARTY];

OmniAiView *ai_view(void) { return &view; }
unsigned ai_bytes(void) { return sizeof(view); }
unsigned ai_party_bytes(void) { return sizeof(OmniAiParty); }
OmniAiParty *ai_pool(void) { return pool; }
int ai_team(unsigned n, unsigned gen, unsigned width, uint32_t seed) {
    return omni_ai_roster(pool,n,gen,width,seed);
}
uint8_t *ai_preview(void) { return omni_ai_preview(&view,order) ? order : 0; }
int ai_decide(uint32_t seed) { return omni_ai_choose(&view,seed,&decision); }
unsigned ai_size(void) { return decision.count; }
unsigned ai_pick(void) { return decision.chosen; }
unsigned ai_nodes(void) { return decision.nodes; }
unsigned ai_weight(unsigned i) { return i < decision.count ? decision.plans[i].weight : 0; }
int ai_score(unsigned i) { return i < decision.count ? decision.plans[i].score : 0; }
int ai_index(unsigned i, unsigned j) {
    return i < decision.count && j < AI_WIDTH ? decision.plans[i].index[j] : -1;
}
int ai_damage(unsigned slot) {
    return slot < AI_MOVES ? omni_ai_damage(&view,&view.side[0].mon[0],&view.side[1].mon[0],
                                            &view.side[0].mon[0].moves[slot],0) : -1;
}
