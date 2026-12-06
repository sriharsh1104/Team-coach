import {
  clearPrivateReplyDraft,
  setPrivateReplyDraft,
  takePrivateReplyDraft,
} from '../privateReplyDraft';
import type { ChatMessage } from '../../api/types';

const msg = {
  id: 'm1',
  channelKey: 'org',
  senderId: 'u2',
  senderName: 'Peer',
  senderRole: null,
  senderIsOwner: false,
  text: 'hi',
  createdAt: '2024-01-01T00:00:00.000Z',
  mediaUrl: null,
  mediaType: null,
} satisfies ChatMessage;

describe('privateReplyDraft', () => {
  afterEach(() => clearPrivateReplyDraft());

  it('hands the draft to the matching DM channel once', () => {
    setPrivateReplyDraft('dm:a:b', msg);
    expect(takePrivateReplyDraft('dm:other')).toBeNull();
    expect(takePrivateReplyDraft('dm:a:b')?.id).toBe('m1');
    expect(takePrivateReplyDraft('dm:a:b')).toBeNull();
  });
});
