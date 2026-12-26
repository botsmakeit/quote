import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { maxBytes } from '../calculator.ts';
import { localAssemblyReview, requestReview } from '../remote-review.ts';

export function readLocalFile(file: string) {
  const fd = openSync(file,'r');
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || !info.size || info.size > maxBytes) throw Error('Use a JSON file up to 64 KiB.');
    const bytes=readFileSync(fd);
    if(bytes.length>maxBytes) throw Error('Use a JSON file up to 64 KiB.');
    return bytes;
  } finally { closeSync(fd); }
}

// Both local CLI distributions use the same local parser and opt-in client.
export async function localAssemblyFile(file: string, online: boolean) {
  const input:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readLocalFile(file)));
  const { local,request }=localAssemblyReview(input);
  if (!online || !request) return { local,online:null };
  console.error('Optional online review: sending only quantity, operation count, part-type count, sourcing flag and civilian confirmation. Normal connection metadata may be visible to the website. No source files, text, cost or identity are sent.');
  return { local,online:await requestReview(request) };
}
