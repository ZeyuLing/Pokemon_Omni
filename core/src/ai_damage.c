#include "ai_internal.h"

/* Fixed-point type relation, indexed by attacking type then defending type.
 * Type zero is typeless. Older rules differ even for species shared across eras. */
static const uint8_t chart[18][18] = {
    {4,4,4,4,4,4,4,4,4,4,4,4,2,0,4,4,2,4}, /* Normal */
    {4,2,2,4,8,8,4,4,4,4,4,8,2,4,2,4,8,4},
    {4,8,2,4,2,4,4,4,8,4,4,4,8,4,2,4,4,4},
    {4,4,8,2,2,4,4,4,0,8,4,4,4,4,2,4,4,4},
    {4,2,8,4,2,4,4,2,8,2,4,2,8,4,2,4,2,4},
    {4,2,2,4,8,2,4,4,8,8,4,4,4,4,8,4,2,4},
    {8,4,4,4,4,8,4,2,4,2,2,2,8,0,4,8,8,2},
    {4,4,4,4,8,4,4,2,2,4,4,4,2,2,4,4,0,8},
    {4,8,4,8,2,4,4,8,4,0,4,2,8,4,4,4,8,4},
    {4,4,4,2,8,4,8,4,4,4,4,8,2,4,4,4,2,4},
    {4,4,4,4,4,4,8,8,4,4,2,4,4,4,4,0,2,4},
    {4,2,4,4,8,4,2,2,4,2,8,4,4,2,4,8,2,2},
    {4,8,4,4,4,8,2,4,2,8,4,8,4,4,4,4,2,4},
    {0,4,4,4,4,4,4,4,4,4,8,4,4,8,4,2,4,4},
    {4,4,4,4,4,4,4,4,4,4,4,4,4,4,8,4,2,0},
    {4,4,4,4,4,4,2,4,4,4,8,4,4,8,4,2,4,2},
    {4,2,2,2,4,8,4,4,4,4,4,4,8,4,4,4,2,8},
    {4,2,4,4,4,4,8,2,4,4,4,4,4,4,8,8,2,4}
};

int omni_ai_effectiveness(unsigned gen, unsigned type, unsigned target) {
    if (!type || !target || type > AI_FAIRY || target > AI_FAIRY) return 4;
    if (gen == 1) {
        if (type == AI_GHOST && target == AI_PSYCHIC) return 0;
        if (type == AI_ICE && target == AI_FIRE) return 4;
        if ((type == AI_BUG && target == AI_POISON) || (type == AI_POISON && target == AI_BUG)) return 8;
    }
    if (gen < 6 && (type == AI_DARK || type == AI_GHOST) && target == AI_STEEL) return 2;
    return chart[type-1][target-1];
}

static int weather(const View *v, const Mon *m, const Mon *t) {
    int a = ability(m), b = ability(t);
    return a == A_CLOUDNINE || a == A_AIRLOCK || b == A_CLOUDNINE || b == A_AIRLOCK ? 0 : v->weather;
}

int ai_speed(const View *v, const Mon *m, int side) {
    int s = stat(m, AI_SPE), a = ability(m);
    if (m->status == AI_PAR && a != A_QUICKFEET) s /= v->gen < 7 ? 4 : 2;
    if (m->item == I_CHOICESCARF && !(m->flags & AI_DYNAMAXED)) s = s * 3 / 2;
    if (a == A_QUICKFEET && m->status) s = s * 3 / 2;
    if ((rainy(v->weather) && a == A_SWIFTSWIM) || (sunny(v->weather) && a == A_CHLOROPHYLL) ||
        (v->weather == AI_SAND && a == A_SANDRUSH) || (icy(v->weather) && a == A_SLUSHRUSH)) s *= 2;
    if (a == A_SURGESURFER && v->terrain == AI_ELECTRIFIED) s *= 2;
    if (v->side[side].tailwind) s *= 2;
    return max_i(1, s);
}

