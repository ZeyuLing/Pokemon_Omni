#include "ai_internal.h"

/* A library entry is indivisible. In particular the selected item, EVs and
 * moves were validated together. Never cross over two otherwise legal teams. */
static int roster_score(const Party *p, int gen, int width) {
    int i, j, k, score = 0, count = 0, physical = 0, special = 0;
    int hazard = 0, clear = 0, speed = 0, priority = 0, guards = 0;
    int rain = 0, sun = 0, sand = 0, swimmer = 0, leaf = 0, rush = 0;
    int types = gen == 1 ? AI_DRAGON : gen < 6 ? AI_STEEL : AI_FAIRY;
    int coverage[AI_FAIRY+1] = {0}, weakness[AI_FAIRY+1] = {0}, resist[AI_FAIRY+1] = {0};
    for (i = 0; i < AI_PARTY; ++i) {
        const Mon *m = &p->mon[i];
        int atk = 0, spa = 0;
        if (!m->species) continue;
        ++count;
        rain += ability(m) == A_DRIZZLE;
        sun += ability(m) == A_DROUGHT;
        sand += ability(m) == A_SANDSTREAM;
        swimmer += ability(m) == A_SWIFTSWIM;
        leaf += ability(m) == A_CHLOROPHYLL;
        rush += ability(m) == A_SANDRUSH;
        score += (m->max_hp + m->stats[AI_DEF] + m->stats[AI_SPD] + m->stats[AI_SPE]) / 45;
        score += m->item || gen == 1 ? 4 : 0;
        for (k = 1; k <= types; ++k) {
            int d = omni_ai_effectiveness(gen,k,m->types[0]) * omni_ai_effectiveness(gen,k,m->types[1]);
            if ((k == AI_GROUND && ability(m) == A_LEVITATE) ||
                (k == AI_WATER && ability(m) == A_WATERABSORB) ||
                (k == AI_FIRE && ability(m) == A_FLASHFIRE)) d = 0;
            if (d > 16) weakness[k]++;
            if (d < 16) resist[k]++;
        }
        for (j = 0; j < AI_MOVES; ++j) {
            const Move *x = &m->moves[j];
            if (!x->id) continue;
            if (x->category == AI_PHYSICAL) atk = 1;
            if (x->category == AI_SPECIAL) spa = 1;
            if (x->category && x->priority > 0) priority = 1;
            if (x->id == M_TAILWIND || x->id == M_TRICKROOM || x->id == M_THUNDERWAVE) speed = 1;
            if (x->id == M_STEALTHROCK || x->id == M_SPIKES) hazard = 1;
            if (x->id == M_RAPIDSPIN || x->id == M_MORTALSPIN || (gen >= 6 && x->id == M_DEFOG)) clear = 1;
            if (protect(x->id)) ++guards;
            if (!x->category) continue;
            for (k = 1; k <= types; ++k)
                if (omni_ai_effectiveness(gen,x->type,k) > 4) coverage[k] = 1;
        }
        physical += atk;
        special += spa;
        score += max_i(m->stats[AI_ATK] * atk,m->stats[AI_SPA] * spa) / 24;
    }
    if (!count) return -10000;
    for (k = 1; k <= types; ++k) {
        score += coverage[k] * 3 + min_i(resist[k],2);
        score -= max_i(0,weakness[k] - 2) * 5 + (!resist[k] && weakness[k] ? 4 : 0);
    }
    score += (rain * swimmer + sun * leaf + sand * rush) * 8;
    score += min_i(physical,special) * 4 + priority * 7;
    return score + (width > 1 ? 5 * guards + speed * 16 : (hazard + clear) * 8 + speed * 4);
}

int omni_ai_roster(const Party *library, unsigned count, unsigned gen, unsigned width, uint32_t seed) {
    int best = -10000, pick = -1;
    unsigned i;
    if (!library || count > AI_ROSTERS || !gen || gen > 9 || !width || width > AI_WIDTH) return -1;
    for (i = 0; i < count; ++i) {
        int value = roster_score(library+i,gen,width);
        if (value < 0) continue;
        /* Small randomized prior between competitive builds, independent of the battle seed. */
        value += (int)(mix(seed+i) & 31);
        if (value > best) { best = value; pick = (int)i; }
    }
    return pick;
}

static int lead(const Mon *m, int width) {
    int i, bonus = 0;
    for (i = 0; i < AI_MOVES; ++i) {
        const Move *x = m->moves+i;
        if (x->id == M_STEALTHROCK || x->id == M_SPIKES || x->id == M_STICKYWEB) bonus += width == 1 ? 24 : 3;
        if (x->flags & AI_PIVOT) bonus += 12;
        if (width > 1 && (x->id == M_TAILWIND || x->id == M_TRICKROOM || x->id == M_FAKEOUT)) bonus += 22;
    }
    if (ability(m) == A_INTIMIDATE) bonus += width > 1 ? 20 : 9;
    if (m->item == I_FOCUSSASH) bonus += 10;
    return bonus;
}

