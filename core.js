// Aug optimizer logic: inventory parsing, scoring, filters, optimization. No DOM access here.

export const CLASSES = [
    ['WAR', 'Warrior'], ['CLR', 'Cleric'], ['PAL', 'Paladin'], ['RNG', 'Ranger'],
    ['SHD', 'Shadow Knight'], ['DRU', 'Druid'], ['MNK', 'Monk'], ['BRD', 'Bard'],
    ['ROG', 'Rogue'], ['SHM', 'Shaman'], ['NEC', 'Necromancer'], ['WIZ', 'Wizard'],
    ['MAG', 'Magician'], ['ENC', 'Enchanter'], ['BST', 'Beastlord'], ['BER', 'Berserker'],
];
export const ALL_CLASSES = 65535;

// Worn rows appear in the inventory file in this order, which is also the EQ slot number
export const WORN_SLOTS = [
    'Charm', 'Left Ear', 'Head', 'Face', 'Right Ear', 'Neck', 'Shoulders', 'Arms', 'Back',
    'Left Wrist', 'Right Wrist', 'Range', 'Hands', 'Primary', 'Secondary', 'Left Finger',
    'Right Finger', 'Chest', 'Legs', 'Feet', 'Waist', 'Power Source', 'Ammo',
];
const PRIMARY_SLOT = 13;
const SECONDARY_SLOT = 14;
const FEET_SLOT = 19;
const LAST_AUG_SLOT = 20;

export const STATS = [
    ['ac', 'AC'], ['hp', 'HP'], ['mana', 'Mana'], ['end', 'End'], ['atk', 'ATK'],
    ['hsta', 'HSta'], ['hstr', 'HStr'], ['hdex', 'HDex'], ['hagi', 'HAgi'], ['hwis', 'HWis'],
    ['hint', 'HInt'], ['hcha', 'HCha'], ['cv', 'Clairvoyance'], ['heal', 'Heal Amt'], ['sd', 'Spell Dmg'],
    ['hpregen', 'HP Regen'], ['mregen', 'Mana Regen'], ['eregen', 'End Regen'],
];

// What a sympathetic proc (focus that fires a spell on cast) does; casters rank weapon sockets by it
export const SYMPATHETIC_KINDS = [['dmg', 'Damage'], ['heal', 'Healing'], ['mana', 'Mana return'], ['hate', 'Aggro reduction']];
const CLASS_SYMPATHETIC = { WIZ: 'dmg', MAG: 'hate', NEC: 'mana', CLR: 'heal', DRU: 'heal', SHM: 'heal' };

// Rangers shoot their bow, so its sockets rank by damage; for everyone else a bow is a stat slot
export function classBow(code) {
    return { bowDamage: code === 'RNG' };
}

// Classes that can wear everything you have on; worn gear has to be usable by your class
export function classesFromGear(inventory, hosts) {
    let mask = ALL_CLASSES;
    for (const item of inventory.worn) {
        const classes = hosts[item.itemId]?.[7];
        if (classes) mask &= classes;
    }
    return mask === ALL_CLASSES ? [] : CLASSES.filter((_, index) => hasBit(mask, index)).map(([code]) => code);
}

export function classSympathetic(code) {
    return { sympathetic: code in CLASS_SYMPATHETIC, sympatheticKind: CLASS_SYMPATHETIC[code] || 'dmg' };
}

// EQ item types: 0 1HS, 1 2HS, 2 1HP, 3 1HB, 4 2HB, 5 bow, 8 shield, 35 2HP, 45 H2H
const WEAPON_TYPES = new Set([0, 1, 2, 3, 4, 5, 35, 45]);
const TWO_HAND_TYPES = [1, 4, 35];
const SHIELD_TYPE = 8;
const BOW_TYPE = 5;
// Two-handed weapons in reach carry a type 8 socket
const TWO_HAND_AUG_TYPE = 8;

