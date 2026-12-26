import { open } from 'node:fs/promises';
import { compareStrategies, MODES, parseScenario, MAX_INPUT } from './core.mjs';
async function main(){
  const args=process.argv.slice(2);
  if(!args.length||args[0]==='--help'){
    console.log('Usage: node cli.mjs <scenario.json> [--retries 0..4] [--delay N] [--retry-result ack|fail_before|commit_lost_ack] [--gate unguarded|dedupe|revision]');
    return;
  }
  const filename=args.shift(), settings={}; let gate=null;
  while(args.length){
    const flag=args.shift(), value=args.shift();
    if(value===undefined)throw new Error('Missing option value');
    if(flag==='--retries')settings.maxRetries=Number(value);
    else if(flag==='--delay')settings.retryDelay=Number(value);
    else if(flag==='--retry-result')settings.retryResult=value;
    else if(flag==='--gate' && MODES.includes(value))gate=value;
    else throw new Error('Invalid option: '+flag);
  }
  const file=await open(filename,'r');
  let raw;
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size>MAX_INPUT)throw new Error('Expected regular file ≤ 256 KiB');
    const data=Buffer.alloc(MAX_INPUT+1);
    let offset=0;
    while(offset<data.length){const {bytesRead}=await file.read(data,offset,data.length-offset,null);if(!bytesRead)break;offset+=bytesRead;}
    if(offset>MAX_INPUT)throw new Error('Scenario exceeds 256 KiB');
    raw=new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,offset));
  } finally {await file.close();}
  const report=compareStrategies(parseScenario(raw),settings);
  console.log(JSON.stringify({version:'0.1.0',results:report},null,2));
  if(gate){const s=report.find(x=>x.mode===gate).summary;if(s.entitiesDiverged||s.duplicateEffects||s.unresolvedEvents||s.unackedChains)process.exitCode=2;}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
