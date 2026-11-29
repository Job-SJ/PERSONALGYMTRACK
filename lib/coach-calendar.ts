import {zone} from './analytics';

export function coachCalendar(timezone=zone){
  const format=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});
  const dayKey=(date:string|Date)=>format.format(new Date(date));
  const midnight=(day:string)=>{
    // Find the first instant of the local date, including DST transitions at midnight.
    let low=Date.parse(day)-86400000,high=low+172800000;
    while(high-low>1){
      const middle=Math.floor((low+high)/2);
      if(dayKey(new Date(middle))<day) low=middle;
      else high=middle;
    }
    return new Date(high).toISOString();
  };
  return {dayKey,midnight,timezone};
}
