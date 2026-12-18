'use client';

import {useRouter} from 'next/navigation';
import {useLayoutEffect, useState} from 'react';
import {HlsPlayer as SharedHlsPlayer, type HlsPlayerProps} from '@hallelujahhomechurch/ui/player';
import '@hallelujahhomechurch/ui/player.css';
import {createPlayerDiagnosticReporter} from '@/lib/player-observability';
import {useMediaQuery} from './use-media-query';
export type {PlayerLabels} from '@hallelujahhomechurch/ui/player';

export function HlsPlayer(props:HlsPlayerProps) {
  const router=useRouter();
  // The shared audio controller reads the video rate on mount, before the
  // first asynchronous ratechange from a restored DVR bookmark.
  const {videoRef}=props;
  const [initialRate]=useState(()=>props.playbackMode==='live'&&props.recoverForeground?props.resume?.rate:undefined);
  useLayoutEffect(()=>{
    const video=videoRef.current;
    if(!video||!initialRate||initialRate===1)return;
    video.defaultPlaybackRate=initialRate;
    video.playbackRate=initialRate;
  },[videoRef,initialRate]);
  const [onDiagnostic]=useState(createPlayerDiagnosticReporter);
  const touchControls = useMediaQuery('(pointer: coarse)');
  return <SharedHlsPlayer {...props} onMinimize={touchControls ? props.onMinimize : undefined} onDiagnostic={onDiagnostic} onNavigate={href=>router.push(href)}/>;
}