// Gear restriction code -> label and the gear item types it fits. 1 (armor) is anything but weapons and shields.
export const RESTRICTIONS = {
    0: { label: 'Any' },
    1: { label: 'Armor' },
    2: { label: 'Weapons', hostTypes: WEAPON_TYPES },
    3: { label: '1H weapons', hostTypes: new Set([0, 2, 3, 45]) },
    4: { label: '2H weapons', hostTypes: new Set([1, 4, 35]) },
    5: { label: '1H slash', hostTypes: new Set([0]) },
    6: { label: '1H blunt', hostTypes: new Set([3]) },
    7: { label: '1H pierce', hostTypes: new Set([2]) },
    8: { label: 'Hand to hand', hostTypes: new Set([45]) },
    9: { label: '2H slash', hostTypes: new Set([1]) },
    10: { label: '2H blunt', hostTypes: new Set([4]) },
    11: { label: '2H pierce', hostTypes: new Set([35]) },
    12: { label: 'Bows', hostTypes: new Set([5]) },
    13: { label: 'Shields', hostTypes: new Set([SHIELD_TYPE]) },
    14: { label: '1HS/1HB/H2H', hostTypes: new Set([0, 3, 45]) },
    15: { label: '1HB/H2H', hostTypes: new Set([3, 45]) },
};

export const SPELL_AUG_TYPE = 3;
// Type 14 augs carry only purity; they belong in the visible armor slots
export const PURITY_AUG_TYPE = 14;
export const PURITY_TARGET = 25;
const VISIBLE_SLOTS = new Set([2, 7, 9, 10, 12, 17, 18, 19]);
export const ALL_ERAS = -1;
const OPTION_LIMIT = 40;

const statOf = (aug, stat) => aug?.s?.[stat] || 0;
const counted = (aug, stat, room) => (room && stat in room ? Math.min(statOf(aug, stat), Math.max(0, room[stat])) : statOf(aug, stat));

// Negative when tiebreak values a beat b, comparing the first tiebreak stat first
function compareTiebreak(a = [], b = []) {
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
        if ((a[index] || 0) !== (b[index] || 0)) return (b[index] || 0) - (a[index] || 0);
    }
    return 0;
}

// Tiebreak values as a bonus far smaller than any real score difference, for the assignment's gains
const tieBonus = (tiebreak = []) => tiebreak.reduce((total, value, index) => total + value * 1e-5 * 1e-3 ** index, 0);
// After tiebreaks, the aug already in the socket wins, so no pointless swaps
const STAY_BONUS = 1e-9;
const compareOptions = (a, b) => b.score - a.score || compareTiebreak(a.tb, b.tb) || Number(Boolean(b.isCurrent)) - Number(Boolean(a.isCurrent));

export const hasBit = (mask, bit) => Math.floor(mask / 2 ** bit) % 2 === 1;

export function typesFromMask(mask) {
    const types = [];
    for (let type = 1; type <= 30; type++) if (hasBit(mask, type - 1)) types.push(type);
    return types;
}

export function classList(classes) {
    if (classes === ALL_CLASSES) return 'ALL';
    return CLASSES.filter((_, index) => hasBit(classes, index)).map(([code]) => code).join(' ');
}

export function restrictionLabel(code) {
    return RESTRICTIONS[code]?.label ?? String(code);
}

function restrictionFits(code, hostType) {
    if (hostType === undefined || code === 0) return true;
    if (code === 1) return !WEAPON_TYPES.has(hostType) && hostType !== SHIELD_TYPE;
    const restriction = RESTRICTIONS[code];
    return !restriction?.hostTypes || restriction.hostTypes.has(hostType);
}

// A socket on a real item has one hostType; the 2-hander what-if accepts any two-handed weapon type.
function gearFits(code, socket) {
    if (socket.hostTypes) return socket.hostTypes.some((hostType) => restrictionFits(code, hostType));
    return restrictionFits(code, socket.hostType);
}

// Inventory file from /outputfile inventory: tab-separated Location, Name, ID, Count, Slots.
export function parseInventory(text) {
    const worn = [];
    const owned = new Map();
    let wornIndex = -1;
    for (const line of text.split(/\r?\n/)) {
        if (line.startsWith('KeyRing')) break;
        const [location, name, idText, countText] = line.split('\t');
        const id = Number(idText);
        if (!location || location === 'Location' || !Number.isFinite(id)) continue;
        const socketMatch = location.match(/^([^-]+)-Slot(\d+)$/);
        const isBagOrBank = /^(General|Bank|SharedBank|Personal-Depot)/.test(location);
        if (!isBagOrBank && !socketMatch && location !== 'Held') {
            wornIndex += 1;
            worn.push({ slot: wornIndex, location, itemId: id, itemName: name, augs: [] });
        } else if (socketMatch && !isBagOrBank && worn.length) {
            const item = worn[worn.length - 1];
            item.augs.push({ index: Number(socketMatch[2]), id, name: id ? name : null });
        } else if (isBagOrBank && id) {
            const where = location.startsWith('General') ? 'Bags' : location.startsWith('SharedBank') ? 'Shared bank'
                : location.startsWith('Personal-Depot') ? 'Depot' : 'Bank';
            const entries = owned.get(id) || [];
            entries.push({ where, count: Number(countText) || 1 });
            owned.set(id, entries);
        }
    }
    return { worn, owned };
}

