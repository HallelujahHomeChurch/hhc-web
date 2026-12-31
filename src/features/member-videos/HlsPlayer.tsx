'use client';

import {useRouter} from 'next/navigation';
import {useState} from 'react';
import {HlsPlayer as SharedHlsPlayer, type HlsPlayerProps} from '@hallelujahhomechurch/ui/player';
import '@hallelujahhomechurch/ui/player.css';
import {createPlayerDiagnosticReporter} from '@/lib/player-observability';
import {useMediaQuery} from '@/lib/use-media-query';
export type {PlayerLabels} from '@hallelujahhomechurch/ui/player';

export function HlsPlayer(props:HlsPlayerProps) {
  const router=useRouter();
  const [onDiagnostic]=useState(createPlayerDiagnosticReporter);
  const touchControls = useMediaQuery('(pointer: coarse)');
  return <SharedHlsPlayer {...props} onMinimize={touchControls ? props.onMinimize : undefined} onDiagnostic={onDiagnostic} onNavigate={href=>router.push(href)}/>;
}
