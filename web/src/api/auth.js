import { apiClient } from './client';
export function signup(email, password, name) {
    return apiClient
        .post('/auth/signup', { email, password, name })
        .then((res) => res.data);
}
export function verifyEmailSignup(challengeToken, code) {
    return apiClient
        .post('/auth/verify-email', { challengeToken, code })
        .then((res) => res.data);
}
export function resendEmailVerification(challengeToken) {
    return apiClient
        .post('/auth/resend-verification', { challengeToken })
        .then((res) => res.data);
}
export function login(email, password) {
    return apiClient
        .post('/auth/login', { email, password })
        .then((res) => res.data);
}
export function forgotPassword(email) {
    return apiClient
        .post('/auth/forgot-password', { email })
        .then((res) => res.data);
}
export function resetPassword(email, code, newPassword) {
    return apiClient
        .post('/auth/reset-password', {
        email,
        code,
        newPassword,
    })
        .then((res) => res.data);
}
export function googleLogin(idToken) {
    return apiClient
        .post('/auth/google', { idToken })
        .then((res) => res.data);
}
export function verifyTwoFactor(challengeToken, payload) {
    return apiClient
        .post('/auth/2fa/verify', { challengeToken, ...payload })
        .then((res) => res.data);
}
export function me() {
    return apiClient
        .get('/auth/me')
        .then((res) => res.data);
}
export function logout() {
    return apiClient.post('/auth/logout').then(() => undefined);
}
export function changePassword(currentPassword, newPassword) {
    return apiClient
        .patch('/auth/password', { currentPassword, newPassword })
        .then((res) => res.data);
}
export function setupTwoFactor(password) {
    return apiClient
        .post('/auth/2fa/setup', { password })
        .then((res) => res.data);
}
export function enableTwoFactor(code, password) {
    return apiClient
        .post('/auth/2fa/enable', { code, password })
        .then((res) => res.data);
}
export function disableTwoFactor(password) {
    return apiClient
        .post('/auth/2fa/disable', { password })
        .then(() => undefined);
}
export function listSessions() {
    return apiClient
        .get('/auth/sessions')
        .then((res) => res.data.sessions);
}
export function revokeSession(sessionId) {
    return apiClient
        .delete(`/auth/sessions/${sessionId}`)
        .then((res) => res.data);
}
export function revokeOtherSessions() {
    return apiClient
        .delete('/auth/sessions')
        .then((res) => res.data);
}
export function setSessionTrust(sessionId, trusted) {
    return apiClient
        .patch(`/auth/sessions/${sessionId}/trust`, { trusted })
        .then((res) => res.data);
}
export function getRecoveryEmail() {
    return apiClient
        .get('/auth/recovery-email')
        .then((res) => res.data);
}
export function requestRecoveryEmail(email) {
    return apiClient
        .post('/auth/recovery-email', {
        email,
    })
        .then((res) => res.data);
}
export function verifyRecoveryEmail(code) {
    return apiClient
        .post('/auth/recovery-email/verify', { code })
        .then((res) => res.data);
}
export function clearRecoveryEmail() {
    return apiClient
        .delete('/auth/recovery-email')
        .then((res) => res.data);
}
