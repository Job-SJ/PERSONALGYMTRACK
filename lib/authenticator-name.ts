export function authenticatorName(factors:{friendly_name?:string}[]){
  const names=new Set(factors.map(factor=>factor.friendly_name));
  let number=1;
  while(names.has('PERSONALGYMTRACK '+number)) number++;
  return 'PERSONALGYMTRACK '+number;
}
