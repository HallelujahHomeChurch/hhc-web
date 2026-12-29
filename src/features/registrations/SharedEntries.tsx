import {RegistrationMasked} from './RegistrationControls';
import {useContext,useEffect,useMemo,useState,useLayoutEffect} from 'react';
import {AnnualPeople,nameScope,type AnnualPeopleProps,type ParticipantRead} from './AnnualPeople';
import {peerClient,type SharedOrder} from './peer';
import {familyIssue,type FamilyAccess} from './household';

export type SharedRooms = Record<string,{generation:FamilyAccess['data']; failed?:boolean; people:import('./PersonalRoom').RoomPerson[]}>;
type Props=Pick<AnnualPeopleProps,'locale'|'api'|'labels'|'auth'|'row'|'resume'> & {family:FamilyAccess;reportRooms:React.Dispatch<React.SetStateAction<SharedRooms>>};

function SharedEntry({scopeId,entryId,row,auth,family,reportRooms,labels:t,...props}:Props&{scopeId:string;entryId:string}){
  const {eventId,eventVersion}=row;
  const peer=useMemo(()=>peerClient(auth,{eventId,eventVersion},scopeId,entryId),[auth,scopeId,eventId,eventVersion,entryId]);
  const [order,setOrder]=useState<SharedOrder & {generation:FamilyAccess['data']}>();
  const masked=useContext(RegistrationMasked);
  const generation=family.data;
  const [failed,setFailed]=useState<ReturnType<typeof familyIssue>>();
  const [peopleRead,setPeopleRead]=useState<ParticipantRead>();
  useEffect(()=>{
    if(!generation||masked)return;
    const controller=new AbortController();
    peer.read(controller.signal).then(v=>{
      if(!controller.signal.aborted){setPeopleRead(undefined);setFailed(undefined);setOrder({...v,generation});}
    }).catch(error=>{if(!controller.signal.aborted){setPeopleRead(undefined);setFailed(familyIssue(error));}});
    return ()=>controller.abort();
  },[peer,generation,masked]);
  // Share only names from this exact read generation. Revocation, masking or
  // a failed refresh immediately removes the projection from the summary.
  useLayoutEffect(()=>{
    if(masked || !generation)return;
    if(failed || peopleRead?.status==='failed') {
      reportRooms(old=>({...old,[entryId]:{generation,people:[],failed:true}}));
      return;
    }
    if(peopleRead?.status!=='ready' || !order || order.generation!==generation ||
      peopleRead.scope!==nameScope(entryId,order.participants,props.resume))return;
    const people=order.participants.flatMap(p=>{
      const name=peopleRead.bySubject.get(p.subjectId);
      return p.joint && p.position!==1 && p.state==='active' && p.stay && name ? [{name,stay:p.stay,entryId,subjectId:p.subjectId,position:p.position}] : [];
    });
    reportRooms(old=>({...old,[entryId]:{generation,people}}));
    return ()=>reportRooms(old=>{
      const next={...old};
      delete next[entryId];
      return next;
    });
  },[entryId,failed,generation,masked,peopleRead,order,props.resume,reportRooms]);
  if(failed)return <p role="alert">{t.co[failed]} <button type="button" className="min-h-11 text-primary" onClick={family.refresh}>{t.retry}</button></p>;
  if(!order)return <p role="status">{t.loading}</p>;
  const target={...row,receipt:order.receipt,participants:order.participants,
    dependentTicketSubjects:undefined,ticketFollowUp:false,delegations:undefined,splitAuthority:false};
  const checking=masked||!generation||order.generation!==generation;
  return <RegistrationMasked value={checking}><section hidden={checking} inert={checking} className="space-y-3" aria-label={t.number+' '+entryId.slice(0,8).toUpperCase()}>
    <AnnualPeople compactFamily {...props} auth={auth} labels={t} entryId={entryId} row={target} peer={peer} peerOrder={order} masked={checking} reportCancel={family.report}
      onPeople={setPeopleRead} members={order.participants} refresh={family.refresh}/>
  </section></RegistrationMasked>;
}

export function SharedEntries(props:Props){
  const {family,row}=props;
  return family.retained?.items.filter(i=>i.state==='active').flatMap(i=>
    i.entries?.filter(id=>id!==row.receipt?.entryId).map(id=>
      <SharedEntry key={[i.scopeId,id].join('/')} {...props} scopeId={i.scopeId} entryId={id}/>)??[]);
}
