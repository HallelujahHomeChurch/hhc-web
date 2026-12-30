import {DirectoryCheck, RegistrationMasked} from './RegistrationControls';
import {useContext,useEffect,useMemo,useState,useLayoutEffect} from 'react';
import {AnnualPeople,nameScope,type AnnualPeopleProps,type ParticipantRead} from './AnnualPeople';
import {TicketFeedback} from './AnnualTickets';
import {peerClient,type SharedOrder} from './peer';
import {familyIssue,type FamilyAccess} from './household';

export type SharedRooms = Record<string,{generation:FamilyAccess['data']; failed?:boolean; people:import('./PersonalRoom').RoomPerson[]}>;
type Props=Pick<AnnualPeopleProps,'locale'|'api'|'labels'|'auth'|'row'|'resume'> & {family:FamilyAccess;reportRooms:React.Dispatch<React.SetStateAction<SharedRooms>>};

function SharedEntry({scopeId,entryId,dependentOnly,row,auth,family,reportRooms,labels:t,...props}:Props&{scopeId:string;entryId:string;dependentOnly?:boolean}){
  const {eventId,eventVersion}=row;
  const peer=useMemo(()=>peerClient(auth,{eventId,eventVersion},scopeId,entryId,dependentOnly),[auth,scopeId,eventId,eventVersion,entryId,dependentOnly]);
  const [order,setOrder]=useState<SharedOrder & {generation:FamilyAccess['data']}>();
  const masked=useContext(RegistrationMasked);
  const generation=family.data;
  const check=useContext(DirectoryCheck);
  const [verified,markVerified]=useState(0);
  const [failed,setFailed]=useState<ReturnType<typeof familyIssue>>();
  const [peopleRead,setPeopleRead]=useState<ParticipantRead>();
  useEffect(()=>{
    if(!generation||masked||document.hidden)return;
    const controller=new AbortController();
    peer.read(controller.signal).then(v=>{
      if(controller.signal.aborted)return;
      setFailed(undefined);
      // A new grant or changed order must mask the cards until the people read returns.
      setOrder(old=>old?.generation===generation && old.stayPending===v.stayPending &&
        JSON.stringify(old.receipt)===JSON.stringify(v.receipt) &&
        JSON.stringify(old.participants)===JSON.stringify(v.participants) ? old : {...v,generation});
      markVerified(check);
    }).catch(error=>{
      if(controller.signal.aborted)return;
      const reason=familyIssue(error);
      setOrder(old=>old?.generation===generation && (reason==='unavailable'||reason==='conflict') ? old : undefined);
      setPeopleRead(undefined);
      setFailed(reason);
    });
    return ()=>controller.abort();
  },[peer,generation,masked,check]);
  // Share only names and participant kinds from this exact read generation. Revocation, masking or
  // a failed refresh immediately removes the projection from the summary.
  useLayoutEffect(()=>{
    if(masked || !generation)return;
    if(failed || peopleRead?.status==='failed') {
      reportRooms(old=>({...old,[scopeId+'/'+entryId]:{generation,people:[],failed:true}}));
      return;
    }
    if(peopleRead?.status!=='ready' || !order || order.generation!==generation ||
      peopleRead.scope!==nameScope(entryId,order.participants,props.resume))return;
    const people=order.participants.flatMap(p=>{
      const person=peopleRead.bySubject.get(p.subjectId);
      return p.joint && p.position!==1 && p.state==='active' && p.stay && person?.name ? [{...person,stay:p.stay,entryId,subjectId:p.subjectId,position:p.position}] : [];
    });
    reportRooms(old=>({...old,[scopeId+'/'+entryId]:{generation,people}}));
    return ()=>reportRooms(old=>{
      const next={...old};
      delete next[scopeId+'/'+entryId];
      return next;
    });
  },[scopeId,entryId,failed,generation,masked,peopleRead,order,props.resume,reportRooms]);
  const failure=failed && <p role="alert">{t.co[failed]} <button type="button" className="min-h-11 text-primary" onClick={family.refresh}>{t.retry}</button></p>;
  const feedback=generation && !masked && (failed || order?.generation!==generation)
    ? <TicketFeedback labels={t} failure={failure}/> : null;
  if(!order)return <>{feedback}{failure || <p role="status">{t.loading}</p>}</>;
  const target={...row,receipt:order.receipt,participants:order.participants,
    dependentTicketSubjects:undefined,ticketFollowUp:false,delegations:undefined,splitAuthority:false};
  const checking=!!failed||masked||!generation||order.generation!==generation;
  return <>{feedback}{failure}<RegistrationMasked value={checking}><section hidden={checking} inert={checking} className="space-y-3" aria-label={t.number+' '+entryId.slice(0,8).toUpperCase()}>
    <AnnualPeople reportKey={dependentOnly?scopeId+'/'+entryId:entryId} compactFamily {...props} auth={auth} labels={t} entryId={entryId} row={target} peer={peer} peerOrder={order} peerCheck={verified} masked={checking} reportCancel={family.report}
      onPeople={setPeopleRead} members={order.participants} refresh={family.refresh}/>
  </section></RegistrationMasked></>;
}

export function SharedEntries(props:Props){
  const {family,row,labels:t}=props;
  return <>
    {!family.data && <TicketFeedback labels={t} failure={family.failed && <p role="alert">
      {family.issue ? t.co[family.issue] : t.failed} <button type="button" className="min-h-11 text-primary" onClick={family.refresh}>{t.retry}</button>
    </p>}/>}
    {family.retained?.items.filter(i=>i.state==='active').flatMap(i=>
    i.entries?.filter(id=>id!==row.receipt?.entryId).map(id=>
      <SharedEntry key={[i.scopeId,id].join('/')} {...props} scopeId={i.scopeId} dependentOnly={i.dependentOnly} entryId={id}/>)??[])}
  </>;
}
