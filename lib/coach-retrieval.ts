import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {adaptiveMaintenance} from './adaptive-nutrition';
import {estimate, loaded, shiftDay, sum, volume, weekKey, working, workoutMetrics} from './analytics';
import {analyticalQuery, exerciseMatches, partnerReply, planCoachAnalysis, strengthEvidence, trainingEvidence, type AnalyticalQuery} from './coach-analysis';
import {scrubCoachText,validChatPrompt,type ChatTurn} from './coach-chat';
import {coachCalendar} from './coach-calendar';
import type {CoachAnalysis} from './coach-tools';
import {discoverPartners,taggedUsernames,type PartnerWorkout} from './coach-partners';
import type {Template,Workout} from './model';
import {portionSchema,portionValues,type Entry} from './nutrition';

const limit=500;
export class CoachEvidenceError extends Error {}
const mean=(values:number[])=>values.length?Math.round(values.reduce((sum,value)=>sum+value,0)/values.length*10)/10:null;
function rows<T>(result:{data:T[]|null;error:unknown}){
  if(result.error) throw new CoachEvidenceError('Coach could not load those fitness records. Retry or choose a shorter date range.');
  return {data:(result.data??[]).slice(0,limit),capped:(result.data?.length??0)>limit};
}

export async function retrieveCoachEvidence(client:SupabaseClient,owner:string,prompt:string,history:ChatTurn[],signal:AbortSignal,
  options?:{queries:CoachAnalysis[];handles:ReadonlyMap<string,string>;aliasFor:(handle:string)=>string;text:(text:string)=>string},
  calendar=coachCalendar()){
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(7000)]);
  const {dayKey,midnight,timezone}=calendar;
  const today=dayKey(new Date());
  const previous=history.find(turn=>turn.answer)?.prompt??'';
  const plans:CoachAnalysis[]=options?.queries??planCoachAnalysis(prompt,previous,today);
  async function readPartnerHistory(query:AnalyticalQuery,partnerDeadline:AbortSignal){
    const workouts=new Map<string,PartnerWorkout>();
    const pageSize=200;
    let expected:number|null=null;
    for(let offset=0;;){
      const read=client.from('workouts').select('id,started_at,ended_at,notes',offset===0?{count:'exact'}:{})
        .eq('user_id',owner).lt('started_at',midnight(shiftDay(query.through,1)));
      if(query.from) read.gte('started_at',midnight(query.from));
      const page=await read.order('started_at',{ascending:false}).order('id').range(offset,offset+pageSize-1).abortSignal(partnerDeadline);
      if(page.error||!page.data) throw new CoachEvidenceError('Coach could not read the complete training history. Try again or choose a shorter period.');
      const records=page.data as PartnerWorkout[];
      if(offset===0) expected=page.count;
      if(expected!==null&&expected>10_000) throw new CoachEvidenceError('Choose a shorter period to review up to 10,000 workouts.');
      for(const workout of records){
        if(workouts.has(workout.id)) throw new CoachEvidenceError('Workout history changed during partner analysis. Try again.');
        workouts.set(workout.id,workout);
      }
      offset+=records.length;
      if(!records.length||expected===offset) break;
      partnerDeadline.throwIfAborted();
    }
    if(expected!==workouts.size) throw new CoachEvidenceError('Coach could not verify the complete training history. Try again.');
    partnerDeadline.throwIfAborted();
    return [...workouts.values()];
  }
  if(!options&&plans[0]?.tool==='partners'){
    const query=analyticalQuery.parse(plans[0]);
    const records=await readPartnerHistory(query,AbortSignal.any([signal,AbortSignal.timeout(25000)]));
    return {local:partnerReply(records,query,prompt,previous,dayKey)};
  }
  const workoutRows=(query:AnalyticalQuery,fields:string,maximum=limit)=>client.from('workouts').select(fields).eq('user_id',owner)
    .gte('started_at',midnight(query.from??'1900-01-01')).lt('started_at',midnight(shiftDay(query.through,1)))
    .order('started_at',{ascending:false}).order('id').limit(maximum+1).abortSignal(deadline);
  const weights=(query:AnalyticalQuery)=>client.from('body_measurements').select('day,value').eq('user_id',owner)
    .eq('kind','weight').gte('day',query.from??'1900-01-01').lte('day',query.through)
    .order('day',{ascending:false}).limit(limit+1).abortSignal(deadline);
  async function readTraining(query:CoachAnalysis,maximum:number){
    const training=rows(await workoutRows(analyticalQuery.parse({tool:query.tool,from:query.from,through:query.through,compare:query.compare}),
      'id,title,started_at,ended_at,routine_id'+(query.partner?',notes':'')+
      ',workout_exercises(position,title,template_id,superset_id,workout_sets(position,type,weight_kg,reps,duration_seconds,distance_meters))',maximum));
    const workouts=training.data as unknown as Workout[];
    const templateIds=[...new Set(workouts.flatMap(row=>row.workout_exercises.map(exercise=>exercise.template_id)))];
    const batches=[];
    for(let index=0;index<Math.min(templateIds.length,500);index+=50){
      batches.push(client.from('exercise_templates').select('id,title,type,primary_muscle,secondary_muscles')
        .eq('user_id',owner).in('id',templateIds.slice(index,index+50)).abortSignal(deadline));
    }
    const templates=new Map<string,Template>();
    for(const batch of await Promise.all(batches)) for(const template of rows(batch).data) templates.set(template.id,template);
    return {workouts,templates,capped:training.capped||templateIds.length>500};
  }
  const trainingByWindow=new Map<string,ReturnType<typeof readTraining>>();
  function trainingFor(query:CoachAnalysis,maximum=limit){
    const key=JSON.stringify([query.from,query.through,Boolean(query.partner),maximum]);
    let training=trainingByWindow.get(key);
    if(!training){
      training=readTraining(query,maximum);
      trainingByWindow.set(key,training);
    }
    return training;
  }
  async function workoutDetails(input:CoachAnalysis){
    const offset=input.offset??0;
    const pageSize=input.limit??2;
    const maximum=input.partner||input.exercise||input.workoutTitle?limit:Math.min(limit,offset+pageSize);
    const selected=await trainingFor(input,maximum);
    const handle=input.partner?options?.handles.get(input.partner):undefined;
    const matching=selected.workouts.filter(workout=>(!handle||taggedUsernames(workout.notes??'').has(handle))&&
      (!input.workoutTitle||exerciseMatches(workout.title??'',input.workoutTitle))&&
      (!input.exercise||workout.workout_exercises.some(exercise=>exerciseMatches(exercise.title??selected.templates.get(exercise.template_id)?.title??'',input.exercise!))));
    const page=matching.slice(offset,offset+pageSize);
    const history=input.compare&&page.length?await trainingFor({tool:'workouts',from:null,through:dayKey(page[0].started_at)}):undefined;
    const safeText=(text:string)=>validChatPrompt(text)?(options?.text(text)??scrubCoachText(text)).slice(0,100):'[label removed]';
    let remainingSets=64;
    const sessions=page.map(workout=>({
      day:dayKey(workout.started_at),startedAt:workout.started_at,
      ...workoutMetrics(workout,selected.templates),
      exercises:workout.workout_exercises.filter(exercise=>!input.exercise||
        exerciseMatches(exercise.title??selected.templates.get(exercise.template_id)?.title??'',input.exercise))
        .sort((left,right)=>left.position-right.position).slice(0,24).map(exercise=>{
          const template=selected.templates.get(exercise.template_id);
          const sets=[...exercise.workout_sets].sort((left,right)=>left.position-right.position);
          const listed=sets.slice(0,remainingSets);
          remainingSets-=listed.length;
          const volumes=sets.flatMap(set=>volume(set,template)??[]);
          const comparable=loaded(template)?history?.workouts.filter(row=>row.started_at<workout.started_at)
            .flatMap(row=>{
              const workingSets=row.workout_exercises.filter(item=>item.template_id===exercise.template_id)
                .sort((a,b)=>a.position-b.position).flatMap(item=>item.workout_sets.filter(working).sort((a,b)=>a.position-b.position));
              const loads=workingSets.flatMap(set=>set.weight_kg!=null&&set.weight_kg>0?[set.weight_kg]:[]);
              if(!loads.length) return [];
              const estimated=workingSets.flatMap(set=>estimate(set.weight_kg??0,set.reps??0)??[]);
              const volumes=workingSets.flatMap(set=>volume(set,template)??[]);
              return [{day:dayKey(row.started_at),heaviestKg:Math.max(...loads),estimated1RMKg:estimated.length?Math.max(...estimated):null,
                volumeKg:volumes.length?sum(volumes):null,sets:workingSets}];
            }):undefined;
          const previous=comparable?.[0];
          const weightRecord=comparable?.reduce<typeof previous>((record,row)=>!record||row.heaviestKg>record.heaviestKg?row:record,undefined);
          return {exercise:safeText(exercise.title??template?.title??'Unlabelled exercise'),
            primary:template?.primary_muscle??null,secondary:template?.secondary_muscles??[],
            volumeKg:volumes.length?sum(volumes):null,loggedSets:sets.length,
            sets:listed.map(set=>[set.position+1,set.type,set.reps??null,set.weight_kg??null,set.duration_seconds??null,set.distance_meters??null]),
            history:comparable?{sessions:comparable.length,bounded:history?.capped,
              previous:previous&&{day:previous.day,sets:previous.sets.slice(0,5).map(set=>[set.reps??null,set.weight_kg??null]),loggedWorkingSets:previous.sets.length},
              bestPriorWeightKg:weightRecord?.heaviestKg??null,bestPriorWeightDay:weightRecord?.day??null,
              bestPriorEstimated1RMKg:comparable.some(row=>row.estimated1RMKg!==null)?
                Math.round(Math.max(...comparable.map(row=>row.estimated1RMKg??0))*10)/10:null,
              averageSessionHeaviestKg:mean(comparable.map(row=>row.heaviestKg)),
              averageSessionVolumeKg:mean(comparable.flatMap(row=>row.volumeKg??[])),
              averageEstimated1RMKg:mean(comparable.flatMap(row=>row.estimated1RMKg??[]))}:undefined};
        }),
      loggedExercises:workout.workout_exercises.length,
    }));
    return {matchingWorkouts:maximum===limit||matching.length<=maximum?matching.length:null,capped:selected.capped,
      detailsTruncated:sessions.some(session=>session.exercises.some(exercise=>exercise.sets.length<exercise.loggedSets)||
        !input.exercise&&session.exercises.length<session.loggedExercises),
      nextOffset:offset+page.length<matching.length?offset+page.length:null,
      setFields:['number','type','reps','kg','seconds','meters'],previousSetFields:['reps','kg'],sessions};
  }
  let firstWorkout:Promise<string|undefined>|undefined;
  async function readFirstWorkout(){
    const result=await client.from('workouts').select('started_at').eq('user_id',owner)
      .order('started_at',{ascending:true}).limit(1).abortSignal(deadline);
    const first=rows(result).data[0];
    return first?dayKey(first.started_at):undefined;
  }
  async function execute(input:CoachAnalysis){
    const {from,through,tool,compare}=input;
    const query=analyticalQuery.parse({from,through,tool,compare});
    const window={tool,from,through};
    if(through>today||from&&from<'1900-01-01') return {...window,result:{error:'Choose a recorded date range ending today or earlier.'}};
    const handle=input.partner?options?.handles.get(input.partner):undefined;
    if(input.partner&&!handle) return {...window,result:{error:'The referenced partner could not be resolved. Ask for their workout tag.'}};
    if(handle&&['nutrition','bodyweight','goals'].includes(tool)){
      return {...window,result:{error:'Compare partner tags in workout evidence and use dates for this dataset.'}};
    }
    if(tool==='bodyweight'){
      const sample=rows(await weights(query));
      const latest=sample.data[0];
      const oldest=sample.data.at(-1);
      return {...window,capped:sample.capped,result:{samples:sample.data.length,oldest,latest,
        changeKg:latest&&oldest&&sample.data.length>1?Math.round((latest.value-oldest.value)*10)/10:null}};
    }
    if(tool==='nutrition'){
      const baseline=shiftDay(through,-35);
      const start=from&&from<baseline?from:from?baseline:'1900-01-01';
      const [entries,completed,target,body]=await Promise.all([
        client.from('nutrition_entries').select('day,portion').eq('user_id',owner).gte('day',start).lte('day',through)
          .order('day',{ascending:false}).order('id').limit(limit+1).abortSignal(deadline),
        client.from('nutrition_days').select('day').eq('user_id',owner).gte('day',start).lte('day',through)
          .order('day',{ascending:false}).limit(limit+1).abortSignal(deadline),
        client.from('nutrition_targets').select('day,kcal,protein,carbs,fat').eq('user_id',owner).lte('day',through)
          .order('day',{ascending:false}).limit(1).abortSignal(deadline).maybeSingle(),
        weights({...query,from:baseline}),
      ]);
      const foods=rows(entries);
      const flags=rows(completed);
      const measurements=rows(body);
      if(target.error) throw new CoachEvidenceError('Coach could not load your nutrition target. Try again.');
      const invalid=new Set<string>();
      if(foods.capped) invalid.add(foods.data.at(-1)!.day);
      if(flags.capped) for(const row of foods.data) if(row.day<flags.data.at(-1)!.day) invalid.add(row.day);
      const valid:Entry[]=foods.data.flatMap(row=>{
        const portion=portionSchema.safeParse(row.portion);
        if(!portion.success){invalid.add(row.day);return [];}
        return [{day:row.day,portion:portion.data} as Entry];
      });
      const complete=flags.data.map(row=>row.day).filter(day=>!invalid.has(day));
      const completeSet=new Set(complete);
      const diary=new Map<string,ReturnType<typeof portionValues>[]>();
      for(const row of valid){
        if(invalid.has(row.day)||from&&row.day<from) continue;
        const portions=diary.get(row.day)??[];
        portions.push(portionValues(row.portion));
        diary.set(row.day,portions);
      }
      const completedDiary=[...diary].filter(([day])=>completeSet.has(day));
      const nutrients=['kcal','protein','carbs','fat'] as const;
      return {...window,capped:foods.capped||flags.capped,result:{
        loggedDaysWithEntries:diary.size,completedDaysWithEntries:completedDiary.length,
        requestedDays:from?(Date.parse(through)-Date.parse(from))/86400000+1:null,
        selectedDay:from===through?{complete:completeSet.has(through),
          totals:Object.fromEntries(nutrients.map(key=>{
            const portions=diary.get(through)??[];
            return [key,portions.length&&portions.every(portion=>typeof portion[key]==='number')?
              Math.round(portions.reduce((total,portion)=>total+(portion[key]??0),0)*10)/10:null];
          }))}:undefined,
        nutrients:Object.fromEntries(nutrients.map(key=>{
          const totals=completedDiary.flatMap(([,portions])=>portions.every(portion=>typeof portion[key]==='number')?
            [portions.reduce((total,portion)=>total+(portion[key]??0),0)]:[]);
          return [key,{days:totals.length,mean:mean(totals)}];
        })),
        target:target.data,maintenance:adaptiveMaintenance(shiftDay(through,1),valid,complete,measurements.data),
      }};
    }
    if(tool==='goals'){
      const [goals,body]=await Promise.all([
        client.from('goals').select('kind,target,deadline,created_at').eq('user_id',owner).eq('status','active')
          .order('created_at',{ascending:false}).order('id').limit(8).abortSignal(deadline),
        weights({...query,from:null}),
      ]);
      if(goals.error) throw new CoachEvidenceError('Coach could not load goal progress. Try again.');
      const weight=rows(body).data[0]??null;
      const progress=await Promise.all((goals.data??[]).map(async goal=>{
        const {kind,target,deadline:due}=goal;
        if(kind==='weight') return {kind,target,due,latestWeight:weight};
        const created=dayKey(goal.created_at);
        const start=kind==='weekly_workouts'?weekKey(through):created;
        const count=await client.from('workouts').select('id',{count:'exact',head:true}).eq('user_id',owner)
          .gte('started_at',midnight(start)).lt('started_at',midnight(shiftDay(through,1))).abortSignal(deadline);
        if(count.error) throw new CoachEvidenceError('Coach could not count workouts for your goal. Try again.');
        return {kind,target,due,from:start,through,workouts:count.count};
      }));
      return {...window,result:{goals:progress}};
    }
    if(tool==='workouts'||tool==='notes'){
      if(tool==='workouts'&&(input.detail||input.compare||input.exercise||input.workoutTitle||input.limit||input.offset||from===through)){
        const result=await workoutDetails(input);
        return {...window,capped:result.capped,result};
      }
      const fields='started_at,ended_at'+(tool==='notes'?',notes,workout_exercises(notes)':handle?',notes':'');
      const sample=rows(await workoutRows(query,fields));
      const records=sample.data as unknown as Workout[];
      const term=input.noteContains?.toLowerCase();
      const relevant=tool==='notes'?records.filter(row=>[row.notes,...(row.workout_exercises??[]).map(exercise=>exercise.notes)]
        .some(note=>note&&(term?note.toLowerCase().includes(term):note.trim()))):records;
      const recentDetails=tool==='workouts'&&relevant.length?await workoutDetails({...input,limit:1}):undefined;
      const summarize=(group:Workout[])=>({matchingWorkouts:group.length,recent:group.slice(0,10).map(row=>({
        day:dayKey(row.started_at),minutes:Math.round((Date.parse(row.ended_at)-Date.parse(row.started_at))/60000),
      }))});
      const tagged=handle?relevant.filter(row=>taggedUsernames(row.notes??'').has(handle)):[];
      const taggedRows=new Set(tagged);
      return {...window,capped:sample.capped,result:handle?{partner:input.partner,keywordUsed:Boolean(term),
        tagged:summarize(tagged),other:summarize(relevant.filter(row=>!taggedRows.has(row))),recentDetails}:
        {keywordUsed:Boolean(term),...summarize(relevant),recentDetails}};
    }
    if(tool==='partners'){
      const records=await readPartnerHistory(query,deadline);
      const cohort=records.filter(row=>handle?taggedUsernames(row.notes??'').has(handle):taggedUsernames(row.notes??'').size>0);
      const selected=new Set(cohort.map(row=>row.id));
      const other=records.filter(row=>!selected.has(row.id));
      const summarize=(sample:PartnerWorkout[])=>({workouts:sample.length,meanDurationMinutes:mean(sample.map(row=>
        (Date.parse(row.ended_at)-Date.parse(row.started_at))/60000).filter(minutes=>minutes>0))});
      const ranking=discoverPartners(records,dayKey).partners;
      return {...window,result:{workoutsReviewed:records.length,partner:input.partner,tagged:summarize(cohort),other:summarize(other),
        partnerCount:ranking.length,partners:(handle?ranking.filter(row=>row.username===handle):ranking).slice(0,8)
          .map(row=>({partner:options?.aliasFor(row.username),workouts:row.count,lastTaggedDay:row.last,sharePercent:Math.round(row.percentage*100)/100}))}};
    }
    const training=trainingFor({...query,partner:input.partner});
    if(tool!=='strength') firstWorkout??=readFirstWorkout();
    const [{workouts,templates,capped},first]=await Promise.all([training,firstWorkout]);
    const relative=tool==='strength'&&input.relative;
    const body=relative?rows(await weights({...query,from:from?shiftDay(from,-7):null})).data
      .map(row=>({...row,kind:'weight',id:'',source:'recorded'})):[];
    const exercise=input.exercise;
    const cohort=handle?new Set(workouts.filter(row=>taggedUsernames(row.notes??'').has(handle)).map(row=>row.id)):undefined;
    const summarize=(sample:Workout[])=>{
      const selected=exercise?sample.flatMap(row=>{
        const exercises=row.workout_exercises.filter(item=>exerciseMatches(templates.get(item.template_id)?.title??'',exercise));
        return exercises.length?[{...row,workout_exercises:exercises}]:[];
      }):sample;
      return trainingEvidence(selected,templates,query,capped,first,dayKey,timezone);
    };
    return {...window,capped,result:tool==='strength'?strengthEvidence(workouts,templates,prompt,body,previous,
      {exercise:input.exercise,reps:input.reps,cohort},dayKey):cohort?{partner:input.partner,
        tagged:summarize(workouts.filter(row=>cohort.has(row.id))),other:summarize(workouts.filter(row=>!cohort.has(row.id)))}:
        {...summarize(workouts),detail:input.detail||workouts.length===1?await workoutDetails(input):undefined}};
  }
  const results=await Promise.all(plans.map(execute));
  // Never truncate JSON inside an evidence item.
  const evidence:typeof results=[];
  const toolResults=results.map(result=>{
    if(new TextEncoder().encode(JSON.stringify([...evidence,result])).length>5200){
      return {error:'The result exceeded the evidence limit. Ask for a narrower range.'};
    }
    evidence.push(result);
    return result;
  });
  deadline.throwIfAborted();
  return {toolResults,material:JSON.stringify({results:evidence,omitted:results.length-evidence.length}),references:results.length?{label:results.map(result=>
    `${result.tool}: ${result.from??'recorded history'} – ${result.through}${'capped' in result&&result.capped?' (bounded sample)':''}`).join(' · '),dates:[]}:undefined};
}
