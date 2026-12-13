import { apiClient, resolveMediaUrl } from './client';
function withAbsoluteUrls(map) {
    return {
        ...map,
        canUpload: !!map.canUpload,
        imageUrl: resolveMediaUrl(map.imageUrl) || map.imageUrl,
        primary: {
            ...map.primary,
            imageUrl: resolveMediaUrl(map.primary.imageUrl) || map.primary.imageUrl,
        },
        secondary: {
            ...map.secondary,
            imageUrl: resolveMediaUrl(map.secondary.imageUrl) || map.secondary.imageUrl,
        },
        vendingMachines: map.vendingMachines.map((machine) => ({
            ...machine,
            imageUrl: resolveMediaUrl(machine.imageUrl) || machine.imageUrl,
        })),
    };
}
export function mapPins(map) {
    return [
        { ...map.primary, category: 'drop' },
        { ...map.secondary, category: 'drop' },
        ...map.vendingMachines.map((machine) => ({ ...machine, category: 'vending_machine' })),
    ];
}
export function listMaps() {
    return apiClient
        .get('/maps')
        .then((res) => res.data.map(withAbsoluteUrls));
}
