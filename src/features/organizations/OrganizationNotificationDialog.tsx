'use client'
import {OrganizationHistorySkeleton} from './OrganizationLoading'
import {LoadingStatus} from '@/components/ui/ContentLoading'

import { Button, Dialog } from '@hallelujahhomechurch/ui'
import { useEffect, useId, useState } from 'react'

import { useOrganizationApi } from './context'
import { useOrganizationMessages } from './context'
import type { UnitNotificationPage, UnitNotificationPreview } from './notifications-api'
import { isForbidden, useManagedMutation } from './organization-state'

const subjectLimit = 120
const bodyByteLimit = 20000

export function OrganizationNotificationDialog({ unitId, isOpen, onOpenChange, onForbidden }: { unitId: string; isOpen: boolean; onOpenChange: (open: boolean) => void; onForbidden?: () => void }) {
  const { unitNotificationsApi } = useOrganizationApi()
  const { messages: { organizations: t }, locale } = useOrganizationMessages()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [preview, setPreview] = useState<UnitNotificationPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [historyResult,setHistoryResult]=useState<{scope:string;value:UnitNotificationPage}|null>(null)
  const [page, setPage] = useState(1)
  const historyScope=`${unitId}:${page}`
  const history=historyResult?.scope===historyScope?historyResult.value:null
  const [historyLoading,setHistoryLoading]=useState(true)
  const [revision, setRevision] = useState(0)
  const [historyError, setHistoryError] = useState(false)
  const [previewError, setPreviewError] = useState(false)
  const [composing, setComposing] = useState(false)
  const id = useId()
  const [sent, setSent] = useState(false)
  const { mutate, pending, error } = useManagedMutation()
  const [readDenied, setReadDenied] = useState(false)
  const denied = readDenied || error === 'forbidden'
  useEffect(() => {
    if (!denied) return
    if (onForbidden) onForbidden()
    else onOpenChange(false)
  }, [denied, onForbidden, onOpenChange])

  const subjectCount = [...subject.trim()].length
  const bodyBytes = new TextEncoder().encode(body).length
  const remaining = Math.max(0, bodyByteLimit - bodyBytes)
  const subjectOver = !composing && subjectCount > subjectLimit
  const bodyOver = !composing && bodyBytes > bodyByteLimit
  const valid = !composing && Boolean(subject.trim() && body.trim()) && !subjectOver && !bodyOver

  useEffect(() => {
    if (!isOpen || denied) return
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) { setHistoryError(false); setHistoryLoading(true) } })
    void unitNotificationsApi.list(unitId, page, 10, controller.signal)
      .then(value => { if (!controller.signal.aborted) setHistoryResult({scope:historyScope,value}) })
      .catch(reason => {
        if (controller.signal.aborted) return
        if (isForbidden(reason)) setReadDenied(true)
        else setHistoryError(true)
      })
      .finally(()=>{if(!controller.signal.aborted)setHistoryLoading(false)})
    return () => controller.abort()
  }, [isOpen, denied, page, revision, unitId, unitNotificationsApi, historyScope])

  async function previewAudience() {
    setPreviewing(true); setPreviewError(false); setSent(false)
    try { setPreview(await unitNotificationsApi.preview(unitId)) }
    catch (reason) {
      setPreview(null)
      if (isForbidden(reason)) setReadDenied(true)
      else setPreviewError(true)
    }
    finally { setPreviewing(false) }
  }
  async function send() {
    if (denied || !valid || !preview) return
    if (await mutate(JSON.stringify([unitId, subject.trim(), body]), key => unitNotificationsApi.submit(unitId, subject.trim(), body, key))) {
      setSubject(''); setBody(''); setPreview(null); setSent(true); setPage(1); setRevision(value => value + 1)
    }
  }
  const channelStatus = (status: string) => {
    if (['draft', 'scheduled', 'queued', 'paused'].includes(status)) return t.queued
    if (['processing', 'running', 'sending'].includes(status)) return t.processing
    if (status === 'completed') return t.completed
    return t.failed
  }

  if (denied) return null
  return <Dialog isOpen={isOpen} onOpenChange={open => { if (!pending && !previewing) onOpenChange(open) }} title={t.notifications} closeLabel={t.cancel}>
    <div className="organization-dialog-stack">
      <p className="muted-copy">{t.notificationHint}</p>
      {previewError || error ? <p className="form-error" role="alert">{error === 'conflict' ? t.conflict : t.requestFailed}</p> : null}
      {sent ? <p className="organization-success" role="status">{t.sent}</p> : null}
      <fieldset disabled={pending || previewing} className="organization-dialog-stack"
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}>
        <label>{t.subject}<input className="organization-input" value={subject}
          aria-describedby={id + '-subject'} aria-invalid={subjectOver}
          onChange={event => { setSubject(event.target.value); setPreview(null); setSent(false) }} /></label>
        <p id={id + '-subject'} className={subjectOver ? 'form-error' : 'muted-copy'}>
          {subjectCount} / {subjectLimit} {subjectOver && <strong role="alert">{t.overLimit} +{subjectCount - subjectLimit}</strong>}
        </p>
        <label>{t.body}<textarea className="organization-input" rows={6} value={body}
          aria-describedby={id + '-body'} aria-invalid={bodyOver}
          onChange={event => { setBody(event.target.value); setPreview(null); setSent(false) }} /></label>
        <p id={id + '-body'} className={bodyOver ? 'form-error' : 'muted-copy'}>
          {'oneByteRemaining' in t && remaining === 1 ? t.oneByteRemaining : t.remainingBytes.replace('{count}', remaining.toLocaleString(locale))} {bodyOver && <strong role="alert">{t.overLimit} +{bodyBytes - bodyByteLimit}</strong>}
        </p>
      </fieldset>
      {preview ? <section className="organization-confirmation">
        <p>{t.sendConfirm}</p>
        <dl className="organization-counts"><div><dt>{t.audience}</dt><dd>{preview.audienceAccounts}</dd></div><div><dt>{t.emailRecipients}</dt><dd>{preview.emailRecipients}</dd></div><div><dt>{t.webPushDevices}</dt><dd>{preview.webPushDevices}</dd></div></dl>
      </section> : null}
      <div className="organization-actions">
        <Button variant="secondary" isDisabled={!valid || pending || previewing} onPress={() => void previewAudience()}>{previewing ? t.refreshing : t.preview}</Button>
        <Button isDisabled={!preview || !valid || pending || previewing} onPress={() => void send()}>{pending ? t.sending : t.send}</Button>
      </div>
      <div className="organization-section-heading organization-danger-zone"><h3>{t.history}</h3><Button size="sm" variant="secondary" isDisabled={pending} onPress={() => setRevision(value => value + 1)}>{t.refresh}</Button></div>
      <p className="muted-copy">{t.deliveryHint}</p>
      {historyError ? <p className="form-error" role="alert">{t.requestFailed}</p> : null}
      {!history && !historyError ? <OrganizationHistorySkeleton label={t.refreshing}/> : null}
      {history&&historyLoading?<LoadingStatus label={t.refreshing}/>:null}
      {history?.items.length === 0 ? <p className="muted-copy">{t.emptyHistory}</p> : null}
      <ul className="organization-history">{history?.items.map(item => <li key={item.id}>
        <details><summary><strong>{item.subject}</strong><small>{new Date(item.createdAt).toLocaleString(locale)} · {t.audience} {item.audienceAccountCount}</small></summary>
          <p className="organization-message-body">{item.body}</p>
          <ul className="organization-list">{item.channels.map(channel => <li key={channel.channel}><span>{channel.channel === 'email' ? t.emailRecipients : t.webPushDevices}{channel.failureReasons?.map(reason => <small key={reason}>{t[reason]}</small>)}</span><span>{channelStatus(channel.status)} · {channel.recipientCount}</span></li>)}</ul>
        </details>
      </li>)}</ul>
      {history && (page > 1 || history.total > history.perPage) ? <div className="organization-actions"><Button size="sm" variant="secondary" isDisabled={page === 1 || pending} onPress={() => setPage(value => value - 1)}>{t.previous}</Button><span>{page}</span><Button size="sm" variant="secondary" isDisabled={page * history.perPage >= history.total || pending} onPress={() => setPage(value => value + 1)}>{t.next}</Button></div> : null}
    </div>
  </Dialog>
}
