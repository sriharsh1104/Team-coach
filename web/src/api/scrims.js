import { apiClient } from './client';
export function listScrims() {
    return apiClient.get('/scrims').then((res) => res.data);
}
export function createScrim(input) {
    return apiClient
        .post('/scrims', input)
        .then((res) => res.data);
}
export function updateScrim(id, input) {
    return apiClient
        .patch(`/scrims/${id}`, input)
        .then((res) => res.data);
}
export function deleteScrim(id) {
    return apiClient.delete(`/scrims/${id}`);
}
