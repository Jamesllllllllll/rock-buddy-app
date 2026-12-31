import { useMemo, useState } from 'react';
import { columns, defaults, palettes, type Settings } from './frame';
import { cssProblem, layout, type Theme } from './layout';
import { tableFonts } from '../ui/ScoreColumns';

export const groups = ['Appearance', 'Layout', 'Columns'] as const;
export type Group = typeof groups[number];
type Values = Partial<Settings> & { theme?: Theme };
type Preset = { id: string; name: string; original: Values; value: Values; custom: boolean };
type Selection = Record<Group, string>;
type Designs = {
    presets: Record<Group, Preset[]>;
    selected: Selection;
};

const fields: Record<Group, (keyof Values)[]> = {
    Appearance: [...Object.keys(palettes.Glass) as (keyof Settings)[], 'borderWidth', 'highlightRow', 'font', 'size', 'theme'],
    Layout: ['song', 'stats', 'progress', 'smoothProgress', 'rows', 'table', 'headingRow'],
    Columns: ['order', 'hidden', 'widths'],
};

// Keep each edit in its own group, including when importing older, flat settings.
function pick(group: Group, source: Values): Values {
    return Object.fromEntries(fields[group].filter(key => source[key] !== undefined).map(key => [key, source[key]]));
}

export function validSize(t: Theme) {
    return Number.isInteger(t.width) && t.width >= 100 && t.width <= 4096 &&
        Number.isInteger(t.height) && t.height >= 50 && t.height <= 4096 &&
        Number.isInteger(t.rows) && t.rows >= 1 && t.rows <= 30;
}

