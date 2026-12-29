#include "ai_internal.h"

/* Simultaneous, bounded search. Each side has a beam of JOINT plans. A matrix
 * entry resolves both plans and projects a following exchange. The opponent
 * never sees our sampled row (and we never get its real column). */
typedef struct {
    int16_t damage, secondary;
    uint8_t accuracy;
} Hit;
typedef struct {
    Option option;
    const Move *move;
    int16_t prior, tempo;
    uint8_t index;
    Hit hit[AI_WIDTH];
} Action;
typedef struct {
    Action list[AI_BEAM];
    int count;
} Choices;
typedef struct {
    int score;
    uint8_t index[AI_WIDTH];
} Line;
typedef struct {
    Line plan[AI_BEAM];
    int count;
} Beam;
typedef struct {
    int16_t best, priority, speed, quick, quick_priority, category;
    uint8_t ready;
} Threat;
typedef struct {
    const View *v;
    Mon form[AI_WIDTH][2]; /* two alternative modes per active, e.g. Mega and Tera */
    int form_kind[AI_WIDTH][2];
    Choices choices[2][AI_WIDTH];
    Beam beam[2];
    Threat threat[2][AI_PARTY][AI_PARTY];
    int16_t value[AI_BEAM][AI_REPLIES];
    /* Per-decision cache for attacks against redirected targets and switches.
     * Full tags avoid false hits. Pure memoization, never reused across views. */
    struct {
        const Action *action;
        const Mon *target;
        Hit hit;
    } cache[48];
} Search;

static int first(const View *v, int p, int speed, int q, int other) {
    if (p != q) return p > q ? 1 : -1;
    if (speed == other) return 0;
    return (speed > other) != !!v->trick_room ? 1 : -1;
}

static const Mon *form(Search *s, int actor, int mech) {
    const Mon *old = &s->v->side[0].mon[actor];
    int i = mech == AI_TERA || mech == AI_MAX;
    Mon *m = &s->form[actor][i];
    if (!mech || mech == AI_Z) return old;
    if (s->form_kind[actor][i] == mech) return m;
    s->form_kind[actor][i] = mech;
    *m = *old;
    if (mech == AI_TERA) m->tera = m->tera_type;
    else if (mech == AI_MAX) {
        if (m->max_hp > 1) { m->max_hp *= 2; m->hp *= 2; }
        m->flags |= AI_DYNAMAXED;
    } else if (m->alt_stats[0]) {
        memcpy(m->stats,m->alt_stats,sizeof(m->stats));
        memcpy(m->types,m->alt_types,sizeof(m->types));
        m->ability = m->alt_ability;
    }
    return m;
}

static int inflict(const View *v, const Mon *m, const Mon *t, int status, int side) {
    int b = mold(ability(m)) ? 0 : ability(t);
    if (!status || t->status || t->item == I_LUMBERRY || b == A_PURIFYINGSALT ||
        (v->terrain == AI_MISTY && grounded(v,t))) return 0;
    if (b == A_GUTS && status != AI_SLP && status != AI_FRZ) return -25;
    switch (status) {
    case AI_SLP: {
        int i;
        if ((v->terrain == AI_ELECTRIFIED && grounded(v,t)) || b == A_INSOMNIA || b == A_VITALSPIRIT) return 0;
        if (v->sleep_clause)
            for (i = 0; i < AI_PARTY; ++i)
                if (v->side[!side].mon[i].status == AI_SLP && v->side[!side].mon[i].hp) return 0;
        return v->gen == 1 ? 170 : 125;
    }
    case AI_FRZ: return has_type(t,AI_ICE) || sunny(v->weather) ? 0 : 145;
    case AI_PAR:
        if ((v->gen >= 6 && has_type(t,AI_ELECTRIC)) || b == A_LIMBER) return 0;
        return ai_speed(v,m,side) < ai_speed(v,t,!side) && !v->trick_room ? 92 : 52;
    case AI_BRN:
        if (has_type(t,AI_FIRE) || b == A_WATERVEIL) return 0;
        return (t->stats[AI_ATK] >= t->stats[AI_SPA] ? 81 : 35) + (v->gen <= 6 ? 12 : 0);
    case AI_PSN: case AI_TOX:
        if (has_type(t,AI_STEEL) || has_type(t,AI_POISON) || b == A_IMMUNITY || b == A_MAGICGUARD) return 0;
        if (b == A_POISONHEAL) return -35;
        return status == AI_TOX ? 64 : 38;
    default: return 0;
    }
}

static int stage_value(const Mon *m, const Mon *other, const int16_t *delta) {
    int i, score = 0, physical = 0, special = 0;
    int a = ability(m);
    for (i = 0; i < AI_MOVES; ++i) {
        if (m->moves[i].category == AI_PHYSICAL && m->moves[i].pp) physical = 1;
        if (m->moves[i].category == AI_SPECIAL && m->moves[i].pp) special = 1;
    }
    for (i = 0; i < 5; ++i) {
        int d = delta[i] * (a == A_SIMPLE ? 2 : a == A_CONTRARY ? -1 : 1);
        int weight;
        if (!d) continue;
        d = clamp(m->boost[i]+d,-6,6) - m->boost[i];
        if (i == AI_ATK) weight = physical ? 43 : 0;
        else if (i == AI_SPA) weight = special ? 43 : 0;
        else if (i == AI_SPE) weight = stat(m,i) <= stat(other,i) ? 36 : 10;
        else weight = (other->stats[AI_ATK] >= other->stats[AI_SPA]) == (i == AI_DEF) ? 28 : 9;
        if (m->boost[i] >= 2 && d > 0) weight /= 2;
        score += weight * d;
    }
    return score;
}

static int hazards(const Party *p) {
    return p->rocks * 28 + p->spikes * 15 + p->toxic_spikes * 12 + p->web * 17;
}

static int random_target(int id) {
    return id == M_OUTRAGE || id == M_THRASH || id == M_PETALDANCE || id == M_STRUGGLE;
}

