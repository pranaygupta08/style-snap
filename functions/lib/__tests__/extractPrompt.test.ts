import { describe, expect, it } from 'vitest';
import { buildExtractionPrompt } from '../extractPrompt';

describe('buildExtractionPrompt', () => {
  it('targets specific garment details and pure white ghost-mannequin framing', () => {
    const prompt = buildExtractionPrompt({
      category: 'Top',
      color: 'Yellow',
      description: 'Yellow short-sleeve polo shirt',
    });

    expect(prompt).toContain('Yellow — Yellow short-sleeve polo shirt');
    expect(prompt).toContain('#FFFFFF');
    expect(prompt).toContain('ghost mannequin');
    expect(prompt).toContain('backpack or bag straps');
    expect(prompt).toContain('both complete sleeves');
  });

  it('uses shoe-specific isolation guidance', () => {
    const prompt = buildExtractionPrompt({
      category: 'Shoes',
      color: 'Black',
      description: 'Black leather dress shoes',
    });
    expect(prompt).toContain('no feet, ankles, trouser cuffs, or pavement/ground');
  });

  it('uses bottom-specific isolation guidance', () => {
    const prompt = buildExtractionPrompt({
      category: 'Bottom',
      color: 'Maroon',
      description: 'Maroon formal suit trousers',
    });
    expect(prompt).toContain('waistband to bottom hems');
  });

  it('uses accessory-specific isolation guidance', () => {
    const prompt = buildExtractionPrompt({
      category: 'Accessory',
      color: 'Blue',
      description: 'Patterned silk necktie',
    });
    expect(prompt).toContain('zero clothing or body parts around it');
  });

  it('falls back cleanly when no hints are provided', () => {
    const prompt = buildExtractionPrompt();
    expect(prompt).toContain('ONLY the primary clothing item');
    expect(prompt).toContain('#FFFFFF');
  });
});
