/** The same visible stops drive focus recovery and a dialog's normal Tab wrap. */
export function dialogTabStops(node:HTMLElement|null):HTMLElement[]{
 return Array.from(node?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')||[])
  .filter(n=>n.offsetParent!==null&&!n.matches(':disabled'));
}