static int utility(const View *v, const Mon *m, const Mon *t, const Move *x, int side) {
    const Party *us = &v->side[side], *them = &v->side[!side];
    int a = ability(m), b = ability(t), score = 0, id = x->id;
    int future = max_i(0,them->remaining-v->width);
    int hp = hp_pct(m), i, stacks = 0, heal = x->heal;
    if (!x->category && (x->flags & AI_REFLECTABLE) && b == A_MAGICBOUNCE && !mold(a)) return -140;
    if (protect(id)) {
        int chip = t->status == AI_TOX || t->status == AI_BRN || t->status == AI_PSN || (t->flags & AI_SEEDED);
        if (m->flags & AI_GUARDED) return -145;
        if (v->width == 1 && !chip && a != A_SPEEDBOOST && !(t->flags & AI_DYNAMAXED)) return -94;
        return v->width > 1 ? 7 : -10;
    }
    if (random_target(id) && id != M_STRUGGLE) {
        score -= 12*min_i(3,future);
        if (v->width > 1) score -= 28;
    }
    if (x->id == M_FAKEOUT && (m->flags & AI_FRESH) && b != A_INNERFOCUS &&
        !(t->flags & AI_DYNAMAXED) && t->item != I_COVERTCLOAK) score += 58;
    if (x->flags & AI_PIVOT) score += us->remaining > v->width ? 37 : 0;
    if (x->flags & AI_PHAZE) {
        for (i = 0; i < 5; ++i) stacks += max_i(t->boost[i],0);
        if (future) score += stacks * 35 + hazards(them) / 2;
        if (!x->category && (!future || (!stacks && !hazards(them)))) score -= 45;
    }
    switch (id) {
    case M_CEASELESSEDGE: if (them->spikes < 3) score += 14*future; break;
    case M_STONEAXE: if (!them->rocks) score += 20*future; break;
    case M_SALTCURE: score += has_type(t,AI_STEEL) || has_type(t,AI_WATER) ? 70 : 39; break;
    case M_STEALTHROCK: return them->rocks ? -90 : min_i(128,future * 28);
    case M_SPIKES: return them->spikes >= (v->gen == 2 ? 1 : 3) ? -90 : future * (them->spikes ? 11 : 19);
    case M_TOXICSPIKES: return them->toxic_spikes >= 2 ? -90 : future * (them->toxic_spikes ? 6 : 14);
    case M_STICKYWEB: return them->web ? -90 : future * 20;
    case M_RAPIDSPIN: case M_MORTALSPIN: score += hazards(us) * max_i(0,us->remaining-1) / 2; break;
    case M_DEFOG: return (v->gen >= 6 ? hazards(us) * 3 : 0) - hazards(them) * 2 + 50 * !!(them->veil || them->reflect || them->light_screen);
    case M_COURTCHANGE: return (hazards(us) - hazards(them)) * 4;
    case M_TAILWIND: return us->tailwind ? -75 : v->width > 1 ? 120 : 48;
    case M_TRICKROOM: return (ai_speed(v,m,side) < ai_speed(v,t,!side)) != !!v->trick_room ? 75 * v->width : -100;
    case M_REFLECT: case M_LIGHTSCREEN: {
        int phys = id == M_REFLECT;
        if (us->veil || (phys ? us->reflect : us->light_screen)) return -80;
        return ((t->stats[AI_ATK] >= t->stats[AI_SPA]) == phys ? 75 : 38) + (m->item == I_LIGHTCLAY ? 15 : 0);
    }
    case M_AURORAVEIL: return !us->veil && icy(v->weather) ? 135 : -70;
    case M_RAINDANCE: case M_SUNNYDAY: case M_SANDSTORM: case M_HAIL: case M_SNOWSCAPE: {
        int w = id == M_RAINDANCE ? AI_RAIN : id == M_SUNNYDAY ? AI_SUN : id == M_SANDSTORM ? AI_SAND :
                id == M_HAIL ? AI_HAIL : AI_SNOW;
        if (v->weather == w) return -90;
        score = 16;
        for (i = 0; i < AI_PARTY; ++i) {
            const Mon *mate = &us->mon[i];
            int ab = ability(mate);
            if (!mate->hp) continue;
            if ((rainy(w) && ab == A_SWIFTSWIM) || (sunny(w) && ab == A_CHLOROPHYLL) ||
                (w == AI_SAND && ab == A_SANDRUSH) || (icy(w) && ab == A_SLUSHRUSH)) score += 42;
            if ((rainy(w) && has_type(mate,AI_WATER)) || (sunny(w) && has_type(mate,AI_FIRE))) score += 12;
        }
        return score;
    }
    case M_LEECHSEED: return (t->flags & (AI_SUB | AI_SEEDED)) || has_type(t,AI_GRASS) || b == A_MAGICGUARD ? -70 : 82;
    case M_BELLYDRUM: return hp <= 50 || m->boost[AI_ATK] == 6 ? -100 : (m->item == I_SITRUSBERRY ? 146 : 95);
    case M_SUBSTITUTE: return hp <= 25 || (m->flags & AI_SUB) ? -90 : 38 + (a == A_POISONHEAL ? 24 : 0);
    case M_SLEEPTALK: return m->status == AI_SLP ? 135 : -100;
    case M_REST: return hp > 80 ? -50 : (100-hp)*2 - (m->item == I_LUMBERRY ? 0 : 65);
    case M_WISH: heal = 50; break;
    case M_YAWN: return inflict(v,m,t,AI_SLP,side) / 2;
    case M_TAUNT: return t->flags & AI_TAUNTED ? -80 : t->last_move && !t->moves[0].category ? 76 : 28;
    case M_ENCORE: case M_DISABLE: return !t->last_move ? -90 : 46;
    case M_TRICK: case M_SWITCHEROO: return choice(m->item) && !choice(t->item) ? 48 : -40;
    case M_HAZE: case M_CLEARSMOG:
        for (i = 0; i < 5; ++i) score += (t->boost[i] - (id == M_HAZE ? m->boost[i] : 0)) * 34;
        break;
    case M_FOLLOWME: case M_RAGEPOWDER: case M_HELPINGHAND: return v->width == 1 ? -90 : 38;
    case M_QUICKGUARD: case M_WIDEGUARD: return v->width == 1 ? -90 : 18;
    case M_DESTINYBOND: return hp < 36 && m->last_move != id ? 84 : -30;
    case M_KNOCKOFF: if (!(t->flags & AI_EMPTY_ITEM)) score += t->item ? 35 : 20; break;
    }
    if (heal) score += min_i(100-hp,heal)*2 - (hp >= 88 ? 32 : 4);
    if (x->flags & AI_RECHARGE) score -= 70;
    if ((x->flags & AI_CHARGE) && m->item != I_POWERHERB &&
        !((id == M_SOLARBEAM || id == M_SOLARBLADE) && sunny(v->weather))) score -= 100;
    if (x->category == AI_STATUS && choice(m->item)) score -= 42;
    if (x->self[0] || x->self[1] || x->self[2] || x->self[3] || x->self[4]) {
        int gain = stage_value(m,t,x->self);
        if (gain < 0 && (m->item == I_WHITEHERB || us->remaining > 1)) gain /= 3;
        if (gain > 0 && !x->category) {
            if (b == A_UNAWARE && !mold(a)) gain /= 4;
            if (hp < 40) gain /= 2;
            gain += min_i(future,3)*9;
        }
        score += gain;
    }
    return score;
}

