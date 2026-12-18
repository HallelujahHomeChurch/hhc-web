import {createHhcWebClient, HhcWebApiError, type MemberLivePlayback, type MemberRecordingPlayback} from '@hallelujahhomechurch/hhc-web-client';
import {createProtectedFetch} from '@/features/weekly/api';

type Authorization = {
  getAccessToken: () => Promise<string | null>;
  refreshAfterUnauthorized: (rejectedToken: string) => Promise<string | null>;
};

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const mediaHosts = new Set(['media.alive.org.tw', 'media-test.alive.org.tw']);

const vodMediaPath = /^\/videos\/[a-zA-Z0-9-]{1,80}\/packages\/[a-f0-9]{32}\/sessions\/[a-zA-Z0-9-]{1,80}\/master\.m3u8$/;
const liveMediaPath = /^\/videos\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/captures\/[a-f0-9]{32}\/sessions\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/master\.m3u8$/;
function mediaCookieURL(mediaURL: string, mode: 'vod'|'live' = 'vod') {
  const media = new URL(mediaURL);
  if (media.protocol !== 'https:' || !mediaHosts.has(media.hostname) || media.port || media.username || media.password || !(mode==='live'?liveMediaPath:vodMediaPath).test(media.pathname) || media.search || media.hash) {
    throw new Error('Invalid media endpoint');
  }
  const cookie = new URL(media);
  cookie.pathname = media.pathname.replace(/\/master\.m3u8$/, '/cookie');
  return {media, cookie};
}

export function createMemberVideoApi(authorization: Authorization, fetcher: Fetcher = globalThis.fetch.bind(globalThis)) {
  const protectedFetch=createProtectedFetch(authorization,fetcher);
  const client = createHhcWebClient({baseUrl: '/api', getAccessToken: () => null, fetcher: protectedFetch});
  async function exchange(playback:Pick<MemberRecordingPlayback,'mediaUrl'|'exchangeCredential'>,mode:'vod'|'live',signal?:AbortSignal){
    const {media,cookie}=mediaCookieURL(playback.mediaUrl,mode);
    const response=await fetcher(cookie,{method:'POST',credentials:'include',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'content-type':'application/json'},body:JSON.stringify({credential:playback.exchangeCredential}),signal});
    if(!response.ok&&mode==='live')throw new HhcWebApiError(response.status,'live_exchange_failed','Media authorization failed');
    if(!response.ok)throw new Error(`Media authorization failed (${response.status})`);
    return media.toString();
  }
  async function clear(url:string,mode:'vod'|'live',signal?:AbortSignal){
    const {cookie}=mediaCookieURL(url,mode);
    await fetcher(cookie,{method:'DELETE',credentials:'include',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  }
  return {
    chatEvents: (id: string, cursor: string, signal: AbortSignal) =>
      protectedFetch(new URL(`/api/member/recordings/${encodeURIComponent(id)}/chat/events`, window.location.origin), {
        signal, cache: 'no-store', redirect: 'error', headers: {Accept: 'text/event-stream', ...(cursor ? {'Last-Event-ID': cursor} : {})}
      }),
    postChat: (id: string, text: string, clientMessageId: string, signal: AbortSignal) =>
      protectedFetch(new URL(`/api/member/recordings/${encodeURIComponent(id)}/chat/messages`, window.location.origin), {
        method: 'POST', signal, cache: 'no-store', redirect: 'error', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({text, clientMessageId})
      }),
    setCommentReaction: client.setRecordingCommentReaction,
    interactions: client.getRecordingInteractions,
    setLike: client.setRecordingLike,
    comments: client.listRecordingComments,
    createComment: client.createRecordingComment,
    updateComment: client.updateRecordingComment,
    deleteComment: client.deleteRecordingComment,
    reportComment: client.reportRecordingComment,
    heartbeat: client.recordPlaybackHeartbeat,
    progress: client.getRecordingProgress,
    claimProgress: client.claimRecordingProgress,
    saveProgress: client.updateRecordingProgress,
    metrics: client.getMemberRecordingMetrics,
    watch:(id:string,signal?:AbortSignal)=>/^[A-Za-z0-9_-]{11}$/.test(id) ? client.resolveVideoWatch(id,signal) : client.resolveRecordingWatch(id,signal),
    upcoming:(options:{cursor?:string;limit?:number;q?:string;signal?:AbortSignal}={})=>client.listMemberBroadcasts(options),
    async broadcastCover(id:string,signal?:AbortSignal) {
      const blob=await client.getMemberBroadcastCover(id,signal);
      if(blob.type!=='image/jpeg'||blob.size<1||blob.size>(1<<20))throw new Error('Invalid broadcast cover');
      return blob;
    },
    async cover(id:string,signal?:AbortSignal) {
      const blob=await client.getMemberRecordingCover(id,signal);
      if(blob.type!=='image/jpeg'||blob.size>(1<<20)) throw new Error('Invalid recording cover');
      return blob;
    },
    async liveCover(id:string,captureId:string,signal?:AbortSignal) {
      const blob=await client.getMemberLiveCover(id,captureId,signal);
      if(blob.type!=='image/jpeg'||blob.size<1||blob.size>(1<<20))throw new Error('Invalid live thumbnail');
      return blob;
    },
    listPage: (options: {limit?:number;cursor?:string;q?:string;signal?:AbortSignal}={})=>client.listMemberRecordingsPage(options),
    list: (signal?: AbortSignal) => client.listMemberRecordings(signal),
    grant: (id: string, scopeId: string, versionId?: string, signal?: AbortSignal) => client.issueRecordingPlayback(id, scopeId, versionId, signal),
    exchange: (playback: MemberRecordingPlayback, signal?:AbortSignal)=>exchange(playback,'vod',signal),
    async exchangeLive(playback:MemberLivePlayback,signal?:AbortSignal){
      const {media}=mediaCookieURL(playback.mediaUrl,'live');
      if(media.pathname!==`/videos/${playback.recordingId}/captures/${playback.captureId}/sessions/${playback.playbackScopeId}/master.m3u8`)throw new Error('Invalid media endpoint');
      return exchange(playback,'live',signal);
    },
    clear: (url:string)=>clear(url,'vod'),
    clearLive: (url:string,signal?:AbortSignal)=>clear(url,'live',signal),
    liveList: (signal?:AbortSignal,q?:string)=>client.listMemberLivestreams({signal,q}),
    liveGrant:(id:string,captureId:string,scopeId:string,signal?:AbortSignal)=>client.issueLiveRecordingPlayback(id,captureId,scopeId,signal),
  };
}
