import {useEffect,useState} from 'react';
import {AppState,Linking,ScrollView,StatusBar,Text,TextInput,View,useColorScheme} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {WebView} from 'react-native-webview';
import type {Session} from '@supabase/supabase-js';
import {authenticatorName} from '../lib/authenticator-name';
import {authCopy} from '../lib/auth-copy';
import {appUrl,authRedirect,consumeAuthLink,signOutLocal,supabase,validOrigin} from './session';
import {Workspace} from './Workspace';
import {Button,palette,ui} from './ui';

type Mode='login'|'register'|'reset'|'verify';
type Assurance='auth'|'enroll'|'mfa'|'ok';
type AuthConfig={configured:boolean;registration:boolean;captcha:boolean;mode:'public'|'invite'|'disabled'};
type Factor={id:string;friendly_name?:string};

export default function App(){
  return <SafeAreaProvider><Gate/></SafeAreaProvider>;
}

function Gate(){
  const scheme=useColorScheme();
  const p=palette(scheme==='light');
  const nl=Intl.DateTimeFormat().resolvedOptions().locale.startsWith('nl');
  const t=authCopy(nl);
  const [settings,setSettings]=useState<AuthConfig>();
  const [session,setSession]=useState<Session|null>(null);
  const [checked,setChecked]=useState<{token:string;level:Assurance}>();
  const [mode,setMode]=useState<Mode>('login');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [code,setCode]=useState('');
  const [captcha,setCaptcha]=useState('');
  const [widget,setWidget]=useState(0);
  const [factors,setFactors]=useState<Factor[]>([]);
  const [selected,setSelected]=useState('');
  const [enrollment,setEnrollment]=useState<{id:string;secret:string}>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [passwordRequired,setPasswordRequired]=useState(false);
  const level=session&&checked?.token===session.access_token?checked.level:undefined;

  useEffect(()=>{
    if(!supabase||!validOrigin(appUrl)) return;
    const client=supabase;
    const controller=new AbortController();
    let live=true;
    void fetch(appUrl+'/api/auth/config',{signal:controller.signal,redirect:'error'}).then(async response=>{
      if(!response.ok) throw new Error();
      const config=await response.json();
      if(live&&config.configured===true) setSettings(config);
    }).catch(()=>{if(live)setNotice(t.failed);});
    const {data:{subscription}}=client.auth.onAuthStateChange((event,next)=>{
      setSession(next);
      if(event==='PASSWORD_RECOVERY') setPasswordRequired(true);
      if(event==='SIGNED_OUT'){
        setPasswordRequired(false);setPassword('');setCode('');setEnrollment(undefined);
      }
    });
    const state=AppState.addEventListener('change',value=>{if(value==='active') client.auth.startAutoRefresh();else client.auth.stopAutoRefresh();});
    const handle=(uri:string|null|undefined)=>{
      if(!uri||!live) return;
      void consumeAuthLink(uri).catch(()=>{if(live)setNotice(t.expired);});
    };
    const link=Linking.addEventListener('url',event=>handle(event.url));
    void Linking.getInitialURL().then(handle);
    return ()=>{live=false;controller.abort();subscription.unsubscribe();state.remove();link.remove();client.auth.stopAutoRefresh();};
  },[t.expired,t.failed]);

  useEffect(()=>{
    if(!session||!supabase) return;
    const client=supabase;
    const token=session.access_token;
    let active=true;
    void (async()=>{
      try{
        const [user,assurance]=await Promise.all([client.auth.getUser(token),client.auth.mfa.getAuthenticatorAssuranceLevel(token)]);
        if(!active) return;
        if(user.error||assurance.error||!user.data.user?.email_confirmed_at){
          setChecked({token,level:'auth'});
          return;
        }
        const verified=user.data.user.factors?.filter(factor=>factor.status==='verified'&&factor.factor_type==='totp')??[];
        setFactors(verified);
        setSelected(verified[0]?.id??'');
        setChecked({token,level:verified.length?(assurance.data.currentLevel==='aal2'?'ok':'mfa'):'enroll'});
      }catch{
        if(active){setNotice(t.failed);setChecked({token,level:'auth'});}
      }
    })();
    return ()=>{active=false;};
  },[session,t.failed]);

  const operation=async(fn:()=>Promise<void>)=>{
    if(busy) return;
    setBusy(true);setNotice('');
    try{await fn();}catch(error){setNotice(error instanceof Error?error.message:t.failed);}
    finally{setBusy(false);}
  };
  const client=supabase;
  const leave=async()=>{await signOutLocal();setSession(null);setMode('login');};
  const changeMode=(next:Mode)=>{setMode(next);setNotice('');setPassword('');setCaptcha('');setWidget(value=>value+1);};
  const passwordBytes=Array.from(password).reduce((total,character)=>{
    const value=character.codePointAt(0)??0;
    return total+(value<=0x7f?1:value<=0x7ff?2:value<=0xffff?3:4);
  },0);
  const passwordValid=password.length>=12&&passwordBytes<=72;
  const submit=async()=>{
    if(!client||!settings) return;
    const address=email.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error(t.failed);
    const captchaToken=captcha||undefined;
    try{
      if(mode==='login'){
        const result=await client.auth.signInWithPassword({email:address,password,options:{captchaToken}});
        if(result.error) throw new Error(result.error.code==='captcha_failed'?t.captcha:t.loginFailed);
        setPassword('');
      }else if(mode==='register'&&settings.registration&&captchaToken){
        const result=await client.auth.signUp({email:address,password,options:{captchaToken}});
        if(result.data.session){await leave();throw new Error(t.registrationFailed);}
        if(result.error?.code==='captcha_failed') throw new Error(t.captcha);
        if(result.error?.code==='signup_disabled') throw new Error(t.registrationFailed);
        changeMode('verify');setNotice(t.confirmationAccepted);
      }else if(mode==='reset'){
        const result=await client.auth.resetPasswordForEmail(address,{captchaToken,redirectTo:authRedirect});
        if(result.error?.code==='captcha_failed') throw new Error(t.captcha);
        setNotice(t.resetSent);
      }else if(mode==='verify'){
        const result=await client.auth.resend({type:'signup',email:address,options:{captchaToken}});
        if(result.error?.code==='captcha_failed') throw new Error(t.captcha);
        setNotice(t.checkEmail);
      }
    }finally{setCaptcha('');setWidget(value=>value+1);}
  };

  if(!client||!validOrigin(appUrl)) return <SafeAreaView style={[ui.safe,{backgroundColor:p.bg}]}><View style={ui.content}>
    <Text style={[ui.title,{color:p.text}]}>{t.failed}</Text>
  </View></SafeAreaView>;
  if(session&&level==='ok'&&!passwordRequired) return <Workspace key={session.user.id} session={session} signOut={leave}/>;
  const currentMode=mode;
  const needsPassword=currentMode==='login'||currentMode==='register';
  const title=passwordRequired?t.reset:level==='mfa'?t.mfaVerify:level==='enroll'?t.mfaSetup:
    {login:t.login,register:t.register,reset:t.reset,verify:t.verify}[currentMode];
  const text=[ui.text,{color:p.muted}];
  const input=[ui.input,{color:p.text,borderColor:p.line,backgroundColor:p.raised}];
  return <SafeAreaView style={[ui.safe,{backgroundColor:p.bg}]}>
    <StatusBar barStyle={scheme==='light'?'dark-content':'light-content'}/>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1,justifyContent:'center',padding:20}}>
      <View style={[ui.content,{width:'100%',maxWidth:400,alignSelf:'center',backgroundColor:p.panel,borderColor:p.line,borderWidth:1,borderRadius:13,padding:24}]}>
      <Text style={{color:p.accent,fontSize:12,fontWeight:'700',letterSpacing:1.5}}>PERSONALGYMTRACK</Text>
      <Text accessibilityRole="header" style={[ui.title,{color:p.text}]}>{title}</Text>
      {notice&&<Text accessibilityLiveRegion="polite" style={text}>{notice}</Text>}
      {session&&level===undefined&&!passwordRequired?null:passwordRequired&&session?<>
        <TextInput accessibilityLabel={t.newPassword} secureTextEntry autoComplete="new-password" placeholder={t.newPassword} placeholderTextColor={p.muted}
          style={input} value={password} onChangeText={setPassword} maxLength={72}/>
        <Text style={text}>{t.passwordHint}</Text>
        {factors.length>1&&<View style={ui.row}>{factors.map((factor,index)=>
          <Button key={factor.id} p={p} text={factor.friendly_name??t.authenticator+' '+(index+1)} accent={selected===factor.id} action={()=>setSelected(factor.id)}/>
        )}</View>}
        {factors.length>0&&<TextInput accessibilityLabel={t.code} keyboardType="number-pad" autoComplete="one-time-code" placeholder={t.code}
          maxLength={6} placeholderTextColor={p.muted} style={input} value={code} onChangeText={setCode}/>}
        <Button p={p} accent text={t.savePassword} disabled={busy||!level||level==='auth'||!passwordValid||(factors.length>0&&!/^\d{6}$/.test(code))}
          action={()=>void operation(async()=>{
          if(factors.length&&(await client.auth.mfa.challengeAndVerify({factorId:selected,code})).error) throw new Error(t.failed);
          if((await client.auth.updateUser({password})).error) throw new Error(t.failed);
          await client.auth.signOut({scope:'global'});
          await leave();setNotice(t.resetDone);
        })}/>
      </>:session&&(level==='mfa'||level==='enroll')?<>
        {level==='enroll'&&!enrollment?<Button p={p} accent text={t.setup} disabled={busy} action={()=>void operation(async()=>{
          const result=await client.auth.mfa.listFactors();
          if(result.error||result.data.totp.length) throw new Error(t.failed);
          for(const factor of result.data.all.filter(row=>row.status==='unverified'&&row.factor_type==='totp')){
            if((await client.auth.mfa.unenroll({factorId:factor.id})).error) throw new Error(t.failed);
          }
          const next=await client.auth.mfa.enroll({factorType:'totp',issuer:'PERSONALGYMTRACK',friendlyName:authenticatorName(result.data.totp)});
          if(next.error) throw new Error(t.failed);
          setEnrollment({id:next.data.id,secret:next.data.totp.secret});
        })}/>:<>
          {enrollment&&<><Text style={text}>{t.setupHint}</Text><Text selectable style={text}>{enrollment.secret}</Text></>}
          {level==='mfa'&&factors.length>1&&<View style={ui.row}>{factors.map((factor,index)=>
            <Button key={factor.id} p={p} text={factor.friendly_name??t.authenticator+' '+(index+1)} accent={selected===factor.id} action={()=>setSelected(factor.id)}/>
          )}</View>}
          <TextInput accessibilityLabel={t.code} keyboardType="number-pad" autoComplete="one-time-code" placeholder={t.code}
            maxLength={6} placeholderTextColor={p.muted} style={input} value={code} onChangeText={setCode}/>
          <Button p={p} accent text={t.verifyCode} disabled={busy||!/^\d{6}$/.test(code)} action={()=>void operation(async()=>{
            const factorId=enrollment?.id??selected;
            if(!factorId) throw new Error(t.failed);
            if((await client.auth.mfa.challengeAndVerify({factorId,code})).error) throw new Error(t.failed);
            setEnrollment(undefined);setCode('');
          })}/>
        </>}
        <Text style={text}>{t.recoveryHint}</Text>
      </>:<>
        {settings?.registration&&(currentMode==='login'||currentMode==='register')&&<View style={ui.row}>
          {(['login','register'] as const).map(item=><Text key={item} accessibilityRole="link" accessibilityState={{selected:currentMode===item}}
            onPress={()=>{if(!busy&&currentMode!==item) changeMode(item);}}
            style={{color:currentMode===item?p.text:p.accent,fontSize:14,fontWeight:currentMode===item?'700':'400',paddingVertical:12}}>
            {item==='login'?t.login:t.register}
          </Text>)}
        </View>}
        <TextInput accessibilityLabel={t.email} placeholder={t.email} placeholderTextColor={p.muted} keyboardType="email-address" autoCapitalize="none"
          autoComplete="email" style={input} value={email} onChangeText={setEmail} maxLength={254}/>
        {needsPassword&&<TextInput accessibilityLabel={t.password} placeholder={t.password} placeholderTextColor={p.muted} secureTextEntry
          autoComplete={currentMode==='register'?'new-password':'current-password'} style={input} value={password} onChangeText={setPassword} maxLength={currentMode==='register'?72:1024}/>}
        {currentMode==='register'&&<Text style={text}>{t.passwordHint}</Text>}
        {settings?.captcha&&<WebView key={widget} containerStyle={{height:160,flex:0}} style={{backgroundColor:p.bg}} source={{uri:appUrl+'/auth/challenge'}}
          originWhitelist={[appUrl,'https://challenges.cloudflare.com']} javaScriptEnabled domStorageEnabled
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={request=>request.url===appUrl+'/auth/challenge'||(!request.isTopFrame&&request.url.startsWith('https://challenges.cloudflare.com/'))}
          onMessage={event=>{
            const data=event.nativeEvent.data;
            if(event.nativeEvent.url===appUrl+'/auth/challenge') setCaptcha(data.length<=2048?data:'');
          }}
          onError={()=>{setCaptcha('');setNotice(t.captcha);}}/>}
        <Button p={p} accent text={{login:t.login,register:t.register,reset:t.sendReset,verify:t.resend}[currentMode]}
          disabled={busy||!settings||!email.trim()||(needsPassword&&!password)||(currentMode==='register'&&!passwordValid)||(settings.captcha&&!captcha)}
          action={()=>void operation(submit)}/>
        <View style={ui.row}>
          {(currentMode==='reset'||currentMode==='verify')&&<Button p={p} text={t.login} disabled={busy} action={()=>changeMode('login')}/>}
          {currentMode==='login'&&<Button p={p} text={t.forgot} disabled={busy} action={()=>changeMode('reset')}/>}
          {currentMode==='login'&&(settings?.registration||notice===t.loginFailed)&&<Button p={p} text={t.verify} disabled={busy} action={()=>changeMode('verify')}/>}
        </View>
        {currentMode==='login'&&settings?.mode==='invite'&&<Text style={text}>{t.invitationRequired}</Text>}
      </>}
      {session&&<Button p={p} text={t.logout} disabled={busy} action={()=>void operation(leave)}/>}
      </View>
    </ScrollView>
  </SafeAreaView>;
}