export class Optimizer {
    constructor(data) {
        this.augs = data.augs;
        this.hosts = data.hosts;
        this.spells = data.spells;
        this.gear = data.gear || {};
        this.gearStats = data.meta.gearStats || [];
        this.expansions = data.meta.expansions;
        this.byId = new Map(this.augs.map((aug) => [aug.id, aug]));
        this.expansionByCode = new Map(this.expansions.map((expansion) => [expansion.c, expansion]));
    }

    // Known expansion (if any) and era cap. Event augs keep their level-based era.
    effective(aug) {
        const code = aug.x || null;
        return { code, era: aug.e, isEvent: Boolean(code && this.expansionByCode.get(code)?.ev) };
    }

    eraLabel(cap) {
        if (cap === 0) return 'No level req';
        const codes = this.expansions.filter((expansion) => expansion.cap === cap && !expansion.ev).map((e) => e.c);
        return `${cap} (${codes.join(', ')})`;
    }

    weightsFor(profile, settings) {
        if (profile === 'weapon') return settings.sympathetic ? { sympathetic: settings.sympatheticKind } : { dmg: 1 };
        if (profile === 'bow' && settings.bowDamage) return { dmg: 1 };
        const weights = { ...settings.weights };
        // A blank shield AC weight means shields use the normal AC weight
        if (profile === 'shield' && Number.isFinite(settings.shieldAc)) weights.ac = settings.shieldAc;
        return weights;
    }

    // room holds how many more points of each capped stat still count; points past a cap are worth nothing
    static score(aug, weights, room) {
        if (weights.sympathetic) return aug.sy?.[0] === weights.sympathetic ? aug.sy[1] : 0;
        let total = 0;
        for (const [stat, weight] of Object.entries(weights)) total += counted(aug, stat, room) * (weight || 0);
        return total;
    }

    // Stats listed with a weight of 0 break ties, in the order they're listed
    static tiebreak(aug, settings, room) {
        return Object.entries(settings.weights || {}).filter(([, weight]) => !weight).map(([stat]) => counted(aug, stat, room));
    }

    itemStats(itemId) {
        const stats = {};
        (this.gear[itemId] || []).forEach((value, index) => { if (value) stats[this.gearStats[index]] = value; });
        return stats;
    }

    // Stats from worn gear and the augs in it, per item and in total. Augs not in our data count as 0.
    statTotals(inventory) {
        const totals = {};
        const rows = inventory.worn.filter((item) => item.slot < WORN_SLOTS.length).map((item) => {
            const stats = this.itemStats(item.itemId);
            const augs = item.augs.filter((aug) => aug.id).map((aug) => this.byId.get(aug.id) || { id: aug.id, n: aug.name, unknown: true });
            const combined = { ...stats };
            for (const aug of augs) {
                for (const [stat, value] of Object.entries(aug.s || {})) if (stat !== 'dmg') combined[stat] = (combined[stat] || 0) + value;
            }
            for (const [stat, value] of Object.entries(combined)) totals[stat] = (totals[stat] || 0) + value;
            return { item, slotName: WORN_SLOTS[item.slot] || item.location, stats, augs, combined };
        });
        return { totals, rows };
    }

    // Room left under each cap the user set, or null when there are none
    capRoom(inventory, settings) {
        const caps = Object.entries(settings.caps || {}).filter(([, cap]) => Number.isFinite(cap));
        if (!caps.length || !inventory) return null;
        const { totals } = this.statTotals(inventory);
        return Object.fromEntries(caps.map(([stat, cap]) => [stat, cap - (totals[stat] || 0)]));
    }

    // Shared filters: class, level, era, events and ignored augs. Era, events and ignoring are about getting
    // new augs, so augs you already own (settings.ownedIds) skip them.
    passesFilters(aug, settings, maxLevel) {
        if (settings.myClassOnly && !hasBit(aug.c, settings.classIndex)) return false;
        if (maxLevel > 0 && aug.l > maxLevel) return false;
        // Augs in sockets the optimizer doesn't manage stay where they are, so they aren't available
        if (settings.copies && !settings.copies.get(aug.id)) return false;
        if (settings.ownedIds?.has(aug.id)) return true;
        if (settings.ownedOnly) return false;
        if (settings.ignored?.has(aug.id)) return false;
        const { era, isEvent } = this.effective(aug);
        if (isEvent && !settings.includeEvents) return false;
        if (settings.eraCap === ALL_ERAS) return true;
        return settings.andOlder ? era <= settings.eraCap : era === settings.eraCap;
    }