int ai_priority(const View *v, const Mon *m, const Move *x) {
    int a = ability(m);
    if (x->id == M_GRASSYGLIDE && v->terrain == AI_GRASSY && grounded(v,m)) return 1;
    if (a == A_PRANKSTER && !x->category) return x->priority + 1;
    if (a == A_GALEWINGS && x->type == AI_FLYING && (v->gen == 6 || m->hp == m->max_hp)) return x->priority + 1;
    if (a == A_TRIAGE && (x->heal || x->drain)) return x->priority + 3;
    return x->priority;
}

int ai_accuracy(const View *v, const Mon *m, const Mon *t, const Move *x) {
    int a = ability(m), b = ability(t), w = weather(v,m,t), acc = x->accuracy;
    int stage = clamp(m->boost[AI_ACC] - t->boost[AI_EVA], -6, 6);
    if (a == A_NOGUARD || b == A_NOGUARD || !acc) return 100;
    if (x->id == M_THUNDER || x->id == M_HURRICANE) {
        if (rainy(w)) return 100;
        if (sunny(w)) acc = 50;
    }
    if (x->id == M_BLIZZARD && icy(w) && v->gen >= 4) return 100;
    if (x->id == M_TOXIC && has_type(m, AI_POISON) && v->gen >= 6) return 100;
    acc = stage >= 0 ? acc * (stage + 3) / 3 : acc * 3 / (3 - stage);
    if (a == A_COMPOUNDEYES) acc = acc * 13 / 10;
    if (a == A_HUSTLE && x->category == AI_PHYSICAL) acc = acc * 4 / 5;
    if ((b == A_SANDVEIL && w == AI_SAND) || (b == A_SNOWCLOAK && icy(w))) acc = acc * 4 / 5;
    if (m->item == I_WIDELENS) acc = acc * 11 / 10;
    if (t->item == I_BRIGHTPOWDER) acc = acc * 9 / 10;
    if (v->gravity) acc = acc * 5 / 3;
    return clamp(acc, 1, 100);
}

int ai_type(const View *v, const Mon *m, const Move *x) {
    int a = ability(m);
    if (x->id == M_STRUGGLE && v->gen > 1) return AI_NONE;
    if (x->id == M_TERABLAST && m->tera) return m->tera;
    if (x->id == M_WEATHERBALL && v->weather)
        return sunny(v->weather) ? AI_FIRE : rainy(v->weather) ? AI_WATER :
               icy(v->weather) ? AI_ICE : AI_ROCK;
    if (a == A_NORMALIZE) return AI_NORMAL;
    if (x->type == AI_NORMAL) {
        if (a == A_GALVANIZE) return AI_ELECTRIC;
        if (a == A_PIXILATE) return AI_FAIRY;
        if (a == A_AERILATE) return AI_FLYING;
        if (a == A_REFRIGERATE) return AI_ICE;
    }
    return x->type;
}

int ai_modifier(const View *v, const Mon *m, const Mon *t, int type, const Move *x) {
    int a = ability(m), b = mold(a) ? 0 : ability(t), result = 4, k;
    int ground = v->gravity || (t->flags & AI_GROUNDED);
    if (type == AI_GROUND && !ground && (b == A_LEVITATE || t->item == I_AIRBALLOON)) return 0;
    if (type == AI_WATER && (b == A_WATERABSORB || b == A_DRYSKIN || (b == A_STORMDRAIN && v->gen >= 5))) return 0;
    if (type == AI_ELECTRIC && (b == A_VOLTABSORB || b == A_MOTORDRIVE || (b == A_LIGHTNINGROD && v->gen >= 5))) return 0;
    if (type == AI_FIRE && (b == A_FLASHFIRE || b == A_WELLBAKEDBODY)) return 0;
    if ((type == AI_GRASS && b == A_SAPSIPPER) || (type == AI_GROUND && b == A_EARTHEATER)) return 0;
    if ((b == A_SOUNDPROOF && (x->flags & AI_SOUND)) || (b == A_BULLETPROOF && (x->flags & AI_BULLET))) return 0;
    if (ai_priority(v,m,x) > 0 && (b == A_DAZZLING || b == A_QUEENLYMAJESTY || b == A_ARMORTAIL ||
        (v->terrain == AI_PSYCHIC_FIELD && grounded(v,t)))) return 0;
    if (type == AI_STELLAR) return t->tera ? 8 : 4;
    for (k = 0; k < 2; ++k) {
        int d = t->tera && t->tera != AI_STELLAR ? (k ? 0 : t->tera) : t->types[k];
        int e = omni_ai_effectiveness(v->gen,type,d);
        if (d == AI_GHOST && a == A_SCRAPPY && (type == AI_NORMAL || type == AI_FIGHTING)) e = 4;
        if (d == AI_FLYING && type == AI_GROUND && ground) e = 4;
        if (d == AI_WATER && x->id == M_FREEZEDRY) e = 8;
        if (x->id == M_FLYINGPRESS) e = e * omni_ai_effectiveness(v->gen,AI_FLYING,d) / 4;
        result = result * e / 4;
    }
    if (b == A_WONDERGUARD && result <= 4 && x->id != M_STRUGGLE) return 0;
    return result;
}

