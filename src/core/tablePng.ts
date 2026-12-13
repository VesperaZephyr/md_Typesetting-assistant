/** Render an inert copy of the themed table, including MathJax paths, as a single image. */
export async function tablePng(original: HTMLTableElement) {
  const table = original.cloneNode(true) as HTMLTableElement;
  if (table.querySelector('img:not([src^="data:image/"])')) throw new Error('表中有外部图片，请先添加到图片资源。');
  for (const node of [table, ...table.querySelectorAll('*')]) {
    if (!/^(table|caption|colgroup|col|thead|tbody|tfoot|tr|th|td|span|p|strong|em|b|i|s|u|sup|sub|code|pre|br|div|section|a|img|svg|g|path|rect|line|polygon|polyline|circle|ellipse|text|tspan|defs|clippath)$/i.test(node.localName))
      throw new Error('表格含有暂不支持的元素：' + node.localName);
    for (const attr of Array.from(node.attributes)) {
      if (/^on|href|^srcset$|^is$/i.test(attr.name) || /url\s*\(/i.test(attr.value)) node.removeAttribute(attr.name);
    }
  }
  const wrapper = document.createElement('div');
  wrapper.style.cssText = 'display:inline-block;padding:16px;background:#fff;color:#222;font:16px/1.65 "Microsoft YaHei",sans-serif;';
  table.style.cssText += ';margin:0;width:max-content;max-width:none;display:table;overflow:visible';
  wrapper.append(table);
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;';
  holder.attachShadow({mode:'closed'}).append(wrapper);
  document.body.append(holder);
  try {
    await Promise.all(Array.from(table.querySelectorAll('img'), img => img.decode()));
    const w = Math.ceil(wrapper.getBoundingClientRect().width), h = Math.ceil(wrapper.getBoundingClientRect().height);
    if (!w || !h || w*h > 9000000 || Math.max(w,h) > 8000) throw new Error('表格过大，请拆成几张表。');
    const scale = Math.min(3, Math.floor(16000 / Math.max(w,h)), Math.floor(Math.sqrt(40000000/(w*h))));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w*scale + '" height="' + h*scale +
      '" viewBox="0 0 ' + w + ' ' + h + '"><foreignObject width="100%" height="100%">' +
      new XMLSerializer().serializeToString(wrapper) + '</foreignObject></svg>';
    return await raster('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  } finally { holder.remove(); }
}

export async function raster(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  if (canvas.width * canvas.height > 40000000) throw new Error('图片尺寸过大');
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  const url = canvas.toDataURL('image/png');
  if (!url.startsWith('data:image/png')) throw new Error('生成 PNG 失败');
  return url;
}