    // Top augs for a mask of slot types, best score first. socket narrows to what fits that socket.
    rank(typeMask, settings, maxLevel, socket, limit = OPTION_LIMIT, room = null) {
        const weights = this.weightsFor(socket?.profile, settings);
        const tiebreakWeights = this.weightsFor(null, settings);
        const rows = [];
        for (const aug of this.augs) {
            if ((aug.t & typeMask) === 0) continue;
            if (socket && (!hasBit(aug.sl, socket.slot) || !gearFits(aug.r, socket))) continue;
            const score = Optimizer.score(aug, weights, room);
            if (score <= 0 || !this.passesFilters(aug, settings, maxLevel)) continue;
            rows.push({ aug, score, tiebreak: Optimizer.score(aug, tiebreakWeights, room), tb: Optimizer.tiebreak(aug, settings, room) });
        }
        rows.sort((a, b) => b.score - a.score || b.tiebreak - a.tiebreak || compareTiebreak(a.tb, b.tb) || a.aug.n.localeCompare(b.aug.n));
        return rows.slice(0, limit);
    }

    sockets(inventory) {
        const sockets = [];
        for (const item of inventory.worn) {
            if (item.slot > LAST_AUG_SLOT) continue;
            const host = this.hosts[item.itemId];
            const hostType = host ? host[0] : undefined;
            let profile = null;
            if (hostType === SHIELD_TYPE) profile = 'shield';
            else if (hostType === BOW_TYPE) profile = 'bow';
            else if (WEAPON_TYPES.has(hostType) || (hostType === undefined && item.slot === PRIMARY_SLOT)) profile = 'weapon';
            for (const aug of item.augs) {
                const augType = host ? host[aug.index] : 0;
                if (!augType) continue;
                sockets.push({
                    slot: item.slot, slotName: WORN_SLOTS[item.slot], itemName: item.itemName, hostType, profile, augType,
                    currentId: aug.id || null, currentName: aug.name,
                });
            }
        }
        // Primary and secondary go last
        const order = (socket) => (socket.slot === PRIMARY_SLOT || socket.slot === SECONDARY_SLOT ? socket.slot + 100 : socket.slot);
        return sockets.sort((a, b) => order(a) - order(b) || a.augType - b.augType);
    }

    // An option's "limited use" key: its lore group, or with only owned augs, the aug itself
    static optionKey(option) {
        return option.key ?? option.aug.k ?? null;
    }

    // How many sockets can share a key: one for a lore group, otherwise the copies you have
    static keyLimit(option, settings) {
        if (!settings.copies) return option.aug.k ? 1 : Infinity;
        return option.aug.k ? Math.min(1, settings.copies.get(option.aug.id) || 0) : settings.copies.get(option.aug.id) || 0;
    }

    // Augs in your bags, bank or depot, or worn anywhere
    ownedIds(inventory) {
        const ids = new Set(inventory.owned.keys());
        for (const item of inventory.worn) for (const aug of item.augs) if (aug.id) ids.add(aug.id);
        return ids;
    }

    socketOptions(socket, settings) {
        const weights = this.weightsFor(socket.profile, settings);
        const mask = 2 ** (socket.augType - 1);
        const options = this.rank(mask, settings, settings.level, socket, OPTION_LIMIT, socket.room)
            .map((row) => ({ aug: row.aug, score: row.score, tb: row.tb }));
        // Other sockets may fill the caps, so the best augs with no room left are candidates too
        if (socket.room) {
            const full = Object.fromEntries(Object.keys(socket.room).map((stat) => [stat, 0]));
            const listed = new Set(options.map((option) => option.aug.id));
            for (const row of this.rank(mask, settings, settings.level, socket, OPTION_LIMIT, full)) {
                if (!listed.has(row.aug.id)) {
                    options.push({ aug: row.aug, score: Optimizer.score(row.aug, weights, socket.room), tb: Optimizer.tiebreak(row.aug, settings, socket.room) });
                }
            }
        }
        if (socket.currentId) {
            const aug = this.byId.get(socket.currentId) || { id: socket.currentId, n: socket.currentName, s: {} };
            let current = options.find((option) => option.aug.id === socket.currentId);
            if (!current) {
                current = { aug, score: Optimizer.score(aug, weights, socket.room), tb: Optimizer.tiebreak(aug, settings, socket.room) };
                options.push(current);
            }
            current.isCurrent = true;
            socket.current = current;
        }
        if (settings.copies) for (const option of options) option.key = option.aug.k || `id:${option.aug.id}`;
        return options.sort(compareOptions);
    }

