export interface ExtractionHint {
  category?: string;
  color?: string;
  description?: string;
}

function getCategoryGuidance(category?: string): string {
  const normalized = (category || '').trim().toLowerCase();
  switch (normalized) {
    case 'bottom':
      return 'Show the full pair of trousers/pants/skirt/shorts upright in a front-facing 3D ghost-mannequin view from waistband to bottom hems, neatly straightened and symmetrical, with no legs, socks, shoes, or floor.';
    case 'shoes':
      return 'Show the clean studio product shot of the shoe(s) alone at a crisp, natural product angle, completely uncropped, with no feet, ankles, trouser cuffs, or pavement/ground.';
    case 'accessory':
      return 'Show the accessory alone cleanly isolated and centered (for example, a necktie straightened neatly from knot to tip, or a bag/hat upright), crisp and sharp, with zero clothing or body parts around it.';
    case 'top':
    case 'outerwear':
    default:
      return 'Show the entire garment upright in a front-facing 3D ghost-mannequin view (full collar/neckline, both complete sleeves/sides, and bottom hem), with realistic interior neckline depth and natural symmetrical shoulders.';
  }
}

export function buildExtractionPrompt(hint: ExtractionHint = {}): string {
  const desc = hint.description?.trim().slice(0, 140);
  const color = hint.color?.trim().slice(0, 40);
  const category = hint.category?.trim().slice(0, 40);

  const targetParts = [color, desc || category].filter(Boolean);
  const targetLabel =
    targetParts.length > 0
      ? `the specific clothing item: "${targetParts.join(' — ')}"`
      : 'ONLY the primary clothing item';

  const categoryGuidance = getCategoryGuidance(category);

  return [
    `Create a clean, professional e-commerce studio product photograph isolating ${targetLabel} from the input image.`,
    `Completely remove the person, body, skin, neck, face, hair, arms, hands, legs, feet, watches, jewelry, backpack or bag straps, lanyards, other overlapping garments, background, floor, walls, and shadows.`,
    categoryGuidance,
    `Keep the garment looking 3D and volumetric as if worn on an invisible ghost mannequin — never flattened or distorted.`,
    `If any small section is obscured by straps, arms, or photo framing edges, cleanly reconstruct the obscured fabric so the garment appears whole, balanced, and retail-ready.`,
    `Preserve the exact original fabric color, weave, pattern, stitching, buttons, and logos from the input image.`,
    `Center the garment cleanly on a pure solid white (#FFFFFF) seamless background with generous, even white margins (about 12-15% padding on all four sides) and soft, diffused studio lighting with minimal natural shading.`,
  ].join(' ');
}
