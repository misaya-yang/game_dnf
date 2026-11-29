/**
 * A portal can open while the player is already standing on it: the last
 * enemy may follow them all the way there. Opening the door isn't itself
 * a decision to leave. A fresh approach, or the existing interact action,
 * still works. Nothing here changes clear conditions or the trigger size.
 */
export class FirstRoomThreshold {
 private wasOpen=false;
 private awaitingUse=false;

 sample(open:boolean,inside:boolean):boolean {
   if(!open||!inside)this.awaitingUse=false;
   else if(!this.wasOpen)this.awaitingUse=true;
   this.wasOpen=open;
   return this.awaitingUse;
 }
}