/* Count actual casualties, not empty slots in a bring-three or bring-four battle. */
static int fallen(const Party *p) {
    int i, n = 0;
    for (i = 0; i < AI_PARTY; ++i) if (p->mon[i].species && !p->mon[i].hp) ++n;
    return n;
}

static int boosting_item(int type, int item) {
    /* Indexed by AI type from Normal through Fairy. */
    static const int16_t by_type[] = {
        0,251,249,243,242,239,246,241,245,237,244,248,222,238,247,250,240,233,2401
    };
    return type > 0 && type <= AI_FAIRY && by_type[type] == item;
}

static int power(const View *v, const Mon *m, const Mon *t, const Move *x, int side) {
    int w = t->weight, r, i, p = x->power;
    switch (x->id) {
    case M_TRIPLEAXEL: return 40;
    case M_FAKEOUT: case M_FIRSTIMPRESSION: return m->flags & AI_FRESH ? p : 0;
    case M_ERUPTION: case M_WATERSPOUT: return max_i(1, 150 * m->hp / max_i(1,m->max_hp));
    case M_GRASSKNOT: case M_LOWKICK:
        if (v->gen < 3) return p;
        return w < 100 ? 20 : w < 250 ? 40 : w < 500 ? 60 : w < 1000 ? 80 : w < 2000 ? 100 : 120;
    case M_HEAVYSLAM: case M_HEATCRASH:
        r = m->weight / max_i(w,1);
        return r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
    case M_GYROBALL: return min_i(150, 1 + 25 * ai_speed(v,t,!side) / ai_speed(v,m,side));
    case M_ELECTROBALL:
        r = ai_speed(v,m,side) / ai_speed(v,t,!side);
        return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
    case M_FLAIL: case M_REVERSAL:
        r = 48 * m->hp / max_i(1,m->max_hp);
        return r <= 1 ? 200 : r <= 4 ? 150 : r <= 9 ? 100 : r <= 16 ? 80 : r <= 32 ? 40 : 20;
    case M_HEX: return t->status ? p * 2 : p;
    case M_VENOSHOCK: return t->status == AI_PSN || t->status == AI_TOX ? p * 2 : p;
    case M_FACADE: return m->status && m->status <= AI_TOX ? p * 2 : p;
    case M_ACROBATICS: return m->item ? p : p * 2;
    case M_WEATHERBALL: return weather(v,m,t) ? p * 2 : p;
    case M_STOREDPOWER: case M_POWERTRIP:
        for (i = 0, p = 20; i < 7; ++i) p += max_i(0,m->boost[i]) * 20;
        return p;
    case M_KNOCKOFF: return v->gen >= 6 && t->item ? p * 3 / 2 : p;
    case M_POLTERGEIST: return t->item || !(t->flags & AI_EMPTY_ITEM) ? p : 0;
    case M_LASTRESPECTS: return 50 * (1 + fallen(&v->side[side]));
    case M_RETURN: case M_FRUSTRATION: return p ? p : 102;
    case M_TERABLAST: return m->tera == AI_STELLAR ? 100 : p;
    default: return p;
    }
}

/* This is a projection, not a replacement for the engine's resolution. Keep
 * immunity separate from power (fixed damage), accuracy and survival effects. */
