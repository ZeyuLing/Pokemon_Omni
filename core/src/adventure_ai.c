#include "omni/adventure.h"
#include "omni/battle_ai.h"
#include "omni/memory.h"

/* Adapter for the opening's deliberately small battle engine. The choice is
 * cached BEFORE the input prompt. A voluntary switch must receive the same
 * queued attack as staying in. Use the same rounded HP bar as the display. */
static void public_stats(OmniAiMon *out, const OmniPartner *display, unsigned bar) {
    unsigned i;
    out->species = display->species;
    out->level = display->level;
    out->max_hp = omni_partner_stat(display,0);
    out->hp = (int16_t)((bar*out->max_hp + 47)/48);
    if (!out->hp) out->hp = 1;
    for (i=0; i<5; ++i) out->stats[i] = omni_partner_stat(display,(uint8_t)(i+1));
    /* Only matches implemented by action() are relevant in this battle. */
    switch (out->species) {
    case 1: out->types[0] = AI_GRASS; break;
    case 7: out->types[0] = AI_WATER; break;
    case 25: out->types[0] = AI_ELECTRIC; break;
    case 16: out->types[1] = AI_FLYING; /* fall through */
    case 19: out->types[0] = AI_NORMAL; break;
    }
}

static void fill_move(OmniAiMove *x, unsigned id, unsigned pp) {
    x->id = (int16_t)id;
    x->pp = (int16_t)pp;
    x->accuracy = 100;
    if (id == 45 || id == 39 || id == 81) {
        x->foe[id == 45 ? AI_ATK : id == 39 ? AI_DEF : AI_SPE] = -1;
        return;
    }
    x->category = id == 84 ? AI_SPECIAL : AI_PHYSICAL;
    x->power = id == 165 || id == 729 ? 50 : id == 40 ? 15 : 40;
    x->type = id == 84 || id == 729 ? AI_ELECTRIC : id == 165 ? AI_NONE : AI_NORMAL;
    if (id == 729) x->priority = 2;
    if (id == 84) { x->status = AI_PAR; x->chance = 10; }
}

static unsigned bar_width(const OmniPartner *m) {
    unsigned max = omni_partner_stat(m,0);
    return max ? m->hp*48/max : 0;
}

uint8_t omni_practice_plan(const OmniPractice *b) {
    OmniAiView v;
    OmniAiDecision d;
    OmniPartner display;
    OmniAiMon *mine = &v.side[0].mon[0], *foe = &v.side[1].mon[0];
    const OmniPartner *npc;
    unsigned i, n = 0;
    if (!b) return 4;
    npc = &b->mons[1];
    memset(&display,0,sizeof(display));
    display.species = b->mons[0].species;
    display.form = b->mons[0].form;
    display.level = b->mons[0].level;
    for (i=0; i<6; ++i) display.ivs[i] = 31;
    memset(&v,0,sizeof(v));
    v.gen = 9;
    v.width = v.bring = 1;
    v.level = 2;
    v.turn = (int16_t)(b->turns & 32767);
    v.side[0].remaining = b->opponent_count ? b->opponent_count - b->opponent_slot : 1;
    v.side[1].remaining = 1;
    public_stats(mine,npc,48);
    mine->hp = npc->hp;
    public_stats(foe,&display,bar_width(&b->mons[0]));
    for (i=0; i<2; ++i) {
        OmniAiMon *m = &v.side[i].mon[0];
        m->boost[AI_ATK] = b->attack[1-i];
        m->boost[AI_DEF] = b->defense[1-i];
        m->boost[AI_SPE] = b->speed[1-i];
        m->status = b->mons[1-i].status ? AI_PAR : AI_HEALTHY;
    }
    for (i=0; i<AI_MOVES; ++i) {
        if (npc->pp[i]) {
            fill_move(&mine->moves[i],npc->moves[i],npc->pp[i]);
            v.menu[0].options[n++] = (OmniAiOption){AI_MOVE,(int16_t)i,1,AI_BASE};
        }
        if (b->seen_moves[i]) {
            fill_move(&foe->moves[i],b->seen_moves[i],1);
            foe->known |= 1 << i;
        }
    }
    if (!foe->known) fill_move(&foe->moves[0],display.species == 25 ? 84 : 33,1);
    if (!n) return 4; /* action() resolves Struggle */
    if (n == 1) return (uint8_t)v.menu[0].options[0].slot;
    v.menu[0].count = (int16_t)n;
    if (!omni_ai_choose(&v,0x5249564cu ^ b->turns,&d)) return (uint8_t)v.menu[0].options[0].slot;
    return (uint8_t)v.menu[0].options[d.plans[d.chosen].index[0]].slot;
}
