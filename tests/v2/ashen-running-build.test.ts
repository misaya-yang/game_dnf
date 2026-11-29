import {expect,it} from 'vitest';
import {runningBuildLabel} from '../../src/ui/buildBadge';

it('the displayed fingerprint is the actually executing entry, not the package version or URL query',()=>{
 expect(runningBuildLabel('http://localhost:8080/app/game-DeKvDQXZ.js')).toBe('DeKvDQXZ');
 expect(runningBuildLabel('https://local.test/app/game-ByIvdTV-.js?refresh=abc')).toBe('ByIvdTV-');
 expect(runningBuildLabel('http://localhost:5173/src/ui/buildBadge.ts')).toBe('开发预览');
});
