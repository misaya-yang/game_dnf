/** The Bell Saint's three scythe cuts have real follow-through and re-cocks.
 * Match the existing three tempo slots; the latter part of a slot has no blade contact. */
export const BELL_SCYTHE_ID='bellsaint-4';
export const BELL_SCYTHE_INTERVAL=.30;
export const BELL_SCYTHE_COUNT=3;
const SWEEP=.15;
export function bellScytheBeat(age:number,interval=BELL_SCYTHE_INTERVAL,count=BELL_SCYTHE_COUNT){
 const safe=Math.max(0,age),beat=Math.min(count-1,Math.floor((safe+1e-8)/interval));
 const local=Math.max(0,safe-beat*interval);
 return {beat:beat+1,live:local<SWEEP,local};
}
export function bellScytheFrame(age:number):number {
 const {beat,local}=bellScytheBeat(age);
 if(local<.050)return 19;
 if(local<.106)return 20;
 if(local<.168)return 21;
 if(beat===BELL_SCYTHE_COUNT)return local<.224?22:23;
 return local<.193?22:local<.216?23:local<.235?24:local<.254?14:local<.277?16:17;
}
