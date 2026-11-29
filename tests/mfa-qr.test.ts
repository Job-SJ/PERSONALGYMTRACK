import {readFileSync} from 'node:fs';
import {getImageProps} from 'next/image';
import {describe,expect,it} from 'vitest';
import {normalizeMfaQr} from '../lib/mfa-qr';

const svg=readFileSync(new URL('../e2e-private/synthetic-enrollment.svg',import.meta.url),'utf8');
const expected='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.trim());

describe('MFA QR normalization',()=>{
  it('reproduces the Next Image error with the unnormalized Supabase payload',()=>{
    const src='data:image/svg+xml;utf-8,'+svg+' \r\n\t';
    const image={alt:'Authenticator setup QR code',width:148,height:148,unoptimized:true};
    expect(()=>getImageProps({...image,src})).toThrow(/cannot end with a space or control character/);
    expect(getImageProps({...image,src:normalizeMfaQr(src)!}).props.src).toBe(expected);
  });

  it.each([
    'data:image/svg+xml;utf-8,'+svg,
    'data:image/svg+xml;utf-8,'+encodeURIComponent(svg),
    'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64'),
  ])('normalizes a supported SVG encoding with trailing whitespace',value=>{
    expect(normalizeMfaQr(value+' \r\n\t')).toBe(expected);
  });

  it.each([
    undefined,
    'https://example.invalid/qr.svg',
    'data:image/png;base64,abcd',
    'data:image/svg+xml;utf-8,%E0%A4%A',
    'data:image/svg+xml;utf-8,%3Csvg%3E',
    'data:image/svg+xml;utf-8,invalid synthetic SVG',
    'data:image/svg+xml;base64,@@@',
  ])('drops an invalid QR without throwing',value=>{
    expect(normalizeMfaQr(value)).toBeUndefined();
  });
});