static Hit project(const View *v, const Mon *m, const Mon *t, const Move *x, int side) {
    Hit h = {0,0,100};
    int b = mold(ability(m)) ? 0 : ability(t), sec = 0;
    int chance = x->category ? x->chance : 100;
    int sub = (t->flags & AI_SUB) && ability(m) != A_INFILTRATOR && !(v->gen >= 6 && (x->flags & AI_SOUND));
    if (!t->hp) return h;
    h.accuracy = (uint8_t)ai_accuracy(v,m,t,x);
    if (x->category) {
        int dmg = omni_ai_damage(v,m,t,x,side);
        if (!dmg) return h;
        h.damage = (int16_t)min_i(300,percent(dmg,t->max_hp));
        if (dmg && !h.damage) h.damage = 1;
        if (sub) {
            h.damage = (int16_t)min_i(25,h.damage);
            return h;
        }
        if (ability(m) == A_SHEERFORCE || t->item == I_COVERTCLOAK) chance = 0;
        if (ability(m) == A_SERENEGRACE) chance = min_i(100,chance*2);
    } else if (sub || b == A_GOODASGOLD || (b == A_MAGICBOUNCE && (x->flags & AI_REFLECTABLE)) ||
               (x->id == M_THUNDERWAVE && !ai_modifier(v,m,t,x->type,x)) ||
               (v->gen >= 7 && ability(m) == A_PRANKSTER && has_type(t,AI_DARK)) ||
               ((x->flags & AI_POWDER) && ((v->gen >= 6 && has_type(t,AI_GRASS)) || t->item == I_SAFETYGOGGLES || b == A_OVERCOAT))) {
        return h;
    }
    if (chance) {
        sec = inflict(v,m,t,x->status,side);
        if (b != A_CLEARBODY && t->item != I_CLEARAMULET &&
            (x->foe[0] || x->foe[1] || x->foe[2] || x->foe[3] || x->foe[4])) {
            sec -= stage_value(t,m,x->foe);
            if (b == A_DEFIANT || b == A_COMPETITIVE) sec -= 95;
        }
        h.secondary = (int16_t)(sec * chance / 100);
    }
    return h;
}

static Threat *threat(Search *s, int side, int user, int target) {
    Threat *r = &s->threat[side][user][target];
    if (!r->ready) {
        const Mon *m = &s->v->side[side].mon[user], *t = &s->v->side[!side].mon[target];
        int i;
        for (i = 0; i < AI_MOVES; ++i) {
            const Move *x = &m->moves[i];
            int dmg, p;
            if (!x->pp || !x->category || ((m->flags & AI_CHOICE_LOCK) && x->id != m->last_move)) continue;
            if (x->id == M_FAKEOUT || x->id == M_FIRSTIMPRESSION) continue;
            dmg = min_i(200,percent(omni_ai_damage(s->v,m,t,x,side),t->max_hp));
            if (!dmg) continue;
            dmg = dmg * ai_accuracy(s->v,m,t,x)/100;
            if (x->flags & (AI_CHARGE|AI_RECHARGE)) dmg /= 2;
            if (x->id == M_EXPLOSION || x->id == M_SELFDESTRUCT) dmg /= 3;
            p = ai_priority(s->v,m,x);
            if (dmg > r->best) {
                r->best = (int16_t)dmg;
                r->category = x->category;
                r->priority = (int16_t)p;
            }
            if (p > 0 && dmg > r->quick) {
                r->quick = (int16_t)dmg;
                r->quick_priority = (int16_t)p;
            }
        }
        r->speed = (int16_t)min_i(30000,ai_speed(s->v,m,side));
        r->ready = 1;
    }
    return r;
}

/* Value of the next exchange after both actions. For a forced replacement
 * evaluate the incoming monster without charging it a free opposing attack. */
static int exchange(Search *s, int us, int foe, int hp, int enemy_hp) {
    const Threat *u = threat(s,0,us,foe), *e = threat(s,1,foe,us);
    int order = first(s->v,u->priority,u->speed,e->priority,e->speed);
    int a = min_i(enemy_hp,u->best), b = min_i(hp,e->best);
    int ko = u->best >= enemy_hp, dies = e->best >= hp;
    if (ko && order > 0) return 86 + a / 3;
    if (dies && order < 0) return -86 - b / 3;
    return (a-b)*2/3 + (ko-dies)*44 + order*12;
}

static int entry_score(Search *s, int side, int slot) {
    const View *v = s->v;
    const Mon *m = &v->side[side].mon[slot];
    int i, loss = percent(ai_hazards(v,m,side),m->max_hp), score = -2*loss;
    if (loss >= hp_pct(m)) return -240;
    if (ability(m) == A_INTIMIDATE) score += v->width*15;
    if (v->side[side].web && grounded(v,m) && m->item != I_HEAVYDUTYBOOTS) score -= 22;
    for (i = 0; i < v->width; ++i) {
        const Mon *t = &v->side[!side].mon[i];
        if (!t->hp) continue;
        score += (side ? -exchange(s,i,slot,hp_pct(t),hp_pct(m)-loss) :
                          exchange(s,slot,i,hp_pct(m)-loss,hp_pct(t))) / v->width;
    }
    return score;
}

static int attack_score(Hit h, int hp) {
    int bonus = h.damage >= hp ? 120 : h.damage * 108 >= hp*100 ? 45 : 0;
    if (!hp) return 0;
    return (min_i(hp,h.damage) * 2 + bonus + h.secondary) * h.accuracy / 100;
}

static int adjacent(int width, int actor, int target) {
    int d = width - 1 - target - actor;
    return d >= -1 && d <= 1;
}
static int affected(const Move *x, int width, int actor, int loc, int target) {
    if ((x->flags & AI_SPREAD) || random_target(x->id)) return adjacent(width,actor,target);
    return loc > 0 ? loc == target+1 : loc == 0 && !target;
}

static int valid_option(const View *v, int actor, const Option *o) {
    const Mon *m = &v->side[0].mon[actor];
    if (o->mechanic < 0 || o->mechanic > AI_BOND || o->target < -v->width || o->target > v->width) return 0;
    if (o->kind == AI_MOVE)
        return !v->forced && m->hp && o->slot >= 0 && o->slot < AI_MOVES && m->moves[o->slot].pp > 0;
    if (o->mechanic) return 0;
    if (o->kind == AI_PASS) return 1;
    if (o->kind == AI_SHIFT) return !v->forced && v->width == 3 && actor != 1;
    if (o->slot < 0 || o->slot >= AI_PARTY || !v->side[0].mon[o->slot].species) return 0;
    if (o->kind == AI_REVIVE) return v->forced && !v->side[0].mon[o->slot].hp;
    return o->kind == AI_SWITCH && o->slot >= v->width && v->side[0].mon[o->slot].hp;
}

