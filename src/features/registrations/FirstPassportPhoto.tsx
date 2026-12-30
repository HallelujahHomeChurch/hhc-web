import {useRef, useState} from 'react';
import type {Locale} from '@/i18n/locales';
import {validId, type Auth} from './annual';
import {type Passport} from './passport';
import {annualRequest} from './annualTransport';
import {photoCopy} from './annualPhotoCopy';
import {PhotoPreview} from './AnnualPhotoControls';
import {PassportScan} from './PassportScan';
import type {Peer} from './peer';

type Target = {auth: Auth; subjectId: string; eventId: string; entryId: string; peer?: Peer};

export function useFirstPhoto() {
  const operation = useRef<string | undefined>(undefined);
  const [image, select] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  function confirm(checked: boolean) {
    operation.current = checked ? crypto.randomUUID() : undefined;
    setConfirmed(checked);
  }
  function operationId() {
    if (!operation.current) throw Error();
    return operation.current;
  }
  function choose(value?: string) {
    select(value);
    confirm(false);
  }
  return {operationId, image, choose, confirm, confirmed, ready: !!image && confirmed};
}

export function FirstPassportPhoto({locale, photo, disabled, hidden, onBusy, onPicking, onFields, value,
  auth, subjectId, eventId, entryId, peer, onBehalf}: Target & {
  locale: Locale; photo: ReturnType<typeof useFirstPhoto>; disabled: boolean; hidden: boolean;
  onBusy: (busy: boolean) => void; onPicking: (busy: boolean) => void;
  onFields?: (fields: Passport) => void; value?: Passport; onBehalf: boolean;
}) {
  const copy = photoCopy[locale];
  const request = peer ? {eventId, entryId, scopeId: peer.scopeId, eventVersion: peer.eventVersion} : {eventId, entryId};
  return <div hidden={hidden} className="grid gap-2">
    <PassportScan eventPhoto scope={{auth, subjectId, request}} onBehalf={onBehalf} value={value}
      photoOnly={!onFields} disabled={disabled} hidden={hidden} locale={locale}
      onBusy={onBusy} onPicking={onPicking} onSelected={() => {photo.confirm(false); return !hidden && !disabled;}}
      onPhoto={(image, fields) => {
        photo.choose(image);
        if (fields) onFields?.(fields);
      }}
      photoActions={photo.image && <PhotoPreview locale={locale} imageBase64={photo.image} origin="local" />} />
    {!photo.image && <p className="text-sm">{copy[3]}</p>}
    {photo.image && <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={photo.confirmed} disabled={disabled} onChange={e=>photo.confirm(e.target.checked)} />
      {copy[5]}
    </label>}
  </div>;
}

export async function stageFirstPhoto({auth, subjectId, eventId, entryId, peer}: Target,
  photo: ReturnType<typeof useFirstPhoto>, documentFields: {passport: unknown} | {travelVersion?: string}, signal: AbortSignal) {
  if (!photo.ready) throw Error();
  const operationId = photo.operationId();
  const result = await annualRequest({action:'annual_photo_supplement', eventId, entryId, subjectId, operationId,
    ...(peer ? {scopeId:peer.scopeId, eventVersion:peer.eventVersion} : {}),
    ...documentFields, imageBase64:photo.image, dataUseConsent:true, samePassport:true}, auth, signal) as {attachmentVersion?:string};
  signal.throwIfAborted();
  if (!validId(result.attachmentVersion)) throw Error();
  return {firstPhoto:{operationId, attachmentVersion:result.attachmentVersion}};
}
