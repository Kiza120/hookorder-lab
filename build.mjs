import {readFileSync,writeFileSync} from 'node:fs';
const engine=readFileSync(new URL('./core.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
if (/<\/script/i.test(engine)) throw new Error('Core contains unsafe script terminator');
const source=readFileSync(new URL('./web.template.html',import.meta.url),'utf8');
if(source.split('/*__CORE__*/').length!==2)throw new Error('Invalid template marker');
writeFileSync(new URL('./index.html',import.meta.url),source.replace('/*__CORE__*/',()=>engine));
