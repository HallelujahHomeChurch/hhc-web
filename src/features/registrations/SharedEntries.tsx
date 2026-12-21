import {RegistrationMasked} from './RegistrationControls';
import {useContext,useEffect,useMemo,useState} from 'react';
import {AnnualPeople,type AnnualPeopleProps} from './AnnualPeople';
import {peerClient,type SharedOrder} from './peer';
import {familyIssue,type FamilyAccess} from './household';

type Props=Pick<AnnualPeopleProps,'locale'|'api'|'labels'|'auth'|'row'|'resume'> & {family:FamilyAccess};

function SharedEntry({scopeId,entryId,surveyOrder,row,auth,family,labels:t,...props}:Props&{scopeId:string;entryId:string;surveyOrder:number}){
  const {eventId,eventVersion}=row;
  const peer=useMemo(()=>peerClient(auth,{eventId,eventVersion},scopeId,entryId),[auth,scopeId,eventId,eventVersion,entryId]);
  const [order,setOrder]=useState<SharedOrder & {generation:FamilyAccess['data']}>();
  const masked=useContext(RegistrationMasked);
  const generation=family.data;
  const [failed,setFailed]=useState<ReturnType<typeof familyIssue>>();
  useEffect(()=>{
    if(!generation||masked)return;
    const controller=new AbortController();
    peer.read(controller.signal).then(v=>{
      if(!controller.signal.aborted){setFailed(undefined);setOrder({...v,generation});}
    }).catch(error=>{if(!controller.signal.aborted)setFailed(familyIssue(error));});
    return ()=>controller.abort();
  },[peer,generation,masked]);
  if(failed)return <p role="alert">{t.co[failed]} <button type="button" className="min-h-11 text-primary" onClick={family.refresh}>{t.retry}</button></p>;
  if(!order)return <p role="status">{t.loading}</p>;
  const target={...row,receipt:order.receipt,participants:order.participants,
    dependentTicketSubjects:undefined,ticketFollowUp:false,delegations:undefined,splitAuthority:false};
  const checking=masked||!generation||order.generation!==generation;
  return <RegistrationMasked value={checking}><section hidden={checking} inert={checking} className="space-y-3" aria-label={t.number+' '+entryId.slice(0,8).toUpperCase()}>
    <AnnualPeople compactFamily surveyOrder={surveyOrder} {...props} auth={auth} labels={t} entryId={entryId} row={target} peer={peer} peerOrder={order} masked={checking} reportCancel={family.report}
      members={order.participants} refresh={family.refresh}/>
  </section></RegistrationMasked>;
}

export function SharedEntries(props:Props){
  const {family,row}=props;
  return family.retained?.items.filter(i=>i.state==='active').flatMap(i=>
    i.entries?.filter(id=>id!==row.receipt?.entryId).map((id,index)=>
      <SharedEntry surveyOrder={index+1} key={[i.scopeId,id].join('/')} {...props} scopeId={i.scopeId} entryId={id}/>)??[]);
}
