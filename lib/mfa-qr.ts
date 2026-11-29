const svgDataUri=/^data:image\/svg\+xml(?:(?:;utf-8|;charset=utf-8))?(;base64)?,([\s\S]+)$/i;
const svgDocument=/^(?:<\?xml\s+[^?]*\?>\s*)?<svg(?=\s|>)[\s\S]*<\/svg>$/;

export function normalizeMfaQr(value:unknown):string|undefined {
  if(typeof value!=='string') return;
  const match=svgDataUri.exec(value.trim());
  if(!match) return;
  const [,base64,payload]=match;

  try {
    let svg=payload.trim();
    if(base64){
      const bytes=Buffer.from(svg,'base64');
      if(bytes.toString('base64')!==svg) return;
      svg=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    }else if(!svg.startsWith('<')){
      // Supabase Auth adds the data URI prefix to either raw or encoded SVG.
      svg=decodeURIComponent(svg);
    }
    svg=svg.trim();
    if(!svgDocument.test(svg)) return;
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  }catch{
    return;
  }
}