    // Each socket can take its best option without an "only once" key freely. Lore groups can be used
    // once across all sockets, so deciding which socket gets each is an assignment problem.
    assign(targets, settings) {
        const keys = [];
        const keyIndex = new Map();
        const gain = [];
        targets.forEach((socket, index) => {
            socket.options = this.socketOptions(socket, settings);
            socket.base = socket.options.find((option) => !Optimizer.optionKey(option)) || null;
            socket.bestByKey = new Map();
            for (const option of socket.options) {
                const key = Optimizer.optionKey(option);
                if (!key) continue;
                // Each copy is its own column, so the assignment uses an aug at most that many times
                const copies = Math.min(Optimizer.keyLimit(option, settings), targets.length);
                for (let copy = 0; copy < copies; copy++) {
                    const column = copies > 1 ? `${key}#${copy}` : key;
                    if (!socket.bestByKey.has(column)) socket.bestByKey.set(column, option);
                }
            }
            gain[index] = new Map();
            for (const [key, option] of socket.bestByKey) {
                // Taken as differences so tiebreaks and the stay bonus survive large scores
                const edge = (option.score - (socket.base?.score || 0)) + (tieBonus(option.tb) - tieBonus(socket.base?.tb))
                    + (option.isCurrent ? STAY_BONUS : 0);
                if (edge <= 0) continue;
                if (!keyIndex.has(key)) {
                    keys.push(key);
                    keyIndex.set(key, keys.length);
                }
                gain[index].set(keyIndex.get(key), edge);
            }
        });
        const match = maxWeightMatching(targets.length, keys.length, gain);
        targets.forEach((socket, index) => {
            const column = match.get(index);
            socket.choice = (column ? socket.bestByKey.get(keys[column - 1]) : socket.base) || null;
        });
    }

    optimize(inventory, baseSettings) {
        const settings = { ...baseSettings, ownedIds: this.ownedIds(inventory) };
        const all = this.sockets(inventory);
        const targets = all.filter((socket) => socket.augType !== SPELL_AUG_TYPE && socket.augType !== PURITY_AUG_TYPE);
        const bagCount = new Map([...inventory.owned].map(([id, entries]) => [id, entries.reduce((total, entry) => total + entry.count, 0)]));
        if (settings.ownedOnly) {
            settings.copies = new Map(bagCount);
            for (const socket of targets) if (socket.currentId) settings.copies.set(socket.currentId, (settings.copies.get(socket.currentId) || 0) + 1);
        }
        const room = this.capRoom(inventory, settings);
        // A socket's room is what's left with that socket emptied
        if (room) {
            for (const socket of targets) {
                const current = this.byId.get(socket.currentId);
                socket.room = Object.fromEntries(Object.entries(room).map(([stat, left]) => [stat, left + statOf(current, stat)]));
            }
        }
        this.assign(targets, settings);
        if (room) this.settleCaps(targets, settings);
        if (settings.feetAc) this.feetAc(targets, settings);

        // Where each new aug comes from: a spare copy in your bags, then one taken out of a slot that's
        // getting something else (lore augs always come from where they're worn), otherwise it's farmed.
        // The slot giving up a moved aug shows where it went; its own loss is paid back there.
        const usedBy = new Map();
        const freed = new Map();
        for (const socket of targets) {
            if (socket.currentId && !socket.choice?.isCurrent) freed.set(socket.currentId, [...(freed.get(socket.currentId) || []), socket]);
        }
        for (const socket of targets) {
            const choice = socket.choice;
            if (!choice) continue;
            const key = Optimizer.optionKey(choice);
            if (key) usedBy.set(key, socket.slotName);
            if (choice.isCurrent) continue;
            const id = choice.aug.id;
            if (!choice.aug.k && bagCount.get(id) > 0) {
                bagCount.set(id, bagCount.get(id) - 1);
                choice.owned = inventory.owned.get(id);
                continue;
            }
            const source = freed.get(id)?.shift();
            if (source) {
                choice.movedFrom = source.slotName;
                source.movedTo = socket.slotName;
                source.movedToSocket = socket;
                socket.moveSource = source;
            } else choice.owned = inventory.owned.get(id) || null;
        }
        for (const socket of targets) socket.usedBy = usedBy;
        return {
            sockets: targets,
            twoHand: this.twoHandWhatIf(targets, inventory, settings),
            spellSockets: all.filter((socket) => socket.augType === SPELL_AUG_TYPE),
        };
    }

