'use client';
import {afterPageLoad, onRecovery, registerSiteWorker} from '@/lib/site-worker';
import {captureHandledError} from '@/lib/observability';
import {useEffect} from 'react';
import {isWeeklyReaderEnabled} from '@/features/weekly-reader/enabled';

export function ReaderServiceWorker() {
  useEffect(() => {
    if (!isWeeklyReaderEnabled() || !('serviceWorker' in navigator)) return;
    let active = true;
    let cancelRetry: (() => void) | undefined;
    const cancelLoad = afterPageLoad(() => {
      void registerSiteWorker().catch(() => {
        if (!active) return;
        cancelRetry = onRecovery(() => {
          void registerSiteWorker().catch(error => {
            captureHandledError(error, {operation: 'reader.worker_retry', level: 'warning'});
          });
        });
      });
    });
    return () => {
      active = false;
      cancelLoad();
      cancelRetry?.();
    };
  }, []);
  return null;
}
