import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { listMaps, mapPins } from '../api/maps';
import { useCachedQuery } from '../hooks/useCachedQuery';
import { ListSkeleton } from '../ui/ListSkeleton';
import { IconButton } from '../ui/IconButton';
const PIN_FILTERS = [
    { key: 'all', label: 'All' },
    { key: 'drop', label: 'Drops' },
    { key: 'vending_machine', label: 'Vending' },
];
function pinLabel(pin) {
    if (pin.category === 'drop') {
        return pin.tier === 'primary' ? 'Primary drop' : 'Secondary drop';
    }
    return 'Vending machine';
}
function pinGlyph(pin) {
    if (pin.category === 'drop')
        return pin.tier === 'primary' ? 'P' : 'S';
    return 'V';
}
function MapImage({ src, alt, className, fallbackId, fallbackName, }) {
    const [broken, setBroken] = useState(false);
    useEffect(() => {
        setBroken(false);
    }, [src]);
    return (_jsx("div", { className: `map-frame${className ? ` ${className}` : ''}`, children: !broken ? (_jsx("img", { src: src, alt: alt, onError: () => setBroken(true) })) : (_jsxs("div", { className: `map-art-fallback map-art-${fallbackId}`, "aria-hidden": "true", children: [_jsx("span", { className: "map-art-glyph", children: fallbackName.slice(0, 1) }), _jsx("span", { className: "map-art-title", children: fallbackName })] })) }));
}
function PinThumb({ pin, onOpen }) {
    return (_jsxs("button", { type: "button", className: "drop-thumb", onClick: onOpen, "aria-label": `Open ${pin.name}`, children: [_jsx("span", { className: `drop-tier-badge ${pin.category === 'drop'
                    ? `drop-tier-${pin.tier}`
                    : 'drop-tier-vending'}`, children: pin.category === 'drop'
                    ? pin.tier === 'primary'
                        ? 'Primary'
                        : 'Secondary'
                    : 'Vending' }), _jsx("div", { className: "drop-thumb-frame", children: _jsx("img", { src: pin.imageUrl, alt: pinLabel(pin), loading: "lazy" }) }), _jsx("strong", { children: pin.name }), _jsx("span", { children: pin.note })] }));
}
export function MapsPage() {
    const { data: mapsData, error: loadError, loading } = useCachedQuery('maps:list', listMaps);
    const maps = mapsData ?? [];
    const error = loadError && !mapsData ? 'Could not load maps from the server' : null;
    const [viewer, setViewer] = useState(null);
    const [zoom, setZoom] = useState(1);
    const [pinFilter, setPinFilter] = useState('all');
    useEffect(() => {
        if (!viewer) {
            setZoom(1);
            return;
        }
        function onKey(e) {
            if (e.key === 'Escape')
                setViewer(null);
            if (e.key === '+' || e.key === '=')
                setZoom((z) => Math.min(4, z + 0.25));
            if (e.key === '-')
                setZoom((z) => Math.max(1, z - 0.25));
            if (e.key === '0')
                setZoom(1);
        }
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = prev;
            window.removeEventListener('keydown', onKey);
        };
    }, [viewer]);
    const openOverview = (map) => {
        setZoom(1);
        setPinFilter('all');
        setViewer({ kind: 'overview', map });
    };
    const openPoi = (map, pin) => {
        setZoom(1);
        setViewer({ kind: 'poi', map, pin });
    };
    const pins = useMemo(() => (viewer ? mapPins(viewer.map) : []), [viewer]);
    const visiblePins = useMemo(() => pinFilter === 'all' ? pins : pins.filter((pin) => pin.category === pinFilter), [pins, pinFilter]);
    const viewerTitle = viewer?.kind === 'poi'
        ? `${viewer.pin.name} · ${viewer.map.name}`
        : viewer
            ? `${viewer.map.name} overview`
            : '';
    const viewerSrc = viewer?.kind === 'poi' ? viewer.pin.imageUrl : viewer?.map.imageUrl ?? '';
    const viewerNote = viewer?.kind === 'poi'
        ? `${pinLabel(viewer.pin)} · drone view · zoom for clash landing`
        : 'Full overview · tap a pin to open that location · zoom for drop / rotation plans';
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Free Fire Maps" }), _jsx("p", { children: "Team drop points & vending machines \u2014 tap a pin on the map for that location\u2019s drone view" })] }) }), _jsxs("div", { className: "content maps-page", children: [loading ? _jsx(ListSkeleton, { rows: 4 }) : null, error ? _jsx("p", { className: "error", children: error }) : null, !loading ? (_jsx(_Fragment, { children: maps.map((map, index) => (_jsxs("article", { className: "map-block", children: [_jsxs("header", { className: "map-block-head", children: [_jsx("span", { className: "list-sno", children: index + 1 }), _jsxs("div", { children: [_jsx("strong", { children: map.name }), _jsxs("span", { children: [map.theme, map.size ? ` · ${map.size}` : ''] })] }), _jsx("button", { type: "button", className: "btn btn-ghost map-fullscreen-btn", onClick: () => openOverview(map), children: "Full screen overview" })] }), _jsx("button", { type: "button", className: "map-card-preview map-block-overview", onClick: () => openOverview(map), "aria-label": `Open ${map.name} full screen overview`, children: _jsx(MapImage, { src: map.imageUrl, alt: `${map.name} full overview`, fallbackId: map.id, fallbackName: map.name }) }), _jsxs("section", { className: "drop-section", children: [_jsxs("div", { className: "drop-section-head", children: [_jsxs("div", { children: [_jsx("p", { className: "drop-eyebrow", children: "Sacred drops" }), _jsx("h3", { children: "Primary & secondary" })] }), _jsx("span", { className: "drop-count", children: "2" })] }), _jsxs("div", { className: "drop-grid drop-grid-pair", children: [_jsx(PinThumb, { pin: { ...map.primary, category: 'drop' }, onOpen: () => openPoi(map, { ...map.primary, category: 'drop' }) }), _jsx(PinThumb, { pin: { ...map.secondary, category: 'drop' }, onOpen: () => openPoi(map, { ...map.secondary, category: 'drop' }) })] })] }), map.vendingMachines.length > 0 ? (_jsxs("section", { className: "drop-section", children: [_jsxs("div", { className: "drop-section-head", children: [_jsxs("div", { children: [_jsx("p", { className: "drop-eyebrow", children: "Vending machines" }), _jsx("h3", { children: "On this map" })] }), _jsx("span", { className: "drop-count", children: map.vendingMachines.length })] }), _jsx("div", { className: "drop-grid", children: map.vendingMachines.map((machine) => (_jsx(PinThumb, { pin: { ...machine, category: 'vending_machine' }, onOpen: () => openPoi(map, { ...machine, category: 'vending_machine' }) }, machine.id))) })] })) : null] }, map.id))) })) : null] }), viewer ? (_jsxs("div", { className: "map-fullscreen", role: "dialog", "aria-modal": "true", "aria-label": viewerTitle, children: [_jsxs("div", { className: "map-fullscreen-bar", children: [_jsxs("div", { children: [_jsx("h2", { children: viewerTitle }), _jsx("p", { children: viewerNote })] }), _jsxs("div", { className: "map-zoom-controls", children: [_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setZoom((z) => Math.max(1, z - 0.25)), disabled: zoom <= 1, children: "\u2212" }), _jsxs("span", { className: "map-zoom-label", children: [Math.round(zoom * 100), "%"] }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setZoom((z) => Math.min(4, z + 0.25)), disabled: zoom >= 4, children: "+" }), _jsx(IconButton, { icon: "reset", label: "Reset zoom", onClick: () => setZoom(1) }), _jsx("button", { type: "button", className: "btn btn-primary topbar-add-btn", onClick: () => setViewer(null), children: "Close" })] })] }), _jsxs("div", { className: "map-fullscreen-body", children: [_jsxs("aside", { className: "map-viewer-rail", "aria-label": "Map locations", children: [_jsxs("button", { type: "button", className: `map-rail-item map-rail-overview${viewer.kind === 'overview' ? ' active' : ''}`, onClick: () => {
                                            setZoom(1);
                                            setViewer({ kind: 'overview', map: viewer.map });
                                        }, children: [_jsx("span", { className: "map-rail-label", children: "Overview" }), _jsx("span", { className: "map-rail-note", children: "Full map" })] }), viewer.kind === 'overview' ? (_jsx("div", { className: "map-filter-row", children: PIN_FILTERS.map((filter) => (_jsx("button", { type: "button", className: `map-filter-chip${pinFilter === filter.key ? ' active' : ''}`, onClick: () => setPinFilter(filter.key), children: filter.label }, filter.key))) })) : null, _jsx("div", { className: "map-rail-list", children: pins.map((pin) => {
                                            const active = viewer.kind === 'poi' && viewer.pin.id === pin.id;
                                            return (_jsxs("button", { type: "button", className: `map-rail-item${active ? ' active' : ''}`, onClick: () => openPoi(viewer.map, pin), children: [_jsx("span", { className: `drop-tier-badge ${pin.category === 'drop'
                                                            ? `drop-tier-${pin.tier}`
                                                            : 'drop-tier-vending'}`, children: pinGlyph(pin) }), _jsx("span", { className: "map-rail-label", children: pin.name }), _jsx("span", { className: "map-rail-note", children: pinLabel(pin) })] }, pin.id));
                                        }) })] }), _jsx("div", { className: "map-fullscreen-stage", children: _jsx("div", { className: "map-zoom-surface", style: {
                                        width: `${zoom * 100}%`,
                                        height: `${zoom * 100}%`,
                                        minWidth: '100%',
                                        minHeight: '100%',
                                    }, children: viewer.kind === 'overview' ? (_jsxs("div", { className: "map-overview-pins", children: [_jsx(MapImage, { src: viewerSrc, alt: viewerTitle, className: "map-frame-fullscreen", fallbackId: viewer.map.id, fallbackName: viewer.map.name }), visiblePins.map((pin) => (_jsx("button", { type: "button", className: `map-pin ${pin.category === 'vending_machine'
                                                    ? 'map-pin-vending'
                                                    : pin.tier === 'secondary'
                                                        ? 'map-pin-secondary'
                                                        : 'map-pin-primary'}`, style: { left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }, onClick: () => openPoi(viewer.map, pin), "aria-label": `Open ${pin.name}`, title: pin.name, children: pinGlyph(pin) }, pin.id)))] })) : (_jsx(MapImage, { src: viewerSrc, alt: viewerTitle, className: "map-frame-fullscreen map-frame-drone", fallbackId: viewer.map.id, fallbackName: viewer.pin.name })) }) })] })] })) : null] }));
}
