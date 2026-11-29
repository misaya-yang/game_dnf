/** The executing bundle, not the checkout or server directory it came from. */
export function runningBuildLabel(moduleUrl:string):string{
 const game=moduleUrl.match(/\/game-([A-Za-z0-9_-]+)\.js(?:[?#]|$)/);
 return game?.[1]??'开发预览';
}
export const runningBuild=runningBuildLabel(import.meta.url);