static int ally_heal(int id) {
    return id == M_POLLENPUFF || id == M_HEALPULSE || id == M_FLORALHEALING;
}

static void propose(Search *s, int side, int actor, Option o, int index) {
    const View *v = s->v;
    const Mon *m = side ? &v->side[1].mon[actor] : form(s,actor,o.mechanic);
    Choices *c = &s->choices[side][actor];
    Action a;
    int j, rank = 0, cap = side ? AI_REPLIES : AI_BEAM;
    memset(&a,0,sizeof(a));
    a.option = o;
    a.index = (uint8_t)index;
    if (o.kind == AI_MOVE) {
        const Move *x = &m->moves[o.slot];
        const Mon *opp = v->side[!side].mon, *t = &opp[o.target > 0 ? o.target-1 : 0];
        if (!side && (o.mechanic == AI_Z || o.mechanic == AI_MAX) && v->menu[actor].special[o.slot].id)
            x = &v->menu[actor].special[o.slot];
        a.move = x;
        a.tempo = (int16_t)utility(v,m,t,x,side);
        if ((m->flags & AI_STALLED) && !x->category && (!x->heal || hp_pct(m) > 40)) a.tempo -= 120;
        if (o.target < 0) {
            const Mon *ally = &v->side[side].mon[-o.target-1];
            if (ally_heal(x->id))
                a.tempo = ally->hp ? (int16_t)(2*min_i(50,100-hp_pct(ally))) : -200;
            else if (x->id != M_HELPINGHAND && !x->category && (x->status || (x->flags & AI_REFLECTABLE)))
                a.tempo = -200;
        } else if (x->id == M_HEALPULSE || x->id == M_FLORALHEALING) {
            a.tempo = -200;
        }
        if (o.mechanic == AI_MEGA || o.mechanic == AI_ULTRA || o.mechanic == AI_BOND) a.tempo += 20;
        if (o.mechanic == AI_Z) a.tempo -= 17;
        if (o.mechanic == AI_TERA) a.tempo -= 9 + min_i(4,v->side[side].remaining-1)*7;
        if (o.mechanic == AI_MAX) a.tempo += 12;
        if (m->status == AI_SLP && x->id != M_SLEEPTALK && x->id != M_SNORE) a.tempo -= 55;
        rank = 0;
        for (j = 0; j < v->width; ++j) {
            if (!affected(x,v->width,actor,o.target,j)) continue;
            a.hit[j] = project(v,m,opp+j,x,side);
            rank += attack_score(a.hit[j],hp_pct(opp+j));
        }
        if (random_target(x->id) && v->width > 1) rank /= v->width;
        rank += a.tempo;
        if (x->priority > 0 && rank > 20) rank += 12;
        if (x->category && o.target < 0 && x->id != M_POLLENPUFF) rank -= 300;
        if (!side && v->level == 2 && v->width > 1 && protect(x->id) && !(m->flags & AI_GUARDED)) {
            for (j = 0; j < v->width; ++j) {
                if (opp[j].hp && threat(s,1,j,actor)->best >= hp_pct(m)) { rank += 148; break; }
            }
        }
        if (side) {
            if (m->known & (1 << o.slot)) rank += 22;
            if (x->id == m->last_move) rank += 8;
        }
    } else if (o.kind == AI_SWITCH) {
        rank = entry_score(s,side,o.slot);
        a.tempo = (int16_t)(v->forced ? rank : -22 - 32 * min_i(4,v->side[side].recent_switches));
        if (!v->forced) {
            if (ability(m) == A_REGENERATOR) a.tempo += min_i(60,2*(100-hp_pct(m)));
            if (ability(m) == A_NATURALCURE && m->status) a.tempo += 38;
            if (ability(&v->side[side].mon[o.slot]) == A_INTIMIDATE) a.tempo += 19;
            if (m->flags & AI_SEEDED) a.tempo += 20;
            if (v->level == 2 && side == 0 && hp_pct(m) < 25 && v->side[0].remaining > 1)
                a.tempo -= 15; /* A weak sacrifice can buy a clean replacement. */
            for (j = 0; j < 5; ++j) a.tempo -= m->boost[j]*14;
            rank += a.tempo;
        }
    } else if (o.kind == AI_REVIVE) {
        const Mon *r = &v->side[side].mon[o.slot];
        rank = (r->max_hp + r->stats[AI_SPE] + max_i(r->stats[AI_ATK],r->stats[AI_SPA])) / 8;
        a.tempo = (int16_t)rank;
    } else if (o.kind == AI_SHIFT) rank = -12;
    a.prior = (int16_t)clamp(rank,-2000,2000);
    j = c->count;
    if (j >= cap && c->list[j-1].prior >= a.prior) return;
    if (j < cap) ++c->count;
    else --j;
    while (j && c->list[j-1].prior < a.prior) { c->list[j] = c->list[j-1]; --j; }
    c->list[j] = a;
}

static void replies(Search *s, int actor) {
    const View *v = s->v;
    const Mon *m = &v->side[1].mon[actor];
    int i,j;
    if (!v->forced && m->hp && v->level) {
        for (i = 0; i < AI_MOVES; ++i) {
            const Move *x = &m->moves[i];
            if (!x->pp || ((m->flags & AI_CHOICE_LOCK) && x->id != m->last_move)) continue;
            if ((x->flags & AI_SPREAD) || protect(x->id) || random_target(x->id) || x->heal) {
                propose(s,1,actor,(Option){AI_MOVE,i,0,0},0);
                continue;
            }
            for (j = 0; j < v->width; ++j) {
                if (!v->side[0].mon[j].hp || !adjacent(v->width,actor,j)) continue;
                propose(s,1,actor,(Option){AI_MOVE,i,j+1,0},0);
            }
        }
        if (v->level == 2 && v->side[1].remaining > v->width)
            for (i = v->width; i < AI_PARTY; ++i)
                if (v->side[1].mon[i].hp) propose(s,1,actor,(Option){AI_SWITCH,i,0,0},0);
    }
    /* Model the strongest switch-ins, not every equally implausible bench
     * swap. Preserve coverage, priority and all own singles choices. */
    if (v->width == 1 && v->level == 2) {
        Choices *c = &s->choices[1][actor];
        int taken = 0, switches = 0;
        for (i = 0; i < c->count; ++i) {
            if (c->list[i].option.kind == AI_SWITCH && ++switches > 2) continue;
            if (i != taken) c->list[taken] = c->list[i];
            ++taken;
        }
        c->count = taken;
    }
    if (!s->choices[1][actor].count) propose(s,1,actor,(Option){AI_PASS,0,0,0},0);
}

static const Action *action(const Search *s, int side, const Line *line, int i) {
    return &s->choices[side][i].list[line->index[i]];
}