    // The assignment scores each socket as if it alone used the room under a cap. Re-pick each socket
    // against what the others now add until nothing changes; every change raises the total, so it ends.
    settleCaps(targets, settings) {
        const roomFor = (socket) => {
            const room = { ...socket.room };
            for (const other of targets) {
                if (other === socket) continue;
                for (const stat of Object.keys(room)) room[stat] -= statOf(other.choice?.aug, stat) - statOf(other.current?.aug, stat);
            }
            return room;
        };
        const rescore = (socket) => {
            const weights = this.weightsFor(socket.profile, settings);
            const room = roomFor(socket);
            for (const option of socket.options) {
                option.score = Optimizer.score(option.aug, weights, room);
                option.tb = Optimizer.tiebreak(option.aug, settings, room);
            }
        };
        for (let pass = 0, moved = true; moved && pass < 20; pass++) {
            moved = false;
            for (const socket of targets) {
                rescore(socket);
                const uses = new Map();
                for (const other of targets) {
                    const key = other !== socket && other.choice && Optimizer.optionKey(other.choice);
                    if (key) uses.set(key, (uses.get(key) || 0) + 1);
                }
                let best = socket.choice;
                for (const option of socket.options) {
                    const key = Optimizer.optionKey(option);
                    if (key && (uses.get(key) || 0) >= Optimizer.keyLimit(option, settings)) continue;
                    const better = best ? option.score - best.score || -compareTiebreak(option.tb, best.tb) : option.score;
                    if (better > 0) best = option;
                }
                if (best !== socket.choice) {
                    socket.choice = best;
                    moved = true;
                }
            }
        }
        for (const socket of targets) {
            rescore(socket);
            socket.options.sort(compareOptions);
        }
    }

    // Some classes hit harder with more AC on their boots. Swaps chosen augs between stat sockets so Feet
    // holds the highest-AC ones; the same augs are used, so totals and caps don't change.
    feetAc(targets, settings) {
        const statSocket = (socket) => !socket.profile || (socket.profile === 'bow' && !settings.bowDamage);
        const fits = (option, socket) => !option || (option.aug.t
            && hasBit(option.aug.t, socket.augType - 1) && hasBit(option.aug.sl, socket.slot) && gearFits(option.aug.r, socket));
        const optionFor = (socket, option) => {
            if (!option) return null;
            const found = socket.options.find((candidate) => candidate.aug.id === option.aug.id);
            if (found) return found;
            const made = { aug: option.aug, score: Optimizer.score(option.aug, this.weightsFor(socket.profile, settings), socket.room),
                tb: Optimizer.tiebreak(option.aug, settings, socket.room) };
            if (settings.copies) made.key = option.aug.k || `id:${option.aug.id}`;
            return made;
        };
        const others = targets.filter((socket) => socket.slot !== FEET_SLOT && statSocket(socket));
        for (const feet of targets.filter((socket) => socket.slot === FEET_SLOT && statSocket(socket))) {
            let best = null;
            for (const other of others) {
                if (statOf(other.choice?.aug, 'ac') <= statOf((best || feet).choice?.aug, 'ac')) continue;
                if (fits(other.choice, feet) && fits(feet.choice, other)) best = other;
            }
            if (!best) continue;
            [feet.choice, best.choice] = [optionFor(feet, best.choice), optionFor(best, feet.choice)];
        }
    }

