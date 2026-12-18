import * as Sentry from '@sentry/nextjs';

const names=['seeking','waiting','seeked','playing','ratechange','frame','hls-error'];
const types=['unknown','networkError','mediaError','muxError','keySystemError','otherError'];
const details=['unknown','bufferStalledError','bufferSeekOverHole','bufferNudgeOnStall','bufferAppendError','bufferAppendingError','fragLoadError','fragLoadTimeOut','fragParsingError'];
const object=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;

// Re-project the optional SDK callback at the telemetry trust boundary.
export function sanitizePlayerDiagnostic(value:unknown){
  const batch=object(value);
  if(!batch||batch.version!==1||typeof batch.backend!=='string'||!['hls','native','unknown'].includes(batch.backend)||typeof batch.mode!=='string'||!['live','vod'].includes(batch.mode)||typeof batch.videoFrameSupport!=='string'||!['supported','unsupported'].includes(batch.videoFrameSupport)||!Array.isArray(batch.events))return null;
  const mediaSource=typeof batch.mediaSource==='string'&&['media-source','managed-media-source','none'].includes(batch.mediaSource)?batch.mediaSource:'unknown';
  const events:Record<string,unknown>[]=[];
  for(const value of batch.events.slice(0,24)){
    const event=object(value);if(!event||typeof event.event!=='string'||!names.includes(event.event))continue;
    if(typeof event.elapsedMs!=='number'||!Number.isFinite(event.elapsedMs)||event.elapsedMs<0||event.elapsedMs>8000)continue;
    const safe:Record<string,unknown>={event:event.event,elapsedMs:event.elapsedMs};
    for(const [key,max] of Object.entries({currentTime:604800,rate:16,readyState:4,videoTime:604800,presentedFrames:1e9})){
      const number=event[key];if(typeof number==='number'&&Number.isFinite(number)&&number>=0&&number<=max)safe[key]=number;
    }
    for(const key of ['seeking','paused','fatal'])if(typeof event[key]==='boolean')safe[key]=event[key];
    if(event.event==='hls-error'){
      safe.type=typeof event.type==='string'&&types.includes(event.type)?event.type:'unknown';
      safe.details=typeof event.details==='string'&&details.includes(event.details)?event.details:'unknown';
    }
    events.push(safe);
  }
  return events.length?{version:1,backend:batch.backend,mediaSource,mode:batch.mode,videoFrameSupport:batch.videoFrameSupport,events}:null;
}
export function createPlayerDiagnosticReporter(){
  let reports=0;
  return (value:unknown)=>{
    if(reports>=3)return;
    const player=sanitizePlayerDiagnostic(value);if(!player)return;reports++;
    // Preserve bounded values through Sentry's shallow normalization; beforeSend re-projects them.
    try{Sentry.captureMessage('Player seek diagnostic',{level:'info',tags:{player_diagnostic:'seek_v1'},contexts:{player:{observation:JSON.stringify(player)}}});}catch{/* Telemetry must not interrupt playback. */}
  };
}

const renewalResults=['none','accepted','timeout','transient','denied','expired','conflict'] as const;
export type RenewalResult=typeof renewalResults[number];
export type LiveSummary={stalls:number;waitingSeconds:number;recoveryMs:number|null;renewal:RenewalResult};

export function sanitizeLiveSummary(value:unknown){
  const summary=object(value);
  if(!summary)return null;
  const {stalls,waitingSeconds,recoveryMs,renewal}=summary;
  if(typeof stalls!=='number'||!Number.isInteger(stalls)||stalls<0||stalls>1000||
    typeof waitingSeconds!=='number'||!Number.isFinite(waitingSeconds)||waitingSeconds<0||waitingSeconds>86400||
    (recoveryMs!==null&&(typeof recoveryMs!=='number'||!Number.isInteger(recoveryMs)||recoveryMs<0||recoveryMs>3600000))||
    !renewalResults.some(result=>result===renewal))return null;
  return {stalls,waitingSeconds,recoveryMs,renewal};
}

export function createLiveSummaryReporter(){
  let reports=0;
  return (value:unknown)=>{
    if(reports>=3)return;
    try{
      const summary=sanitizeLiveSummary(value);if(!summary)return;
      // Reserve the final slot for the outcome, even across grant expiry.
      if(reports===2&&summary.renewal!=='accepted'&&summary.renewal!=='denied')return;
      reports++;
      // SDK dedupe runs before beforeSend strips this bounded local ordinal.
      Sentry.captureMessage('Live playback summary',{level:'info',fingerprint:['live_v1',String(reports)],tags:{player_diagnostic:'live_v1'},
        contexts:{player:{observation:JSON.stringify(summary)}}});
    }catch{/* Diagnostics never interrupt playback. */}
  };
}