static int compatible(const Search *s, int side, const Line *line, int n) {
    int i,j,swaps = 0;
    for (i = 0; i < n; ++i) {
        const Option *a = &action(s,side,line,i)->option;
        if (a->kind == AI_SWITCH || a->kind == AI_REVIVE) ++swaps;
        for (j = 0; j < i; ++j) {
            const Option *b = &action(s,side,line,j)->option;
            if (a->mechanic && a->mechanic == b->mechanic) return 0;
            if ((a->kind == AI_SWITCH || a->kind == AI_REVIVE) && a->kind == b->kind && a->slot == b->slot) return 0;
        }
    }
    return side || !s->v->forced || n != s->v->width || swaps == s->v->required_switches;
}

static int synergy(const Search *s, int side, const Line *line, int actor) {
    const Action *a = action(s,side,line,actor);
    int i,j,score = 0;
    for (i = 0; i < actor; ++i) {
        const Action *b = action(s,side,line,i);
        if (!a->move || !b->move) continue;
        for (j = 0; j < s->v->width; ++j) {
            int x = a->hit[j].damage, y = b->hit[j].damage;
            int hp = hp_pct(&s->v->side[!side].mon[j]);
            if (!x || !y || !hp) continue;
            if (x >= hp || y >= hp) score -= 2*min_i(hp,min_i(x,y)) + (x >= hp && y >= hp ? 105 : 0);
            else if (x+y >= hp) score += 93;
        }
        if (a->move->id == b->move->id && !a->move->category && !protect(a->move->id)) score -= 75;
        if ((protect(a->move->id) && (b->move->flags & AI_HITS_ALLY)) ||
            (protect(b->move->id) && (a->move->flags & AI_HITS_ALLY))) score += 46;
    }
    return score;
}

/* Extend a bounded prefix beam. The final pass is checked against the public
 * replacement count (double KO with only one bench member, for example). */
static int build_beam(Search *s, int side) {
    Beam *beam = &s->beam[side], next;
    int pos, i, j, k, cap = side ? AI_REPLIES : AI_BEAM;
    if (s->v->level == 1) cap = side ? 3 : 7;
    beam->count = 1;
    for (pos = 0; pos < s->v->width; ++pos) {
        next.count = 0;
        for (i = 0; i < beam->count; ++i) {
            for (j = 0; j < s->choices[side][pos].count; ++j) {
                Line line = beam->plan[i];
                line.index[pos] = (uint8_t)j;
                if (!compatible(s,side,&line,pos+1)) continue;
                line.score += action(s,side,&line,pos)->prior + synergy(s,side,&line,pos);
                k = next.count;
                if (k == cap && line.score <= next.plan[k-1].score) continue;
                if (k < cap) ++next.count;
                else --k;
                while (k && next.plan[k-1].score < line.score) { next.plan[k] = next.plan[k-1]; --k; }
                next.plan[k] = line;
            }
        }
        if (!next.count) return 0;
        memcpy(beam->plan,next.plan,(size_t)next.count*sizeof(Line));
        beam->count = next.count;
    }
    return 1;
}

typedef struct {
    const Mon *mon;
    const Action *plan;
    int hp, speed, priority, slot, guard, help, flinch, damage, side, pos, moved, berry, ailment, last_hit;
} Unit;
typedef struct {
    Search *search;
    Unit field[2][AI_WIDTH];
    int value[2], redirect[2], wide[2], quick[2], wind[2], trick;
} Turn;

static void enter(Search *s, Turn *r, const Line *line, int side, int i) {
    const View *v = s->v;
    Unit *u = &r->field[side][i];
    const Action *a = action(s,side,line,i);
    const Option *o = &a->option;
    int slot = o->kind == AI_SWITCH ? o->slot : i;
    u->plan = a;
    u->side = side;
    u->pos = i;
    u->slot = slot;
    u->mon = !side && slot == i ? form(s,i,o->mechanic) : &v->side[side].mon[slot];
    u->hp = u->mon->hp ? max_i(1,hp_pct(u->mon)) : 0;
    u->speed = ai_speed(v,u->mon,side);
    if (a->move) {
        u->priority = ai_priority(v,u->mon,a->move);
        if (v->gen < 7 && o->mechanic == AI_MEGA) u->speed = ai_speed(v,&v->side[side].mon[i],side);
    } else {
        r->value[side] += a->tempo;
        if (o->kind == AI_SWITCH) {
            int loss = min_i(u->hp,percent(ai_hazards(v,u->mon,side),u->mon->max_hp));
            u->hp -= loss;
            r->value[side] -= 2 * loss + (!u->hp ? 125 : 0);
        }
    }
}

static int redirected(const View *v, const Turn *r, const Unit *u, int target) {
    int i, side = !u->side, type = ai_type(v,u->mon,u->plan->move);
    if (r->redirect[side]) return r->redirect[side]-1;
    if (mold(ability(u->mon))) return target;
    for (i = 0; i < v->width; ++i) {
        const Unit *t = &r->field[side][i];
        int b = ability(t->mon);
        if (t->hp && ((type == AI_ELECTRIC && b == A_LIGHTNINGROD) || (type == AI_WATER && b == A_STORMDRAIN))) return i;
    }
    return target;
}