int omni_ai_damage(const View *v, const Mon *m, const Mon *t, const Move *x, unsigned side) {
    int a, b, w, type, e, physical, offense, defense, attack, guard, p, hits, d, stab;
    const Party *field;
    if (!v || !m || !t || !x || side > 1 || !x->category || !m->hp || !t->hp) return 0;
    a = ability(m);
    b = ability(t);
    if (mold(a) && b != A_SHADOWSHIELD && b != A_PRISMARMOR) b = 0;
    w = weather(v,m,t);
    type = ai_type(v,m,x);
    e = ai_modifier(v,m,t,type,x);
    if (!e || (type == AI_WATER && w == AI_HARSH_SUN) || (type == AI_FIRE && w == AI_HEAVY_RAIN)) return 0;
    switch (x->id) {
    case M_NIGHTSHADE: case M_SEISMICTOSS: return m->level;
    case M_DRAGONRAGE: return 40;
    case M_SONICBOOM: return 20;
    case M_SUPERFANG: case M_NATURESMADNESS: case M_RUINATION: return max_i(1,t->hp / 2);
    case M_FINALGAMBIT: return m->hp;
    case M_ENDEAVOR: return max_i(0, t->hp - m->hp); /* Endeavor */
    }
    p = clamp(power(v,m,t,x,side),0,1000);
    if (!p) return 0;
    physical = x->category == AI_PHYSICAL;
    if (x->id == M_TERABLAST && m->tera) physical = stat(m, AI_ATK) > stat(m, AI_SPA);
    offense = x->id == M_BODYPRESS ? AI_DEF : physical ? AI_ATK : AI_SPA;
    defense = physical || x->id == M_PSYSHOCK || x->id == M_PSYSTRIKE || x->id == M_SECRETSWORD ? AI_DEF : AI_SPD;
    attack = b == A_UNAWARE ? m->stats[offense] : stat(m,offense);
    guard = a == A_UNAWARE ? t->stats[defense] : stat(t,defense);
    if (x->id == M_FOULPLAY) attack = stat(t, AI_ATK);
    if (v->gen <= 4 && (x->id == M_EXPLOSION || x->id == M_SELFDESTRUCT)) guard /= 2;
    if (physical && (a == A_HUGEPOWER || a == A_PUREPOWER)) attack *= 2;
    if (physical && ((a == A_GUTS && m->status) || a == A_HUSTLE)) attack = attack * 3 / 2;
    if ((m->item == I_LIGHTBALL && m->species == 25 && (!physical || v->gen >= 4)) ||
        (m->item == I_THICKCLUB && physical && (m->species == 104 || m->species == 105))) attack *= 2;
    if (!(m->flags & AI_DYNAMAXED) && (physical ? m->item == I_CHOICEBAND : m->item == I_CHOICESPECS))
        attack = attack * 3 / 2;
    if (physical && sunny(w) && a == A_ORICHALCUMPULSE) attack = attack * 4 / 3;
    if (!physical && v->terrain == AI_ELECTRIFIED && a == A_HADRONENGINE) attack = attack * 4 / 3;
    if ((physical ? b == A_TABLETSOFRUIN : b == A_VESSELOFRUIN) && a != b) attack = attack * 3 / 4;
    if ((defense == AI_DEF ? a == A_SWORDOFRUIN : a == A_BEADSOFRUIN) && a != b) guard = guard * 3 / 4;
    if (!physical && sunny(w) && a == A_SOLARPOWER) attack = attack * 3 / 2;
    if (defense == AI_SPD && w == AI_SAND && has_type(t,AI_ROCK) && v->gen >= 4) guard = guard * 3 / 2;
    if (defense == AI_DEF && w == AI_SNOW && has_type(t,AI_ICE)) guard = guard * 3 / 2;
    if (defense == AI_DEF && b == A_FURCOAT) guard *= 2;
    if (defense == AI_DEF && b == A_MARVELSCALE && t->status) guard = guard * 3 / 2;
    if (t->item == I_EVIOLITE || (defense == AI_SPD && t->item == I_ASSAULTVEST)) guard = guard * 3 / 2;
    if (p <= 60 && a == A_TECHNICIAN) p = p * 3 / 2;
    if (boosting_item(type,m->item)) p = p * (v->gen < 4 ? 11 : 12) / 10;
    if (m->tera == type && p < 60 && x->hits <= 1 && x->priority <= 0) p = 60;
    if (a == A_SHEERFORCE && x->chance) p = p * 13 / 10;
    if (a == A_TOUGHCLAWS && (x->flags & AI_CONTACT)) p = p * 13 / 10;
    if (a == A_IRONFIST && (x->flags & AI_PUNCH)) p = p * 6 / 5;
    if (a == A_SHARPNESS && (x->flags & AI_SLICING)) p = p * 3 / 2;
    if (a == A_DRAGONSMAW && type == AI_DRAGON) p = p * 3 / 2;
    if (a == A_TRANSISTOR && type == AI_ELECTRIC) p = p * (v->gen >= 9 ? 13 : 15) / 10;
    if (a == A_PUNKROCK && (x->flags & AI_SOUND)) p = p * 13 / 10;
    if (a == A_STRONGJAW && (x->flags & AI_BITE)) p = p * 3 / 2;
    if (a == A_RECKLESS && x->recoil) p = p * 6 / 5;
    if (a == A_SANDFORCE && w == AI_SAND && (type == AI_ROCK || type == AI_GROUND || type == AI_STEEL)) p = p * 13 / 10;
    if (x->type == AI_NORMAL && type != AI_NORMAL && (a == A_PIXILATE || a == A_AERILATE ||
        a == A_GALVANIZE || a == A_REFRIGERATE)) p = p * (v->gen == 6 ? 13 : 12) / 10;
    if (m->hp * 3 <= m->max_hp && ((a == A_BLAZE && type == AI_FIRE) || (a == A_TORRENT && type == AI_WATER) ||
        (a == A_OVERGROW && type == AI_GRASS) || (a == A_SWARM && type == AI_BUG))) p = p * 3 / 2;
    if (grounded(v,m) && ((type == AI_ELECTRIC && v->terrain == AI_ELECTRIFIED) ||
        (type == AI_GRASS && v->terrain == AI_GRASSY) || (type == AI_PSYCHIC && v->terrain == AI_PSYCHIC_FIELD)))
        p = p * (v->gen <= 7 ? 15 : 13) / 10;
    if (grounded(v,t) && ((v->terrain == AI_MISTY && type == AI_DRAGON) ||
        (v->terrain == AI_GRASSY && (x->id == M_EARTHQUAKE || x->id == M_MAGNITUDE || x->id == M_BULLDOZE)))) p /= 2;
    /* Saturate non-game inputs before multiplication. */
    d = (2 * clamp(m->level,1,100) / 5 + 2) * min_i(p,1500) * clamp(attack,1,10000) / max_i(guard,1) / 50 + 2;
    d = min_i(30000,d);
    if ((x->flags & AI_SPREAD) && v->width > 1) d = v->gen == 3 ? d / 2 : d * 3 / 4;
    if ((sunny(w) && type == AI_FIRE) || (rainy(w) && type == AI_WATER)) d = d * 3 / 2;
    if ((sunny(w) && type == AI_WATER) || (rainy(w) && type == AI_FIRE)) d /= 2;
    if (x->id == M_WICKEDBLOW || x->id == M_SURGINGSTRIKES || (x->id == M_ZIPPYZAP && v->gen == 7)) d = d * 3 / 2;
    d = d * 925 / 1000;
    stab = original_type(m,type) || (m->tera == type && type != AI_NONE);
    if (m->tera == type && original_type(m,type)) d = a == A_ADAPTABILITY ? d * 9 / 4 : d * 2;
    else if (stab || (!m->tera && (a == A_LIBERO || a == A_PROTEAN) && (v->gen < 9 || (m->flags & AI_FRESH))))
        d = a == A_ADAPTABILITY ? d * 2 : d * 3 / 2;
    d = d * e / 4;
    if (physical && m->status == AI_BRN && a != A_GUTS && !(v->gen >= 6 && x->id == M_FACADE)) d /= 2;
    if ((b == A_THICKFAT && (type == AI_FIRE || type == AI_ICE)) || (b == A_ICESCALES && !physical) ||
        (b == A_PURIFYINGSALT && type == AI_GHOST) || (b == A_FLUFFY && (x->flags & AI_CONTACT))) d /= 2;
    if (b == A_PUNKROCK && (x->flags & AI_SOUND)) d /= 2;
    if (b == A_FLUFFY && type == AI_FIRE) d *= 2;
    if (b == A_DRYSKIN && type == AI_FIRE) d = d * 5 / 4;
    if (e > 4 && (b == A_SOLIDROCK || b == A_FILTER || b == A_PRISMARMOR)) d = d * 3 / 4;
    if (e > 4 && (a == A_NEUROFORCE || x->id == M_COLLISIONCOURSE || x->id == M_ELECTRODRIFT)) d = d * 5 / 4;
    if (e < 4 && a == A_TINTEDLENS) d *= 2;
    if (m->item == I_EXPERTBELT && e > 4) d = d * 6 / 5;
    if (m->item == I_LIFEORB) d = d * 13 / 10;
    if (physical ? m->item == I_MUSCLEBAND : m->item == I_WISEGLASSES) d = d * 11 / 10;
    if (a == A_SUPREMEOVERLORD) d = d * (10 + min_i(5,fallen(&v->side[side]))) / 10;
    field = &v->side[!side];
    if (v->width > 1) {
        int i;
        for (i = 0; i < v->width && i < AI_WIDTH; ++i) {
            const Mon *ally = &field->mon[i];
            if (ally != t && ally->hp && ability(ally) == A_FRIENDGUARD) d = d * 3 / 4;
        }
    }
    if ((field->veil || (physical ? field->reflect : field->light_screen)) &&
        a != A_INFILTRATOR && x->id != M_BRICKBREAK && x->id != M_PSYCHICFANGS &&
        x->id != M_WICKEDBLOW && x->id != M_SURGINGSTRIKES) d = v->width > 1 ? d * 2 / 3 : d / 2;
    hits = clamp(x->hits,1,10);
    d = clamp(d,1,30000);
    if (t->hp == t->max_hp) {
        if (b == A_MULTISCALE || b == A_SHADOWSHIELD) return max_i(1,d * hits - d / 2);
        if (b == A_DISGUISE && !(t->flags & AI_SASH_BROKEN)) return (hits-1)*d + (v->gen >= 8 ? t->max_hp / 8 : 0);
        if (hits == 1 && ((v->gen >= 5 && b == A_STURDY) || t->item == I_FOCUSSASH)) return min_i(d,t->hp-1);
    }
    return hits * d;
}

