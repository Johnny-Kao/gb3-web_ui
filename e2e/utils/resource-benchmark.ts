import {readFileSync} from 'node:fs';
import type {Page} from '@playwright/test';
import type {test as fixtureTest} from '../fixtures';

type Sample = {id: number; cpuTime: number};
function rss(id: number): number | null {
  try {
    const match=readFileSync('/proc/'+id+'/status','utf8').match(/^VmRSS:\s+(\d+)\s+kB/m);
    return match ? Number(match[1])*1024 : null;
  } catch { return null; }
}
function pss(id: number): number | null {
  try {
    const match=readFileSync('/proc/'+id+'/smaps_rollup','utf8').match(/^Pss:\s+(\d+)\s+kB/m);
    return match ? Number(match[1])*1024 : null;
  } catch { return null; }
}
const sessions=new WeakMap<Page,{finish:()=>Promise<Record<string,unknown>>}>();
export function installResourceBenchmark(test: typeof fixtureTest) {
  if (process.env['GB3_INTEGRATED_BENCHMARK'] !== '1') return;
  test.beforeEach(async ({browser,page})=>{
    await page.addInitScript(()=>performance.setResourceTimingBufferSize(10000));
    const cdp=await browser.newBrowserCDPSession();
    const last=new Map<number,number>();
    let cpu=0, peakRss=0, peakPss=0, lastRss=0, lastPss=0, samples=0, pssSamples=0, missingRss=0;
    let mapRequests=0,capabilityRequests=0;
    page.on('request',request=>{
      const u=new URL(request.url());
      const kind=[...u.searchParams].find(([k])=>k.toLowerCase()==='request')?.[1]?.toLowerCase();
      if(kind==='getmap') mapRequests++;
      if(kind==='getcapabilities') capabilityRequests++;
    });
    async function sample(initial=false) {
      const data=await cdp.send('SystemInfo.getProcessInfo');
      const items=data.processInfo as Sample[];
      let sumRss=0,sumPss=0,completePss=true,completeRss=true;
      for(const p of items){
        const previous=last.get(p.id);
        if(!initial) cpu+=Math.max(0,p.cpuTime-(previous??0));
        last.set(p.id,p.cpuTime);
        const r=rss(p.id), v=pss(p.id);
        if(r===null){completeRss=false;missingRss++;}else sumRss+=r;
        if(v===null)completePss=false;else sumPss+=v;
      }
      if(completeRss&&items.length){lastRss=sumRss;peakRss=Math.max(peakRss,sumRss);samples++;}
      if(completePss&&items.length){lastPss=sumPss;peakPss=Math.max(peakPss,sumPss);pssSamples++;}
    }
    await sample(true);
    const startRss=lastRss,startPss=pssSamples?lastPss:null;
    let samplerError: string|null=null;
    let pending:Promise<void>|undefined;
    const start=performance.now();
    const timer=setInterval(()=>{
      if(pending)return;
      pending=sample().catch(err=>{samplerError=String(err);}).finally(()=>{pending=undefined;});
    },1000);
    sessions.set(page,{finish:async()=>{
      const elapsedMs=performance.now()-start;
      clearInterval(timer);
      await pending;
      await sample().catch(err=>{samplerError=String(err);});
      const resource=await page.evaluate(()=>{
        const entries=(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(e=>new URL(e.name).origin===location.origin);
        const code=entries.filter(e=>/\.(?:m?js|css)$/.test(new URL(e.name).pathname));
        return {localTransferBytes:entries.reduce((s,e)=>s+e.transferSize,0),
          codeTransferBytes:code.reduce((s,e)=>s+e.transferSize,0),
          codeDecodedBytes:code.reduce((s,e)=>s+e.decodedBodySize,0),
          codeRequests:code.length};
      }).catch(()=>null);
      await cdp.detach();
      return {elapsedMs,cpuSeconds:samplerError?null:cpu,peakRssBytes:samples?peakRss:null,
        finalRssBytes:samples?lastRss:null,startRssBytes:startRss||null,
        peakPssBytes:pssSamples?peakPss:null,finalPssBytes:pssSamples?lastPss:null,startPssBytes:startPss,
        samples,pssSamples,missingRss,samplerError,mapRequests,capabilityRequests,...resource};
    }});
  });
  test.afterEach(async ({page},info)=>{
    const session=sessions.get(page);
    if(!session)return;
    try {
      const metrics=await session.finish();
      console.log('GB3_INTEGRATED_METRIC '+JSON.stringify({variant:process.env['GB3_BENCHMARK_VARIANT'],scenario:info.title,repeat:info.repeatEachIndex,status:info.status,...metrics}));
    }catch(error){console.log('GB3_INTEGRATED_METRIC '+JSON.stringify({variant:process.env['GB3_BENCHMARK_VARIANT'],scenario:info.title,repeat:info.repeatEachIndex,status:'measurement-error',error:String(error)}));}
  });
}