static int strike(const View *v, Turn *r, Unit *u, Unit *t, int tie) {
    const Move *x = u->plan->move;
    int friendly = u->side == t->side, side = u->side;
    int damage, value, old, accuracy, ko, penalty = 0;
    Hit h;
    if (!t->hp || (t->guard && !(x->flags & AI_BYPASS) &&
        !(ability(u->mon) == A_UNSEENFIST && (x->flags & AI_CONTACT))) ||
        (r->wide[t->side] && (x->flags & AI_SPREAD)) || (r->quick[t->side] && u->priority > 0)) return 0;
    if ((x->id == M_SUCKERPUNCH || x->id == M_THUNDERCLAP) && (!t->plan->move || !t->plan->move->category || t->moved)) return 0;
    if (x->id == M_FOCUSPUNCH && u->damage) return 0;
    if (friendly || t->mon != &v->side[!side].mon[t->pos] ||
        !affected(x,v->width,u->pos,u->plan->option.target,t->pos)) {
        Search *s = r->search;
        int key = (t->slot + 6*(u->plan->option.slot + 4*side)) % 48;
        if (s->cache[key].action != u->plan || s->cache[key].target != t->mon) {
            s->cache[key].action = u->plan;
            s->cache[key].target = t->mon;
            s->cache[key].hit = project(v,u->mon,t->mon,x,side);
        }
        h = s->cache[key].hit;
    } else h = u->plan->hit[t->pos];
    if (!h.damage && !h.secondary) return 0;
    if (u->help && h.damage) h.damage = (int16_t)(3*h.damage/2);
    if (x->id == M_PURSUIT && t->slot != t->pos) h.damage *= 2;
    if (!friendly) {
        u->last_hit = h.damage;
        if (!x->category && h.secondary > 0 && x->status) t->ailment = x->status;
    }
    old = t->hp;
    accuracy = h.accuracy;
    if (u->mon->status == AI_PAR) accuracy = accuracy * 3 / 4;
    if (u->mon->status == AI_SLP && x->id != M_SLEEPTALK && x->id != M_SNORE) accuracy /= 3;
    if (u->mon->status == AI_FRZ) accuracy /= 5;
    if (x->category && (x->flags & AI_CHARGE) && u->mon->item != I_POWERHERB &&
        !((x->id == M_SOLARBEAM || x->id == M_SOLARBLADE) && sunny(v->weather))) accuracy /= 2;
    damage = min_i(old,h.damage);
    if (t->mon->flags & AI_SUB && ability(u->mon) != A_INFILTRATOR && !(x->flags & AI_SOUND)) {
        return (friendly ? -1 : 1)*damage*accuracy/100;
    }
    ko = damage == old;
    value = (2*damage + (ko ? 128 : h.damage * 108 >= old*100 ? 38 : 0) +
             (ko ? 0 : h.secondary)) * accuracy / 100;
    if (tie && ko) value -= 8;
    t->hp -= damage;
    t->damage += damage;
    if (ko && !friendly) {
        value += 36*accuracy/100;
        if (v->side[t->side].remaining == 1) value += 2*accuracy;
    }
    if (ko && (x->flags & AI_RECHARGE) && (v->gen == 1 || v->side[t->side].remaining == 1)) value += 70;
    if (ko && accuracy < 100 && !friendly && t->plan->move && t->plan->move->category)
        value -= (100-accuracy)*min_i(275,max_i(0,t->plan->prior))/100;
    if (x->id == M_FAKEOUT && h.damage && ability(t->mon) != A_INNERFOCUS &&
        t->mon->item != I_COVERTCLOAK && !(t->mon->flags & AI_DYNAMAXED)) t->flinch = 1;
    if (x->status == AI_SLP && h.secondary && !x->category && accuracy >= 70) t->flinch = 1;
    if (damage && (x->flags & AI_CONTACT) && ability(u->mon) != A_MAGICGUARD) {
        if (t->mon->item == I_ROCKYHELMET) penalty += 16;
        if (ability(t->mon) == A_IRONBARBS || ability(t->mon) == A_ROUGHSKIN) penalty += 12;
        penalty *= clamp(x->hits,1,10);
    }
    if (t->hp && t->hp <= 50 && t->mon->item == I_SITRUSBERRY && damage && !t->berry) {
        t->berry = 1;
        t->hp += 25;
        value -= 42;
    }
    if ((x->drain || x->recoil) && damage) {
        int basis = damage*t->mon->max_hp/max_i(1,u->mon->max_hp);
        int restore = min_i(100-u->hp,basis*x->drain/100);
        u->hp += restore;
        r->value[side] += 2*restore;
        if (ability(u->mon) != A_ROCKHEAD && ability(u->mon) != A_MAGICGUARD) penalty += basis*x->recoil/100;
    }
    if (penalty) {
        r->value[side] -= 2*min_i(penalty,u->hp) + (penalty >= u->hp ? 95 : 0);
        u->hp = max_i(0,u->hp-penalty);
    }
    return friendly ? -value : value;
}

static void play(const View *v, Turn *r, Unit *u, int tie) {
    const Action *a = u->plan;
    const Move *x = a->move;
    int side = u->side, loc = a->option.target, j, reward = a->tempo, total = 0;
    if (u->flinch || !u->hp) return;
    u->moved = 1;
    if (x->id == M_TAILWIND && !v->side[side].tailwind) r->wind[side] = 1;
    if (x->id == M_TRICKROOM) r->trick ^= 1;
    if (loc < 0 && ally_heal(x->id)) {
        Unit *ally = &r->field[side][-loc-1];
        if (ally->hp && !ally->guard) {
            int restore = min_i(50,100-ally->hp);
            ally->hp += restore;
            r->value[side] += 2*restore;
        }
        return;
    }
    if (x->id == M_LIFEDEW) {
        for (j = 0; j < v->width; ++j) {
            Unit *ally = &r->field[side][j];
            int restore = ally->hp ? min_i(25,100-ally->hp) : 0;
            ally->hp += restore;
            r->value[side] += restore * 2;
        }
        return;
    }
    if (protect(x->id)) u->guard = !(u->mon->flags & AI_GUARDED);
    else if (x->id == M_WIDEGUARD) r->wide[side] = 1;
    else if (x->id == M_QUICKGUARD) r->quick[side] = 1;
    else if (x->id == M_FOLLOWME || x->id == M_RAGEPOWDER) r->redirect[side] = u->pos+1;
    else if (x->id == M_HELPINGHAND && loc < 0) {
        Unit *ally = &r->field[side][-loc-1];
        ally->help = 1;
        if (!ally->plan->move || !ally->plan->move->category) reward = -50;
    } else if (x->flags & AI_SPREAD) {
        for (j = 0; j < v->width; ++j) {
            if (adjacent(v->width,u->pos,j)) total += strike(v,r,u,&r->field[!side][j],tie);
            if ((x->flags & AI_HITS_ALLY) && j != u->pos && j-u->pos <= 1 && u->pos-j <= 1)
                total += strike(v,r,u,&r->field[side][j],tie);
        }
    } else if (v->width > 1 && random_target(x->id)) {
        /* Random targeting: average utility over live adjacent opponents.
         * Do not credit a guaranteed KO or redirect to the most favorable slot. */
        int count = 0;
        for (j = 0; j < v->width; ++j) {
            Unit *t = &r->field[!side][j];
            if (!t->hp || !adjacent(v->width,u->pos,j)) continue;
            ++count;
            if (!t->guard) total += attack_score(project(v,u->mon,t->mon,x,side),t->hp);
        }
        total /= max_i(1,count);
    } else if (loc >= 0) {
        int target = redirected(v,r,u,loc ? loc-1 : 0);
        if (!r->field[!side][target].hp)
            for (j = 0; j < v->width; ++j)
                if (r->field[!side][j].hp && adjacent(v->width,u->pos,j)) { target = j; break; }
        total = strike(v,r,u,&r->field[!side][target],tie);
    } else if (x->category) total = strike(v,r,u,&r->field[side][-loc-1],tie);
    if (x->category && !total && reward > 0) reward = 0;
    if (x->id == M_FAKEOUT && total && v->width == 1 && choice(u->mon->item)) reward -= 95;
    if (x->category && !total && loc < 0) reward -= 200;
    if (x->heal) u->hp = min_i(100,u->hp+x->heal);
    if (x->id == M_REST && u->mon->status != AI_SLP) {
        u->hp = 100;
        u->ailment = AI_SLP;
    }
    if (x->id == M_SUBSTITUTE) u->hp = max_i(1,u->hp-25);
    if (x->id == M_EXPLOSION || x->id == M_SELFDESTRUCT || x->id == M_FINALGAMBIT) {
        reward -= 118 + 2*u->hp;
        u->hp = 0;
    }
    if (u->hp && total && x->category && u->mon->item == I_LIFEORB &&
        ability(u->mon) != A_MAGICGUARD && !(ability(u->mon) == A_SHEERFORCE && x->chance)) {
        reward -= 18 + (u->hp <= 10 ? 110 : 0);
        u->hp = max_i(0,u->hp-10);
    }
    r->value[side] += reward + total;
}