static int pair_bonus(const Mon *m, const Mon *partner) {
    int a = ability(m), b = ability(partner), i, bonus = 0;
    if ((a == A_DRIZZLE && b == A_SWIFTSWIM) || (a == A_DROUGHT && b == A_CHLOROPHYLL) ||
        (a == A_SANDSTREAM && b == A_SANDRUSH)) bonus += 36;
    for (i = 0; i < AI_MOVES; ++i) {
        const Move *x = &m->moves[i];
        if ((x->flags & AI_HITS_ALLY) && x->type == AI_GROUND)
            bonus += original_type(partner,AI_FLYING) || b == A_LEVITATE ? 10 : -8;
    }
    return bonus;
}

/* A level cap applies to the selected subset, not to every registered member.
 * Reserve enough budget for the cheapest remaining legal completion before
 * scoring each candidate. With at most six members no allocation is needed. */
static int fits_budget(const View *v, int mask, int count) {
    int i, left = v->max_total_level;
    if (!left || count > v->bring) return 1;
    for (i = 0; i < AI_PARTY; ++i) {
        if (mask & (1 << i)) left -= v->side[0].mon[i].level;
    }
    while (count++ < v->bring) {
        int cheapest = -1;
        for (i = 0; i < AI_PARTY; ++i) {
            const Mon *m = &v->side[0].mon[i];
            if (!m->species || (mask & (1 << i))) continue;
            if (cheapest < 0 || m->level < v->side[0].mon[cheapest].level) cheapest = i;
        }
        if (cheapest < 0) return 0;
        left -= v->side[0].mon[cheapest].level;
        mask |= 1 << cheapest;
    }
    return left >= 0;
}

/* Select the leads and bring-N subset against public preview species. Marginal
 * coverage keeps a second answer to the same threat from crowding out checks
 * to other threats. The full permutation is also usable for ordinary 6v6. */
int omni_ai_preview(const View *v, uint8_t order[AI_PARTY]) {
    int match[AI_PARTY][AI_PARTY], covered[AI_PARTY] = {0};
    int i, j, pos, used = 0, n = 0;
    if (!v || !order || v->width < 1 || v->width > AI_WIDTH) return 0;
    for (i = 0; i < AI_PARTY; ++i) {
        const Mon *m = &v->side[0].mon[i];
        if (!m->species) continue;
        ++n;
        for (j = 0; j < AI_PARTY; ++j) {
            const Mon *t = &v->side[1].mon[j];
            int hit, take, first;
            match[i][j] = 0;
            if (!t->species || !t->hp) continue;
            hit = min_i(120,percent(ai_best_hit(v,m,t,0,0),t->max_hp));
            take = min_i(120,percent(ai_best_hit(v,t,m,1,0),m->max_hp));
            first = ai_speed(v,m,0) > ai_speed(v,t,1);
            match[i][j] = hit - take + (first ? 10 : -10) +
                          (hit >= 95 && first ? 35 : take >= 95 && !first ? -35 : 0);
        }
    }
    if (v->bring < v->width || n < v->bring) return 0;
    for (pos = 0; pos < n; ++pos) {
        int best = -100000, pick = -1;
        for (i = 0; i < AI_PARTY; ++i) {
            const Mon *m = &v->side[0].mon[i];
            int score = 0;
            if (!m->species || (used & (1 << i))) continue;
            if (!fits_budget(v,used | (1 << i),pos+1)) continue;
            for (j = 0; j < AI_PARTY; ++j)
                score += max_i(0,match[i][j] - covered[j]) + match[i][j] / 3;
            if (pos < v->width) score += lead(m,v->width) * 5;
            /* Reconsider the deployment that just lost. These are our own
             * registration slots. The opponent's new selection is unknown.
             * Coverage, partner bonuses and hard constraints still apply. */
            if (v->level == 2 && pos < v->bring) {
                int front = pos < v->width;
                int bit = i + (front ? 0 : AI_PARTY);
                if (v->lost_roles & (1 << bit)) score -= front ? 500 : 250;
            }
            for (j = 0; j < pos; ++j) {
                const Mon *p = &v->side[0].mon[order[j]];
                score += (pair_bonus(p,m) + pair_bonus(m,p)) * (pos < v->width ? 5 : 2);
            }
            if (score > best) { best = score; pick = i; }
        }
        if (pick < 0) return 0;
        used |= 1 << pick;
        order[pos] = (uint8_t)pick;
        for (j = 0; j < AI_PARTY; ++j) covered[j] = max_i(covered[j],match[pick][j]);
    }
    return n;
}