int ai_best_hit(const View *v, const Mon *m, const Mon *t, unsigned side, int *priority) {
    int i, best = 0, pr = -8;
    for (i = 0; i < AI_MOVES; ++i) {
        const Move *x = &m->moves[i];
        int d, p;
        if (!x->pp || !x->category || ((m->flags & AI_CHOICE_LOCK) && m->last_move != x->id)) continue;
        d = min_i(2*t->max_hp, omni_ai_damage(v,m,t,x,side)) * ai_accuracy(v,m,t,x) / 100;
        if ((x->flags & AI_CHARGE) && m->item != I_POWERHERB && !sunny(v->weather)) d /= 2;
        p = ai_priority(v,m,x);
        if (d > best || (d == best && p > pr)) { best = d; pr = p; }
    }
    if (priority) *priority = pr;
    return best;
}

int ai_hazards(const View *v, const Mon *m, int side) {
    const Party *p = &v->side[side];
    int loss = 0;
    if (m->item == I_HEAVYDUTYBOOTS || ability(m) == A_MAGICGUARD) return 0;
    if (p->rocks) {
        int a = m->tera && m->tera != AI_STELLAR ? m->tera : m->types[0];
        int b = m->tera && m->tera != AI_STELLAR ? 0 : m->types[1];
        loss = max_i(1,m->max_hp * omni_ai_effectiveness(v->gen,AI_ROCK,a) *
                       omni_ai_effectiveness(v->gen,AI_ROCK,b) / 128);
    }
    if (p->spikes && grounded(v,m)) loss += max_i(1,m->max_hp / (p->spikes >= 3 ? 4 : p->spikes == 2 ? 6 : 8));
    return loss;
}