static int residual(const View *v, Unit *u) {
    const Mon *m = u->mon;
    int a = ability(m), change = 0;
    if (!u->hp) return 0;
    if (m->item == I_LEFTOVERS || (m->item == I_BLACKSLUDGE && has_type(m,AI_POISON))) change += 6;
    if (a == A_POISONHEAL && (m->status == AI_PSN || m->status == AI_TOX)) change += 12;
    if (a == A_RAINDISH && rainy(v->weather)) change += 6;
    if (a != A_MAGICGUARD) {
        if (m->flags & AI_SEEDED) change -= 12;
        if (m->status == AI_BRN) change -= v->gen >= 7 || v->gen == 1 ? 6 : 12;
        if (a != A_POISONHEAL && (m->status == AI_PSN || m->status == AI_TOX)) change -= 12;
        if (v->weather == AI_SAND && !has_type(m,AI_ROCK) && !has_type(m,AI_STEEL) && !has_type(m,AI_GROUND) &&
            a != A_SANDRUSH && a != A_SANDVEIL && a != A_SANDFORCE) change -= 6;
        if (v->weather == AI_HAIL && !has_type(m,AI_ICE)) change -= 6;
    }
    change = clamp(change,-u->hp,100-u->hp);
    u->hp += change;
    return change*2 + (u->hp ? 0 : -120);
}

/* Follow the first-turn transition into the next exchange. Reuse the
 * per-matchup attack envelope but update the likely knockout race for choice
 * lock, boosts, speed control, status, priority and forced recovery. */
typedef struct { int hit, speed, priority; } Follow;
static Follow follow_attack(const Turn *r, const Unit *m, const Unit *t) {
    const Threat *base = threat(r->search,m->side,m->slot,t->slot);
    const Move *move = m->moved ? m->plan->move : NULL;
    const Move *other = t->moved ? t->plan->move : NULL;
    int atk = base->category == AI_SPECIAL ? AI_SPA : AI_ATK;
    int def = atk == AI_SPA ? AI_SPD : AI_DEF;
    Follow f = {base->best,m->speed,base->priority};
    if (base->quick >= t->hp) {
        f.hit = base->quick;
        f.priority = base->quick_priority;
    }
    if (move && choice(m->mon->item) && !(m->mon->flags & AI_DYNAMAXED) && r->search->v->width == 1) {
        f.hit = move->id == M_FAKEOUT || move->id == M_FIRSTIMPRESSION ? 0 : m->last_hit;
        f.priority = move->priority;
    }
    if (move && (move->flags & AI_RECHARGE)) f.hit = 0;
    if (move && move->self[atk]) f.hit = stage_stat(f.hit,move->self[atk]);
    if (other && other->self[def]) f.hit = stage_stat(f.hit,-other->self[def]);
    if (move && move->self[AI_SPE]) f.speed = stage_stat(f.speed,move->self[AI_SPE]);
    if (ability(m->mon) == A_SPEEDBOOST) f.speed = f.speed*3/2;
    if (r->wind[m->side]) f.speed *= 2;
    if (m->ailment == AI_PAR) f.speed /= r->search->v->gen >= 7 ? 2 : 4;
    if (m->ailment == AI_BRN && atk == AI_ATK) f.hit /= 2;
    if (m->ailment == AI_SLP) f.hit /= 3;
    return f;
}

static int follow_value(const Turn *r, const Unit *m, const Unit *t) {
    Follow a = follow_attack(r,m,t), b = follow_attack(r,t,m);
    int order = first(r->search->v,a.priority,a.speed,b.priority,b.speed);
    int ko = a.hit >= t->hp, dies = b.hit >= m->hp;
    int hit = min_i(t->hp,a.hit), take = min_i(m->hp,b.hit);
    if (r->trick && a.priority == b.priority) order = -order;
    if (ko && order > 0) return 98 + hit/3;
    if (dies && order < 0) return -98 - take/3;
    return (hit-take)*2/3 + (ko-dies)*50 + order*10;
}

/* Value the position after a knockout, including which side can bring a
 * healthy counter in for free. Only reserves already in the view are used. */
static int replacement(Search *s, const Turn *r, int side) {
    const Unit *winner = &r->field[!side][0];
    int i, best = -160;
    if (!winner->hp || r->field[side][0].hp || s->v->side[side].remaining < 2) return 0;
    for (i = 1; i < AI_PARTY; ++i) {
        const Mon *m = &s->v->side[side].mon[i];
        int hp, score;
        if (!m->hp || i == r->field[side][0].slot) continue;
        hp = hp_pct(m) - percent(ai_hazards(s->v,m,side),m->max_hp);
        if (hp < 1) continue;
        score = side ? -exchange(s,winner->slot,i,winner->hp,hp) : exchange(s,i,winner->slot,hp,winner->hp);
        best = max_i(best,score);
    }
    return best == -160 ? 0 : best;
}