    // Turns an optimize() result into steps: chains of moves (an aug moved out of one slot sets off a run
    // of swaps whose gain only makes sense as a whole) and simple one-slot upgrades.
    static swapPlan(sockets) {
        const gainOf = (socket) => (socket.choice?.score || 0) - (socket.current?.score || 0);
        const changed = (socket) => socket.choice && !socket.choice.isCurrent;
        const fillStep = (socket) => ({
            kind: 'fill', socket, aug: socket.choice?.aug || null, owned: socket.choice?.owned || null, gain: gainOf(socket),
        });
        const chains = [];
        const visited = new Set();
        const walk = (start, isCycle) => {
            const steps = [];
            let socket = start;
            while (socket && !visited.has(socket)) {
                visited.add(socket);
                const source = socket.moveSource;
                if (source) {
                    steps.push({ kind: 'move', aug: socket.choice.aug, from: source, to: socket, replaces: steps.length ? null : socket.current?.aug, gain: gainOf(socket) });
                    socket = source;
                } else {
                    steps.push(fillStep(socket));
                    socket = null;
                }
            }
            const members = steps.flatMap((step) => (step.kind === 'move' ? [step.to] : [step.socket]));
            chains.push({
                steps, isCycle,
                net: steps.reduce((total, step) => total + step.gain, 0),
                // Every changed slot that held an aug needs it removed first
                distillers: members.filter((socket) => socket.current).length,
                farm: steps.filter((step) => step.kind === 'fill' && step.aug && !step.owned).length,
            });
        };
        // A chain starts at the slot that receives a moved aug while its own aug isn't moved anywhere
        for (const socket of sockets) if (socket.moveSource && !socket.movedToSocket) walk(socket, false);
        // Whatever is left of the moves is a closed swap (A to B, B to A)
        for (const socket of sockets) if (socket.moveSource && !visited.has(socket)) walk(socket, true);
        chains.sort((a, b) => b.net - a.net);

        const simple = sockets.filter((socket) => changed(socket) && !visited.has(socket) && !socket.movedToSocket)
            .map((socket) => ({ ...fillStep(socket), distillers: socket.current ? 1 : 0 }))
            .sort((a, b) => b.gain - a.gain);
        return { chains, simple };
    }

    // Type 14 sockets on visible armor and what to put in each to reach PURITY_TARGET. Spare purity augs in
    // bags or bank go to the emptiest slots first; otherwise the best one you could get is named.
    purityPlan(inventory, settings) {
        const ownedIds = this.ownedIds(inventory);
        const rows = this.sockets(inventory)
            .filter((socket) => socket.augType === PURITY_AUG_TYPE && VISIBLE_SLOTS.has(socket.slot))
            .map((socket) => {
                const aug = socket.currentId ? this.byId.get(socket.currentId) || { id: socket.currentId, n: socket.currentName } : null;
                return { socket, aug, purity: aug?.pu || 0 };
            });
        // Visible armor without a type 14 socket can't hold purity at all
        const withSocket = new Set(rows.map((row) => row.socket.slot));
        const noSocket = inventory.worn.filter((item) => VISIBLE_SLOTS.has(item.slot) && !withSocket.has(item.slot))
            .map((item) => ({ socket: { slot: item.slot, slotName: WORN_SLOTS[item.slot], itemName: item.itemName }, noSocket: true }));
        const fits = (aug, socket) => aug.t & (1 << (PURITY_AUG_TYPE - 1)) && hasBit(aug.sl, socket.slot) && gearFits(aug.r, socket);
        const spare = [];
        for (const [id, entries] of inventory.owned) {
            const aug = this.byId.get(id);
            if (!aug?.pu) continue;
            const count = entries.reduce((total, entry) => total + entry.count, 0);
            for (let n = 0; n < count; n++) spare.push({ aug, where: entries[0].where });
        }
        spare.sort((a, b) => b.aug.pu - a.aug.pu);
        const order = [...rows].sort((a, b) => a.purity - b.purity);
        for (const row of order) {
            if (row.purity >= PURITY_TARGET) continue;
            const index = spare.findIndex((item) => item.aug.pu > row.purity && fits(item.aug, row.socket) && item.aug.l <= settings.level);
            if (index >= 0) {
                row.fix = { ...spare[index], owned: true };
                spare.splice(index, 1);
                continue;
            }
            if (settings.ownedOnly) continue;
            const best = this.augs.filter((aug) => aug.pu > row.purity && fits(aug, row.socket)
                    && this.passesFilters(aug, { ...settings, ownedIds }, settings.level))
                .sort((a, b) => b.pu - a.pu || b.l - a.l)[0];
            if (best) row.fix = { aug: best, owned: false };
        }
        return [...order, ...noSocket];
    }

