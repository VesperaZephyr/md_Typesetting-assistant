export const ornaments = {
  peaks:'山岚落日', waves:'青海波', mosaic:'八角花砖', textile:'阶梯织纹',
  none: '无章饰', grove: '月桂枝', orbit: '月相星盘', rose: '玫瑰花窗', compass: '航海罗盘',
};
export type Ornament = keyof typeof ornaments;

function band(count: number, step: number, motif: string) {
  return Array.from({ length: count }, (_, i) =>
    '<g transform="translate(' + (i - (count - 1) / 2) * step + ' 0)">' + motif + '</g>').join('');
}

function worldMotif(kind: Ornament) {
  switch (kind) {
    case 'peaks':
      return '<circle cx="32" cy="-8" r="8" fill="#bc503a" stroke="none"/>' +
        '<g fill="currentColor" stroke="none">' +
        '<path opacity=".19" d="M-110 9L-73 -2 -64 0 -37 -13 -28 -8 -21 -9 3 3 16 -1 28 4 53 -6 62 -3 73 -6 108 9Z"/>' +
        '<path opacity=".46" d="M-119 10L-88 4 -80 6 -56 -5 -47 0 -40 -2 -16 9 8 6 21 7 44 -2 54 1 61 0 92 10Z"/>' +
        '<path d="M-98 12Q-74 10 -58 5L-51 6 -35 1 -16 9 -10 8 5 12ZM25 13L41 10 49 11 76 2 88 6 94 5 117 13Z"/></g>' +
        '<path d="M-67 15H-9M8 16H55M-4 -9q4 0 5 3q2 -4 7 -4M9 -13q3 0 4 2q1 -3 5 -3"/>';
    case 'waves': {
      const arc = [15,12,9,6,3].map(r => '<path d="M-'+r+' 0a'+r+' '+r+' 0 0 1 '+2*r+' 0"/>').join('');
      return '<g transform="translate(0 1)" opacity=".45">' + band(5,30,arc) + '</g>' +
        '<g transform="translate(0 9)">' + band(6,30,'<g fill="#f6f9fc">'+arc+'</g>') + '</g>' +
        '<path stroke="#af5034" d="M-65 13H65"/>';
    }
    case 'mosaic':
      return band(5,40,'<path d="M-20 0l10 -10h20l10 10 -10 10h-20z"/>' +
        '<path fill="#ebf3ed" d="M-14 0l4 -4v-6h6l4 -4 4 4h6v6l4 4 -4 4v6h-6l-4 4 -4 -4h-6v-6z"/>' +
        '<path fill="currentColor" d="M-9 0l5 -4 4 -5 4 5 5 4 -5 4 -4 5 -4 -5z"/>' +
        '<path stroke="none" fill="#dca448" d="M0 -4L4 0 0 4 -4 0Z"/>');
    case 'textile':
      return '<path stroke="#34515a" stroke-width="2" d="M-108 -14H108M-108 14H108"/>' +
        band(9,24,'<g stroke="none"><path fill="currentColor" d="M-12 -3h4v-4h5v-4h6v4h5v4h4v6h-4v4h-5v4h-6v-4h-5v-4h-4z"/>' +
          '<path fill="#f2c36d" d="M-7 0L0 -7 7 0 0 7Z"/><path fill="#304c50" d="M-3 0L0 -3 3 0 0 3ZM-11 -11h5l-5 5ZM11 11H6l5 -5Z"/></g>');
  }
}

// Small self-contained printer's ornaments. No remote fonts, images or pseudo-elements.
export function ornament(kind: Ornament, ink: string) {
  if (kind === 'none') return null;
  const drawing = kind === 'peaks' || kind === 'waves' || kind === 'mosaic' || kind === 'textile'
    ? worldMotif(kind) : mirrored(kind);
  if (!drawing) return null;
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','-120 -20 240 40');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('width','240');
  svg.setAttribute('height','40');
  svg.style.cssText = 'max-width:85%;height:auto;display:block;margin:.45em auto .8em;';
  svg.style.color = ink;
  svg.innerHTML = '<g fill="none" stroke="currentColor" stroke-width=".92" stroke-linejoin="round">' + drawing + '</g>';
  return svg;
}

function mirrored(kind: 'grove' | 'orbit' | 'rose' | 'compass') {
  const half = {
    grove: '<path d="M-6 4 Q-38 -12 -86 3 Q-100 8 -110 0 M-22 -1 Q-36 10 -54 4 M-54 -2 Q-67 -12 -78 -8"/>' +
      [-22,-41,-62,-82].map((x,i) => '<path transform="translate('+x+' '+[-2,-3,-2,2][i]+') rotate('+[18,8,-12,-18][i]+')" fill="currentColor" d="M0 0 Q-5 -9 -15 -7 Q-10 0 0 0 M-3 1 Q-9 1 -14 7 Q-5 8 -3 1"/>').join(''),
    orbit: '<path d="M-27 0H-106 M-46 -3H-86 M-39 0l4 -4 4 4-4 4z"/><circle cx="-113" r="2"/><circle cx="-54" cy="5" r="1" fill="currentColor"/>',
    rose: '<path d="M-22 3H-108 M-23 0H-103 M-33 0Q-44 -14 -53 0Q-61 -9 -70 0 M-108 3l-5 -3 5 -3 5 3z"/>',
    compass: '<path d="M-21 0H-105 M-55 0l-7 -3 -8 3 8 3z M-105 0l-12 -2 6 2 -6 2z"/><circle cx="-42" r="2" fill="currentColor"/>',
  }[kind];
  if (!half) return null;
  const center = {
    grove: '<path fill="currentColor" d="M0 -8 Q-9 0 0 9 Q9 0 0 -8"/><path d="M-5 9 Q0 6 5 9"/>',
    orbit: '<ellipse rx="24" ry="6" transform="rotate(-22)"/><circle r="13"/><path fill="currentColor" d="M2 -9 A9 9 0 1 0 7 6 Q-5 6 2 -9"/><path d="M7 -9V-2 M4 -5H10"/>',
    rose: '<circle r="16"/><circle r="13.8"/><circle r="3.5" fill="currentColor"/>' +
      Array.from({length:8},(_,i) => '<path transform="rotate('+45*i+')" d="M0 -4 Q-7 -9 0 -13 Q7 -9 0 -4Z"/>').join(''),
    compass: '<circle r="13"/><circle r="11"/>' +
      Array.from({length:4},(_,i) => '<g transform="rotate('+90*i+')"><path d="M-3 -3L0 -18 3 -3 0 0z M3 -3L10 -10"/><path fill="currentColor" d="M-3 -3L0 -18V0Z"/></g>').join(''),
  }[kind];
  return half + '<g transform="scale(-1 1)">' + half + '</g>' + center;
}
