import { apiClient } from './client';

export interface HelpFaq {
  id: string;
  question: string;
  answer: string;
  createdAt: string;
}

export function listHelpFaqs() {
  return apiClient.get<HelpFaq[]>('/help/faqs').then((r) => r.data);
}

export function createHelpFaq(payload: { question: string; answer: string }) {
  return apiClient.post<HelpFaq>('/admin/help-faqs', payload).then((r) => r.data);
}

export function deleteHelpFaq(id: string) {
  return apiClient
    .delete<{ id: string }>(`/admin/help-faqs/${id}`)
    .then((r) => r.data);
}