    // Best aug for a two-handed weapon you might swap to. It replaces the primary and secondary, so only
    // lore augs placed in other slots are off limits.
    twoHandWhatIf(targets, inventory, settings) {
        const socket = {
            slot: PRIMARY_SLOT, slotName: '2-Hander', itemName: 'Any two-handed weapon', hostTypes: TWO_HAND_TYPES,
            profile: 'weapon', augType: TWO_HAND_AUG_TYPE, whatIf: true,
        };
        socket.usedBy = new Map();
        for (const other of targets) {
            const key = other.choice?.aug.k;
            if (key && other.slot !== PRIMARY_SLOT && other.slot !== SECONDARY_SLOT) socket.usedBy.set(key, other.slotName);
        }
        socket.options = this.rank(2 ** (TWO_HAND_AUG_TYPE - 1), settings, settings.level, socket);
        socket.choice = socket.options.find((option) => !option.aug.k || !socket.usedBy.has(option.aug.k)) || null;
        if (socket.choice) socket.choice.owned = inventory.owned.get(socket.choice.aug.id) || null;
        return socket;
    }

    // Type 3 augs for the class: at the chosen level and era, the highest spell in each line and its augs.
    spellAugs(inventory, settings) {
        const classIndex = settings.classIndex;
        const worn = new Set(inventory.worn.flatMap((item) => item.augs.map((aug) => aug.id)).filter(Boolean));
        const lines = new Map();
        for (const aug of this.augs) {
            if (!aug.sp || aug.c === ALL_CLASSES || !hasBit(aug.c, classIndex)) continue;
            const spell = this.spells[aug.sp];
            const level = spell?.[1]?.[classIndex];
            if (!level || level === 255 || level > settings.level) continue;
            const spellExpansion = spell[2] && this.expansionByCode.get(spell[2]);
            if (spellExpansion && settings.eraCap !== ALL_ERAS && spellExpansion.cap > settings.eraCap) continue;
            const key = spell[0];
            let line = lines.get(key);
            if (!line || level > line.level) {
                line = { spell: aug.sp, level, expansion: spell[2] || null, augs: [] };
                lines.set(key, line);
            }
            if (line.spell !== aug.sp) continue;
            line.augs.push({
                aug,
                status: worn.has(aug.id) ? 'Worn' : inventory.owned.has(aug.id) ? 'Owned' : 'Missing',
                owned: inventory.owned.get(aug.id) || null,
            });
        }
        return [...lines.values()].sort((a, b) => b.level - a.level || a.spell.localeCompare(b.spell));
    }
}

// Hungarian algorithm: pairs rows with columns to maximize total gain, each column used at most once.
// gain[row] is a Map of column (1-based) -> gain. Returns Map row (0-based) -> column (1-based).
export function maxWeightMatching(rowCount, columnCount, gain) {
    // Extra zero-gain columns let any row stay unmatched
    const width = columnCount + rowCount;
    const rowPotential = new Array(rowCount + 1).fill(0);
    const columnPotential = new Array(width + 1).fill(0);
    const columnOwner = new Array(width + 1).fill(0);
    const previous = new Array(width + 1).fill(0);
    const gainOf = (row, column) => (column <= columnCount ? gain[row - 1].get(column) || 0 : 0);
    for (let row = 1; row <= rowCount; row++) {
        columnOwner[0] = row;
        let column = 0;
        const slack = new Array(width + 1).fill(Infinity);
        const used = new Array(width + 1).fill(false);
        do {
            used[column] = true;
            const owner = columnOwner[column];
            let delta = Infinity;
            let nextColumn = 0;
            for (let j = 1; j <= width; j++) {
                if (used[j]) continue;
                const cost = -gainOf(owner, j) - rowPotential[owner] - columnPotential[j];
                if (cost < slack[j]) {
                    slack[j] = cost;
                    previous[j] = column;
                }
                if (slack[j] < delta) {
                    delta = slack[j];
                    nextColumn = j;
                }
            }
            for (let j = 0; j <= width; j++) {
                if (used[j]) {
                    rowPotential[columnOwner[j]] += delta;
                    columnPotential[j] -= delta;
                } else {
                    slack[j] -= delta;
                }
            }
            column = nextColumn;
        } while (columnOwner[column] !== 0);
        do {
            const prior = previous[column];
            columnOwner[column] = columnOwner[prior];
            column = prior;
        } while (column !== 0);
    }
    const match = new Map();
    for (let column = 1; column <= columnCount; column++) {
        const row = columnOwner[column];
        if (row > 0 && gainOf(row, column) > 0) match.set(row - 1, column);
    }
    return match;
}
