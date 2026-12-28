import { describe, it, expect } from 'vitest';
import { findDuplicateMatch } from '../dedupe';

describe('dedupe (findDuplicateMatch)', () => {
  const wardrobe = [
    {
      category: 'Top',
      color: 'Navy',
      description: 'Navy cotton crewneck sweater',
      tags: ['casual', 'winter'],
    },
    {
      category: 'Bottom',
      color: 'Blue',
      description: 'Slim fit blue denim jeans',
      tags: ['casual', 'everyday'],
    },
  ];

  it('flags a near-duplicate item in the same category and color', () => {
    const match = findDuplicateMatch(
      {
        category: 'Top',
        color: 'Navy',
        description: 'Cotton crewneck sweater in navy',
        tags: ['casual', 'fall'],
      },
      wardrobe,
    );
    expect(match).not.toBeNull();
    expect(match?.matchedDescription).toBe('Navy cotton crewneck sweater');
  });

  it('does not flag items of a different category', () => {
    const match = findDuplicateMatch(
      {
        category: 'Outerwear',
        color: 'Navy',
        description: 'Navy cotton crewneck jacket',
        tags: ['casual', 'winter'],
      },
      wardrobe,
    );
    expect(match).toBeNull();
  });

  it('does not flag items of a different color', () => {
    const match = findDuplicateMatch(
      {
        category: 'Top',
        color: 'Red',
        description: 'Red cotton crewneck sweater',
        tags: ['casual', 'winter'],
      },
      wardrobe,
    );
    expect(match).toBeNull();
  });

  it('returns null on an empty wardrobe', () => {
    const match = findDuplicateMatch(wardrobe[0], []);
    expect(match).toBeNull();
  });
});
