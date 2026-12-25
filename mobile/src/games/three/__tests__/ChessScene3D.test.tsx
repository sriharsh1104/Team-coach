import React from 'react';
import { render } from '@testing-library/react-native';
import { ChessPiece, chessSquareToIndex } from '../../../api/games';
import { ChessScene3D, squareToWorld } from '../ChessScene3D';
import {
  getCoordGlyphTexture,
  getDarkMarbleTexture,
  getLightMarbleTexture,
  getWoodGrainTexture,
} from '../chessTextures';

describe('chessTextures', () => {
  it('generates procedural RGBA DataTextures for wood, marble, and coordinates', () => {
    const wood = getWoodGrainTexture();
    const light = getLightMarbleTexture();
    const dark = getDarkMarbleTexture();
    const glyphA = getCoordGlyphTexture('a');
    const glyph8 = getCoordGlyphTexture('8');

    expect(wood.image.width).toBe(128);
    expect(wood.image.height).toBe(128);
    expect(light.image.data.length).toBe(128 * 128 * 4);
    expect(dark.image.data.length).toBe(128 * 128 * 4);
    expect(glyphA.image.width).toBe(32);
    expect(glyph8.image.data.length).toBe(32 * 32 * 4);
  });
});

describe('ChessScene3D', () => {
  it('mirrors world coordinates when flipped', () => {
    const a8 = squareToWorld(chessSquareToIndex('a8'), false);
    const a8Flipped = squareToWorld(chessSquareToIndex('a8'), true);
    expect(a8).toEqual([-3.5, 0, -3.5]);
    expect(a8Flipped).toEqual([3.5, 0, 3.5]);
  });

  it('mounts cleanly with marble pieces, check highlight, hints, and targets', () => {
    const board: (ChessPiece | null)[] = Array(64).fill(null);
    board[chessSquareToIndex('e1')] = { color: 'w', type: 'k' };
    board[chessSquareToIndex('g1')] = { color: 'w', type: 'n' };
    board[chessSquareToIndex('d1')] = { color: 'w', type: 'q' };
    board[chessSquareToIndex('a1')] = { color: 'w', type: 'r' };
    board[chessSquareToIndex('c1')] = { color: 'w', type: 'b' };
    board[chessSquareToIndex('e2')] = { color: 'w', type: 'p' };
    board[chessSquareToIndex('d5')] = { color: 'b', type: 'p' };
    board[chessSquareToIndex('e8')] = { color: 'b', type: 'k' };

    expect(() =>
      render(
        <ChessScene3D
          board={board}
          flip={false}
          selected="c1"
          targets={['d2', 'e3', 'd5']}
          lastMove={{ from: 'd2', to: 'd4' }}
          checkSquare="e1"
          hintSquares={['g1', 'e2']}
          onSquarePress={jest.fn()}
        />,
      ),
    ).not.toThrow();
  });
});