static int resolve(Search *s, const Line *our, const Line *their, int reverse, int *tied) {
    Turn turn;
    Unit *order[2*AI_WIDTH];
    const View *v = s->v;
    int i, j, side, n = 0, follow = 0;
    memset(&turn,0,sizeof(turn));
    turn.search = s;
    *tied = 0;
    for (side = 0; side < 2; ++side) {
        for (i = 0; i < v->width; ++i) {
            Unit *u = &turn.field[side][i];
            enter(s,&turn,side ? their : our,side,i);
            if (!u->plan->move || !u->hp) continue;
            j = n++;
            while (j) {
                Unit *p = order[j-1];
                int ahead = first(v,u->priority,u->speed,p->priority,p->speed);
                if (!ahead && p->side != u->side) *tied = 1;
                if (ahead < 0 || (!ahead && !reverse)) break;
                order[j] = p;
                --j;
            }
            order[j] = u;
        }
    }
    for (i = 0; i < n; ++i) {
        /* Starting in Gen 8 Tailwind can reorder the remaining actions
         * immediately. Preserve the original order of equal-speed units. */
        if (v->gen >= 8 && (turn.wind[0] || turn.wind[1])) {
            int k = i;
            for (j = i+1; j < n; ++j) {
                Unit *a = order[j], *b = order[k];
                if (first(v,a->priority,a->speed*(1+turn.wind[a->side]),
                            b->priority,b->speed*(1+turn.wind[b->side])) > 0) k = j;
            }
            if (k != i) {
                Unit *a = order[k];
                for (; k > i; --k) order[k] = order[k-1];
                order[i] = a;
            }
        }
        play(v,&turn,order[i],*tied);
    }
    for (side = 0; side < 2; ++side) {
        for (i = 0; i < v->width; ++i) {
            Unit *u = &turn.field[side][i];
            turn.value[side] += residual(v,u);
            if (u->plan->move && !u->plan->move->category && !u->hp)
                turn.value[side] -= max_i(0,u->plan->tempo);
        }
    }
    if (v->level == 2) {
        for (i = 0; i < v->width; ++i) {
            Unit *m = &turn.field[0][i];
            if (!m->hp) continue;
            for (j = 0; j < v->width; ++j) {
                Unit *t = &turn.field[1][j];
                if (t->hp) follow += follow_value(&turn,m,t);
            }
        }
    }
    if (v->width == 1 && v->level == 2)
        follow += (replacement(s,&turn,0) - replacement(s,&turn,1))*2/3;
    return turn.value[0] - turn.value[1] + follow * 4 / (5*v->width);
}

/* Regularize the zero-sum payoff toward a public action prior. Fictitious play
 * updates both best responses against historical frequencies, not against the
 * opponent's pending command. Only nearly competitive rows get sampling mass. */
static void solve(Search *s, uint32_t seed, OmniAiDecision *out) {
    int rows = s->beam[0].count, cols = s->beam[1].count, i, j, k, total = 0;
    int prior[AI_REPLIES], expected[AI_BEAM], mass[AI_BEAM] = {0};
    int row_sum[AI_BEAM] = {0}, col_sum[AI_REPLIES] = {0};
    int best = -100000, pick = 0, worst, floor[AI_BEAM], prior_max = s->beam[1].plan[0].score;
    int rounds = s->v->level == 2 && cols > 1 && rows > 1 ? 32 : 1;
    unsigned sample;
    for (j = 0; j < cols; ++j) {
        const Line *line = &s->beam[1].plan[j];
        int diff = prior_max-line->score;
        prior[j] = diff < 12 ? 64 : diff < 45 ? 39 : diff < 90 ? 19 : diff < 150 ? 8 : 3;
        if (s->v->width == 1 && action(s,1,line,0)->option.kind == AI_SWITCH)
            prior[j] = max_i(2,prior[j]/3);
        total += prior[j];
    }
    for (i = 0; i < rows; ++i) {
        int mean = 0;
        worst = 100000;
        for (j = 0; j < cols; ++j) {
            mean += s->value[i][j]*prior[j];
            worst = min_i(worst,s->value[i][j]);
        }
        expected[i] = mean/total;
        floor[i] = worst;
        for (j = 0; j < cols; ++j) {
            /* Discount improbable responses, including switches into a
             * preview slot whose participation is still only a hypothesis. */
            int risk = s->v->level == 2 ? 42 : 15;
            if (prior[j] < 8) risk /= 2;
            s->value[i][j] = (int16_t)(expected[i] + risk*(s->value[i][j]-expected[i])/100);
        }
        row_sum[i] = expected[i];
    }
    for (k = 0; k < rounds; ++k) {
        int row = 0, col = 0;
        for (i = 1; i < rows; ++i) if (row_sum[i] > row_sum[row]) row = i;
        for (j = 1; j < cols; ++j) if (col_sum[j] < col_sum[col]) col = j;
        ++mass[row];
        for (j = 0; j < cols; ++j) col_sum[j] += s->value[row][j];
        for (i = 0; i < rows; ++i) row_sum[i] += s->value[i][col];
    }
    for (i = 0; i < rows; ++i) {
        OmniAiPlan *p = &out->plans[i];
        int score = row_sum[i]/(rounds+1);
        if (rounds == 1) score = expected[i];
        if (score > best || (score == best && floor[i] > floor[pick])) { best = score; pick = i; }
        p->score = (int16_t)score;
        for (j = 0; j < s->v->width; ++j) p->index[j] = action(s,0,&s->beam[0].plan[i],j)->index;
    }
    out->count = (uint16_t)rows;
    for (i = 0; i < rows; ++i) {
        int w = out->plans[i].score >= best-12 ? mass[i] : 0;
        if (i == pick) w += 5;
        out->plans[i].weight = (uint16_t)w;
        out->total_weight += (uint16_t)w;
    }
    sample = mix(seed) % out->total_weight;
    for (i = 0; i < rows; ++i) {
        if (sample < out->plans[i].weight) { out->chosen = (uint16_t)i; break; }
        sample -= out->plans[i].weight;
    }
}

int omni_ai_choose(const View *v, uint32_t seed, OmniAiDecision *out) {
    Search s;
    int i,j;
    if (!v || !out || v->gen < 1 || v->gen > 9 || v->width < 1 || v->width > AI_WIDTH ||
        v->level < 0 || v->level > 2) return 0;
    memset(out,0,sizeof(*out));
    memset(&s,0,sizeof(s));
    s.v = v;
    for (i = 0; i < v->width; ++i) {
        const OmniAiMenu *menu = &v->menu[i];
        if (menu->count <= 0 || menu->count > AI_OPTIONS) return 0;
        for (j = 0; j < menu->count; ++j) {
            Option o = menu->options[j];
            if (!valid_option(v,i,&o)) continue;
            propose(&s,0,i,o,j);
        }
        if (!s.choices[0][i].count) return 0;
        replies(&s,i);
    }
    if (!build_beam(&s,0) || !build_beam(&s,1)) return 0;
    for (i = 0; i < s.beam[0].count; ++i) {
        const Line *our = &s.beam[0].plan[i];
        for (j = 0; j < s.beam[1].count; ++j) {
            const Line *their = &s.beam[1].plan[j];
            int tie = 0, value;
            if (v->forced || !v->level) value = our->score;
            else value = resolve(&s,our,their,0,&tie);
            ++out->nodes;
            if (tie) { value = (value + resolve(&s,our,their,1,&tie))/2; ++out->nodes; }
            s.value[i][j] = (int16_t)clamp(value,-5000,5000);
        }
    }
    solve(&s,seed,out);
    return 1;
}
