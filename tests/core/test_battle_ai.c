#include "omni/battle_ai.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static OmniAiView v;
static OmniAiDecision d;
static OmniAiMon *me = &v.side[0].mon[0], *foe = &v.side[1].mon[0];

static OmniAiMon fighter(int type, int speed) {
    OmniAiMon m;
    int i;
    memset(&m,0,sizeof(m));
    m.hp = m.max_hp = 300;
    m.species = 1;
    m.level = 100;
    m.types[0] = (int16_t)type;
    for (i=0; i<5; ++i) m.stats[i] = 200;
    m.stats[AI_SPE] = (int16_t)speed;
    m.flags = AI_FRESH;
    return m;
}

static OmniAiMove move(int type, int power, int priority) {
    OmniAiMove x;
    memset(&x,0,sizeof(x));
    x.id = 33;
    x.category = AI_PHYSICAL;
    x.type = (int16_t)type;
    x.power = (int16_t)power;
    x.accuracy = 100;
    x.priority = (int16_t)priority;
    x.pp = 10;
    return x;
}

static void setup(void) {
    memset(&v,0,sizeof(v));
    v.width = v.bring = 1;
    v.level = 2;
    v.gen = 9;
    v.side[0].remaining = v.side[1].remaining = 1;
    *me = fighter(AI_NORMAL,180);
    *foe = fighter(AI_NORMAL,220);
    me->moves[0] = move(AI_NORMAL,100,0);
    me->moves[1] = move(AI_NORMAL,40,1);
    foe->moves[0] = move(AI_NORMAL,100,0);
    v.menu[0].count = 2;
    v.menu[0].options[0] = (OmniAiOption){AI_MOVE,0,1,AI_BASE};
    v.menu[0].options[1] = (OmniAiOption){AI_MOVE,1,1,AI_BASE};
}

static int chosen(void) {
    OmniAiView copy = v;
    unsigned i, mass = 0;
    assert(omni_ai_choose(&v,15,&d));
    assert(!memcmp(&v,&copy,sizeof(v)));
    assert(d.count && d.count <= AI_BEAM && d.chosen < d.count);
    assert(d.nodes && d.nodes <= AI_BEAM*AI_REPLIES*2);
    for (i=0;i<d.count;++i) mass += d.plans[i].weight;
    assert(mass == d.total_weight && d.plans[d.chosen].weight);
    return d.plans[d.chosen].index[0];
}

static int hit(void) { return omni_ai_damage(&v,me,foe,&me->moves[0],0); }

static void mechanics(void) {
    int base, rain;
    setup();
    base = hit();
    assert(base >= 117 && base <= 121);
    me->item = 251; /* Silk Scarf */
    assert(hit() > base);
    me->item = 0;
    me->ability = 293; /* Supreme Overlord counts fallen allies, not empty slots */
    assert(hit() == base);
    me[1] = fighter(AI_GRASS,140);
    me[1].hp = 0;
    assert(hit() > base);
    me->ability = 0;
    me->item = 220; /* Choice Band */
    assert(hit() > base*14/10);
    me->status = AI_BRN;
    assert(hit() < base);
    me->ability = 62; /* Guts */
    assert(hit() > base*2);
    me->item = 0; me->ability = 0; me->status = 0;
    me->boost[AI_ATK] = 2;
    assert(hit() > 19*base/10);
    foe->ability = 109; /* Unaware */
    assert(hit() == base);
    foe->ability = 0;
    foe->item = 275; /* Focus Sash */
    me->boost[AI_ATK] = 6;
    assert(hit() == 299);
    setup();
    me->moves[0] = move(AI_WATER,90,0);
    base = hit();
    v.weather = AI_RAIN;
    rain = hit();
    assert(rain > base);
    v.weather = AI_SUN;
    assert(hit() < base);
    v.weather = AI_HARSH_SUN;
    assert(!hit());
    setup();
    me->moves[0] = move(AI_GROUND,110,0);
    foe->ability = 26;
    assert(!hit() && chosen() == 1);
    me->ability = 104;
    assert(hit() && chosen() == 0);
    foe->item = 541;
    assert(!hit());
    v.gravity = 1;
    assert(hit());
    setup();
    me->moves[0] = move(AI_ELECTRIC,100,0);
    foe->types[0] = AI_GROUND;
    assert(!hit());
    foe->tera = AI_WATER;
    assert(hit());
    foe->ability = 10;
    assert(!hit());
}

static void decisions(void) {
    setup();
    assert(chosen() == 0);
    me->hp = 35; foe->hp = 40;
    assert(chosen() == 1); /* priority KO before lethal damage */
    me->moves[1].pp = 0;
    assert(chosen() == 0 && d.count == 1);
    me->moves[0].pp = 0;
    assert(!omni_ai_choose(&v,0,&d));
    setup();
    me->moves[0].accuracy = 55;
    foe->hp = 36;
    assert(chosen() == 1);
    setup();
    me->types[0] = AI_WATER;
    foe->types[0] = AI_ELECTRIC;
    foe->moves[0] = move(AI_ELECTRIC,120,0);
    me[1] = fighter(AI_GROUND,300);
    me[1].moves[0] = move(AI_GROUND,100,0);
    v.side[0].remaining = 2;
    v.menu[0].options[2] = (OmniAiOption){AI_SWITCH,1,0,0};
    v.menu[0].count = 3;
    assert(chosen() == 2);
    v.forced = v.required_switches = 1;
    v.side[0].rocks = 1;
    me[1].hp = 1;
    me[2] = fighter(AI_NORMAL,100);
    me[2].moves[0] = move(AI_NORMAL,80,0);
    v.menu[0].options[3] = (OmniAiOption){AI_SWITCH,2,0,0};
    v.menu[0].count = 4;
    assert(chosen() == 3);
    setup();
    me->moves[1] = (OmniAiMove){.id=446,.pp=10,.type=AI_ROCK}; /* Stealth Rock */
    v.side[1].remaining = 6;
    foe->moves[0].power = 20;
    assert(chosen() == 1);
    v.side[1].rocks = 1;
    assert(chosen() == 0);
    setup();
    me->moves[1] = (OmniAiMove){.id=14,.pp=10,.self={2,0,0,0,0}};
    me->moves[0].power = 45;
    foe->moves[0].power = 20;
    v.side[1].remaining = 6;
    assert(chosen() == 1);
    me->boost[AI_ATK] = 6;
    assert(chosen() == 0);
}