function valid(s: Settings & { theme?: Theme }) {
    const range = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
    return typeof s.highlightRow === 'boolean' && range(s.size, 12, 40) && range(s.rows, 1, 30) && range(s.opacity, 0, 100) &&
        range(s.borderWidth, 0, 4) && Object.hasOwn(tableFonts, s.font) &&
        Object.keys(palettes.Glass).every(k => k === 'opacity' || /^#[0-9a-f]{6}$/i.test(String(s[k as keyof Settings]))) &&
        Array.isArray(s.order) && s.order.length === columns.length &&
        columns.every(c => s.order.includes(c) && range(s.widths?.[c], 48, 800)) &&
        Array.isArray(s.hidden) && s.hidden.every(c => columns.includes(c)) &&
        fields.Layout.every(k => k === 'rows' || typeof s[k] === 'boolean') &&
        (!s.theme || (validSize(s.theme) && typeof s.theme.css === 'string' && !cssProblem(s.theme.css)));
}

function read(key: string) {
    try {
        return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
        return null;
    }
}

function preset(id: string, name: string, value: Values, original = value, custom = false): Preset {
    return { id, name, value, original, custom };
}

function unique(name: string, list: { name: string }[]) {
    let next = name;
    for (let i = 2; list.some(item => item.name.toLowerCase() === next.toLowerCase()); i++) {
        next = name + ' ' + i;
    }
    return next;
}

function darkPreset() {
    return preset('Default', 'Default', pick('Appearance', defaults));
}

// Import both generations of styles once. Leave the original keys untouched for rollback.
function migrate(id: number): Designs {
    const saved = read('obs-overlay-v1:' + id);
    const legacyStyle = { ...defaults, ...palettes.Glass, font: 'system' as const, borderWidth: 1, highlightRow: false };
    const s: Settings = saved && valid({ ...legacyStyle, ...saved }) ? { ...legacyStyle, ...saved } : defaults;
    const appearance = pick('Appearance', s);
    const styles = Object.entries(palettes).map(([name, colors]) => {
        if (name === 'Default') {
            return darkPreset();
        }
        const base = pick('Appearance', { ...legacyStyle, ...colors });
        const value = s === defaults ? base : { ...base, font: s.font, size: s.size };
        return preset(name, name, value, base);
    });
    let selected: Preset | undefined;
    if (s !== defaults && Array.isArray(saved.presets?.items)) {
        for (const item of saved.presets.items) {
            if (!item?.name || typeof item.name !== 'string' || !valid({ ...s, ...item.value }) ||
                !valid({ ...s, ...item.original })) continue;
            const current = pick('Appearance', { ...s, ...item.value });
            const existing = styles.find(p => p.name === item.name && p.id !== 'Default');
            if (existing) {
                existing.value = current;
            } else {
                const original = pick('Appearance', { ...s, ...item.original });
                styles.push(preset(crypto.randomUUID(), unique(item.name, styles), current, original, true));
            }
            if (item.name === saved.presets.active) {
                selected = existing ?? styles.at(-1);
            }
        }
    }
    selected ??= styles.find(p => JSON.stringify(p.value) === JSON.stringify(appearance));
    if (!selected) {
        selected = preset(crypto.randomUUID(), unique('My style', styles), appearance, appearance, true);
        styles.push(selected);
    }
    const standard = pick('Layout', defaults);
    const standardColumns = pick('Columns', defaults);
    const presets = {
        Appearance: styles,
        Layout: [
            preset('main', 'Standard', pick('Layout', s), standard),
            preset('compact', 'Compact', { ...standard, rows: 3 }),
            preset('recap', 'Final stats', { ...standard, rows: 6, progress: false }),
        ],
        Columns: [
            preset('main', 'Standard', pick('Columns', s), standardColumns),
            preset('short', 'Essentials', { ...standardColumns, hidden: [...defaults.hidden, 'streak'] }),
        ],
    };
    let chosen: Selection = { Appearance: selected.id, Layout: 'main', Columns: 'main' };
    const legacy = read('obs-templates-v1:' + id);
    if (Array.isArray(legacy?.themes)) {
        for (const theme of legacy.themes as Theme[]) {
            if (!theme || typeof theme.name !== 'string' || !theme.name.trim() || !valid({ ...defaults, theme })) continue;
            const key = crypto.randomUUID();
            const name = unique(theme.name, styles);
            const style = { ...pick('Appearance', defaults), theme };
            styles.push(preset(key, name, style, style, true));
            const settings = { ...standard, rows: theme.rows };
            presets.Layout.push(preset(key, unique(name, presets.Layout), settings, settings, true));
            if (!presets.Columns.some(p => p.id === 'css')) {
                presets.Columns.push(preset('css', 'Original CSS columns', standardColumns));
            }
            if (theme.id === legacy.active) chosen = { Appearance: key, Layout: key, Columns: 'css' };
        }
    }
    return { presets, selected: chosen };
}

function load(id: number, key: string): Designs {
    const saved = read(key) ?? read('obs-designs-v2:' + id);
    // Keep the manual selection and preset library from the multi-overlay preview.
    const overlays = Array.isArray(saved?.overlays) ? saved.overlays : [];
    const active = saved?.selected ?? overlays.find((o: { id: string }) => o?.id === saved.manual) ?? overlays[0];
    const presets: Designs['presets'] = saved?.presets;
    if (active && groups.every(group => Array.isArray(presets?.[group]) &&
        presets[group].every(p => p?.id && typeof p.name === 'string' && p.value && p.original &&
            valid({ ...defaults, ...p.value }) && valid({ ...defaults, ...p.original })) &&
        presets[group].some(p => p.id === active[group]))) {
        // Add the new built-in to existing libraries without replacing a saved look.
        if (!presets.Appearance.some(p => p.id === 'Default')) {
            const builtIn = darkPreset();
            builtIn.name = unique(builtIn.name, presets.Appearance);
            presets.Appearance.unshift(builtIn);
        }
        const { Appearance, Layout, Columns } = active;
        return { presets, selected: { Appearance, Layout, Columns } };
    }
    return migrate(id);
}

export function resolve({ selected, presets }: Designs) {
    const values = (group: Group) => presets[group].find(p => p.id === selected[group])!.value;
    const { theme, ...settings } = {
        ...defaults, highlightRow: false, ...values('Appearance'), ...values('Layout'), ...values('Columns'),
    };
    return { settings, theme: theme && { ...theme, rows: settings.rows } };
}

export function usePresets(id: number) {
    const key = 'obs-presets-v3:' + id;
    const [designs, setDesigns] = useState(() => load(id, key));
    const [error, setError] = useState('');

    function save(patch: Partial<Designs>) {
        const next = { ...designs, ...patch };
        try {
            localStorage.setItem(key, JSON.stringify(next));
            setError('');
        } catch {
            setError('Could not save these changes for next time.');
        }
        setDesigns(next);
    }

    const resolved = useMemo(() => resolve(designs), [designs]);
    return { designs, save, error, ...resolved };
}

export function editorFor({ designs, save, settings, theme }: ReturnType<typeof usePresets>, group: Group) {
    const { presets } = designs;
    const items = presets[group];
    const selected = items.find(item => item.id === designs.selected[group])!;

    function select(id: string, next = items) {
        save({
            selected: { ...designs.selected, [group]: id },
            presets: { ...presets, [group]: next },
        });
    }

    function replace(p: Preset) {
        save({ presets: { ...presets, [group]: items.map(item => item === selected ? p : item) } });
    }

    function create(name: string, css: boolean) {
        const id = crypto.randomUUID();
        const value = { ...selected.value };
        if (group === 'Appearance') {
            if (css) {
                const base = layout(settings, 'las', theme);
                value.theme = { id, name, width: base.width, height: base.height, rows: settings.rows, css: base.css };
            } else {
                delete value.theme;
            }
        }
        select(id, [...items, preset(id, name, value, value, true)]);
    }

    return {
        settings, theme, items, selected, select, create,
        change: (patch: Values) => replace({ ...selected, value: { ...selected.value, ...pick(group, patch) } }),
        modified: JSON.stringify(selected.value) !== JSON.stringify(selected.original),
        reset: () => replace({ ...selected, value: selected.original }),
        rename: (name: string) => replace({ ...selected, name }),
        remove: () => {
            if (selected.custom) select(items[0].id, items.filter(item => item !== selected));
        },
    };
}
