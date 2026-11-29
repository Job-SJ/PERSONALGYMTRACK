'use client';
import {useEffect,useRef,useState} from 'react';
import Script from 'next/script';

type Widget={
  render(node:HTMLElement,options:Record<string,unknown>):string;
  remove(id:string):void;
};
type NativeWindow=Window&{turnstile?:Widget;ReactNativeWebView?:{postMessage(message:string):void}};

export function Turnstile({siteKey,retry,native=false}:{siteKey:string;retry:string;native?:boolean}){
  const [ready,setReady]=useState(false);
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const browser=window as NativeWindow;
    const api=browser.turnstile;
    if(!ready||!api||!root.current) return;
    const id=api.render(root.current,{
      sitekey:siteKey,theme:getComputedStyle(root.current).colorScheme==='light'?'light':'dark',
      size:root.current.clientWidth<300?'compact':'flexible',
      'response-field':!native,
      callback:(token:string)=>browser.ReactNativeWebView?.postMessage(token),
      'expired-callback':()=>browser.ReactNativeWebView?.postMessage(''),
      'error-callback':()=>{browser.ReactNativeWebView?.postMessage('');setFailed(true);},
    });
    const form=root.current.closest('form');
    const refresh=()=>setAttempt(value=>value+1);
    form?.addEventListener('formdata',refresh);
    return ()=>{
      form?.removeEventListener('formdata',refresh);
      api.remove(id);
    };
  },[ready,siteKey,native,attempt]);
  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={()=>setReady(true)} onError={()=>setFailed(true)}/>
    <div ref={root}/>
    {failed&&<button type="button" className="quiet" onClick={()=>{setFailed(false);if(ready)setAttempt(attempt+1);else window.location.reload();}}>{retry}</button>}
  </>;
}
