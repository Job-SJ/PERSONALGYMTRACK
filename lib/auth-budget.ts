import 'server-only';
import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import {headers} from 'next/headers';
import {operatorDb} from './integration-credentials';

const limits={login:15,register:5,reset:5,resend:5,mfa:10} as const;

export async function reserveAuthRequest(operation:keyof typeof limits,sessionOwner?:string){
  const key=process.env.SUPABASE_SERVER_SECRET;
  const client=operatorDb();
  if(!key||!client) return true;
  const trusted=process.env.VERCEL==='1'?'x-vercel-forwarded-for':process.env.PGT_TRUSTED_AUTH_IP_HEADER;
  const ip=trusted?(await headers()).get(trusted)?.trim():undefined;
  const identity=sessionOwner??(ip&&isIP(ip)?ip:null);
  if(!identity) return true;
  const bucket=createHmac('sha256',key).update(operation+'\0'+identity).digest('hex');
  const result=await client.rpc('reserve_auth_request',{bucket_key:bucket,max_attempts:limits[operation]});
  return !result.error&&result.data===true;
}
