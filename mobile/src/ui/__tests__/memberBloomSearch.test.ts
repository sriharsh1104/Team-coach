import {
  bloomFilterMembers,
  buildMemberBloomIndex,
} from '../memberBloomSearch';

const people = [
  { userId: '1', name: 'Prashant Sriharsh 02', email: 'p@x.com', inGameName: 'TAFA' },
  { userId: '2', name: 'Aniket Saha', email: 'a@x.com', inGameName: null },
  { userId: '3', name: 'GOURAB DAS', email: null, inGameName: 'SES-NEPEX' },
];

describe('memberBloomSearch', () => {
  const index = buildMemberBloomIndex(people, (p) => p);

  it('returns everyone when the query is empty', () => {
    expect(bloomFilterMembers(index, '')).toHaveLength(3);
  });

  it('matches by name substring', () => {
    const hits = bloomFilterMembers(index, 'aniket');
    expect(hits.map((p) => p.userId)).toEqual(['2']);
  });

  it('matches by in-game name', () => {
    const hits = bloomFilterMembers(index, 'nepex');
    expect(hits.map((p) => p.userId)).toEqual(['3']);
  });

  it('rejects non-matches', () => {
    expect(bloomFilterMembers(index, 'zzzz')).toEqual([]);
  });
});