static void doubles(void) {
    int i;
    setup();
    v.width = 2;
    me[1] = me[0];
    foe[1] = foe[0];
    me[2] = fighter(AI_FIRE,110);
    v.side[0].remaining = 3;
    for (i=0;i<2;++i) {
        v.menu[i].options[0] = (OmniAiOption){AI_SWITCH,2,0,0};
        v.menu[i].options[1] = (OmniAiOption){AI_PASS,0,0,0};
        v.menu[i].count = 2;
    }
    v.forced = v.required_switches = 1;
    chosen();
    assert(d.count == 2);
    for (i=0;i<d.count;++i) assert(d.plans[i].index[0] != d.plans[i].index[1]);
    v.forced = v.required_switches = 0;
    for (i=0;i<2;++i) {
        v.menu[i].options[0] = (OmniAiOption){AI_MOVE,0,1,AI_TERA};
        v.menu[i].options[1] = (OmniAiOption){AI_MOVE,0,2,AI_BASE};
        me[i].tera_type = AI_NORMAL;
    }
    chosen();
    for (i=0;i<d.count;++i) assert(d.plans[i].index[0] || d.plans[i].index[1]);
    me[0].moves[0].flags = AI_SPREAD|AI_HITS_ALLY;
    me[0].moves[0].type = AI_GROUND;
    me[0].moves[0].power = 160;
    me[1].types[0] = AI_ELECTRIC;
    me[1].hp = 60;
    me[1].moves[1] = (OmniAiMove){.pp=1,.id=182,.priority=4};
    v.menu[0].options[0] = (OmniAiOption){AI_MOVE,0,0,0};
    v.menu[0].count = 1;
    v.menu[1].options[0] = (OmniAiOption){AI_MOVE,0,1,0};
    v.menu[1].options[1] = (OmniAiOption){AI_MOVE,1,0,0};
    chosen();
    assert(d.plans[d.chosen].index[1] == 1);
    /* A heal aimed at an opponent must not borrow its partner's value. */
    setup();
    v.width = 2;
    me[1] = fighter(AI_WATER,110);
    me[1].hp = 15;
    foe[1] = *foe;
    foe[0].moves[0].power = foe[1].moves[0].power = 0;
    me->moves[0] = (OmniAiMove){.id=505,.pp=1,.type=AI_PSYCHIC};
    v.menu[0].options[0] = (OmniAiOption){AI_MOVE,0,1,AI_BASE};
    v.menu[0].options[1] = (OmniAiOption){AI_MOVE,0,-2,AI_BASE};
    v.menu[1].count = 1;
    v.menu[1].options[0] = (OmniAiOption){AI_PASS,0,0,AI_BASE};
    assert(chosen() == 1);
    me->moves[0] = (OmniAiMove){.id=86,.pp=5,.type=AI_ELECTRIC,.status=AI_PAR,.flags=AI_REFLECTABLE};
    assert(chosen() == 0);
}

static void series(void) {
    uint8_t order[AI_PARTY];
    int i;
    setup();
    v.width = 2;
    v.bring = 4;
    for (i=1; i<AI_PARTY; ++i) me[i] = *me;
    assert(omni_ai_preview(&v,order) == AI_PARTY);
    for (i=0; i<4; ++i) assert(order[i] == i);
    v.lost_roles = 3 | (12 << AI_PARTY);
    assert(omni_ai_preview(&v,order) == AI_PARTY);
    assert(order[0] == 2 && order[1] == 3 && order[2] == 0 && order[3] == 1);
    v.level = 1;
    assert(omni_ai_preview(&v,order) == AI_PARTY);
    for (i=0; i<4; ++i) assert(order[i] == i);
}

static void budget(void) {
    uint8_t order[AI_PARTY];
    int i, total = 0;
    setup();
    v.gen = 1;
    v.bring = 3;
    v.max_total_level = 155;
    for (i=0; i<AI_PARTY; ++i) {
        me[i] = fighter(AI_NORMAL,100);
        me[i].level = i < 4 ? 55 : 50;
    }
    assert(omni_ai_preview(&v,order) == AI_PARTY);
    for (i=0; i<v.bring; ++i) total += me[order[i]].level;
    assert(total == 155);
    v.max_total_level = 154;
    assert(!omni_ai_preview(&v,order));
}

int main(void) {
    setup();
    assert(!omni_ai_choose(NULL,0,&d));
    v.menu[0].count = AI_OPTIONS+1;
    assert(!omni_ai_choose(&v,0,&d));
    mechanics();
    decisions();
    doubles();
    series();
    budget();
    printf("PASS: AI tactics and legal plans. View %zu bytes. Decision %zu bytes.\n",sizeof(v),sizeof(d));
    return 0;
}
