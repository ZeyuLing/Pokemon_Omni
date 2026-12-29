/* Standalone GBA verification cartridge. Input is a sequence of public views
 * made by arena/samples.cjs. SRAM stores elapsed ticks and each choice.
 * Nothing here is linked to the adventure ROM. */
#include "omni/battle_ai.h"
#include "omni/adventure.h"
#include "omni/memory.h"

extern const uint32_t corpus[];
static OmniAiView view;
static OmniAiDecision decision;
static uint8_t order[AI_PARTY];

#define REG16(a) (*(volatile uint16_t *)(a))
#define TIMER0 REG16(0x04000100)
#define TIMER1 REG16(0x04000104)
#define CNT0 REG16(0x04000102)
#define CNT1 REG16(0x04000106)

static void report(unsigned index, uint32_t value) {
    volatile uint8_t *save = (volatile uint8_t *)0x0e000000 + index*4;
    unsigned k;
    for (k=0;k<4;++k) save[k]=(uint8_t)(value>>(8*k));
}

static void start_timer(void) {
    CNT0 = CNT1 = 0;
    TIMER0 = TIMER1 = 0;
    CNT1 = 0x84;
    CNT0 = 0x80;
}
static uint32_t elapsed(void) {
    CNT0 = 0;
    return TIMER0 | ((uint32_t)TIMER1<<16);
}

/* Check all policy scores, probability weights and menu indices in order.
 * The checksum is outside the timed section. */
static unsigned signature(void) {
    unsigned i, j, value = decision.chosen*31u + decision.count;
    for (i = 0; i < decision.count; ++i) {
        const OmniAiPlan *p = decision.plans+i;
        value = value*31u + (unsigned)p->score;
        value = value*31u + p->weight;
        for (j = 0; j < (unsigned)view.width; ++j) value = value*31u + p->index[j];
    }
    return value;
}

static OmniPractice practice;
static OmniPracticeTurn result;
static int opening(void) {
    unsigned i, slot, seen = 0;
    practice.active = 1;
    practice.rng = 8817;
    for (i = 0; i < 2; ++i) {
        OmniPartner *p = practice.mons+i;
        const OmniStarter *s = &omni_starters[i];
        p->species = s->species;
        p->level = 5;
        memcpy(p->moves,s->moves,sizeof(p->moves));
        memcpy(p->pp,s->pp,sizeof(p->pp));
        p->hp = omni_partner_stat(p,0);
    }
    slot = practice.npc_slot = omni_practice_plan(&practice);
    if (slot > 1 || practice.rng != 8817) return 0;
    practice.mons[0].moves[1] = 39;
    if (omni_practice_plan(&practice) != slot) return 0;
    if (omni_practice_turn(&practice,0,&result)) return 0;
    for (i = 0; i < result.count; ++i) {
        const OmniPracticeAction *a = &result.actions[i];
        if (a->actor && a->move == practice.mons[1].moves[slot]) ++seen;
    }
    return seen == 1 && practice.turns == 1 && practice.seen_moves[0] == 33;
}

int main(void) {
    const uint32_t *p = corpus;
    unsigned n = *p++, i, j, failed = 0;
    volatile uint32_t *watermark = (volatile uint32_t *)0x03000100;
    const unsigned words = (0x7d00-0x100)/4;
    REG16(0x04000208) = 0;
    REG16(0x04000204) = 0x4317; /* WAITCNT: prefetch, WS0 3+1. */
    for (i=0;i<words;++i) watermark[i] = 0x313afe74;
    report(0,0);
    for (i=0;i<n;++i) {
        uint32_t seed=p[0], kind=p[1], expected=p[2], nodes=p[3], answer=0, ticks;
        uint32_t stamp = p[4];
        p += 5;
        if (kind == 3) {
            const uint16_t *meta = (const uint16_t *)p;
            const OmniAiParty *pool = (const OmniAiParty *)(p+2);
            start_timer();
            answer = (uint32_t)omni_ai_roster(pool,meta[0],meta[1],meta[2],seed);
            ticks = elapsed();
            p += 2+(meta[0]*sizeof(OmniAiParty)+3)/4;
        } else {
            memcpy(&view,p,sizeof(view));
            p += (sizeof(view)+3)/4;
            start_timer();
            if (kind == 2) {
                int ok = omni_ai_preview(&view,order);
                ticks = elapsed();
                if (!ok) ++failed;
                for (j=0;j<(unsigned)view.bring;++j) answer = 10*answer+order[j]+1;
            } else {
                int ok = omni_ai_choose(&view,seed,&decision);
                ticks = elapsed();
                if (!ok) ++failed;
                for (j=0;j<(unsigned)view.width;++j)
                    answer |= (uint32_t)decision.plans[decision.chosen].index[j]<<(8*j);
                if (nodes != decision.nodes || stamp != signature()) ++failed;
            }
        }
        if (expected != answer) ++failed;
        report(4+i*2,ticks);
        report(5+i*2,answer);
    }
    for (i=0;i<words && watermark[i]==0x313afe74;++i) {}
    report(1,n);
    report(2,failed);
    report(3,0x7f00-0x100-4*i);
    report(4+2*n,(unsigned)opening());
    for (i=0;i<words && watermark[i]==0x313afe74;++i) {}
    report(5+2*n,0x7f00-0x100-4*i);
    report(0,0x41494f4b);
    for (;;) {}
}
